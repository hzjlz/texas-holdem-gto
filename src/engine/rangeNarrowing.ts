import { ALL_169_HANDS, CardId, cardsToMask, expandHandLabelToCombos, cardRank, cardSuit } from './cards'
import { evaluateCards, scoreCategory } from './evaluator'
import {
  Position,
  SpotType,
  StackDepth,
  StrategyProfile,
  TableFormat,
  generatePreflopSolution,
} from './preflopGto'
import { WeightedRange, createEmptyRange } from './rangeParser'

export type ActionKind = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin'

export function createFullRange(): WeightedRange {
  const r: WeightedRange = {}
  for (const cell of ALL_169_HANDS) {
    r[cell.label] = 1
  }
  return r
}

export function cloneRange(r: WeightedRange): WeightedRange {
  return { ...r }
}

/**
 * Nearest supported StackDepth bucket for preflop GTO lookup
 */
export function nearestStackBucket(bb: number): StackDepth {
  const buckets: StackDepth[] = [20, 40, 60, 100, 150, 200]
  let best: StackDepth = 100
  let bestDist = Infinity
  for (const b of buckets) {
    const d = Math.abs(bb - b)
    if (d < bestDist) {
      bestDist = d
      best = b
    }
  }
  return best
}

/**
 * Bayesian preflop range update given an observed player action and their profile.
 */
export function narrowPreflopRange(params: {
  prior: WeightedRange
  action: ActionKind
  position: Position
  villainPosition: Position
  spot: SpotType
  tableFormat: TableFormat
  stackBB: number
  profile: StrategyProfile
  reshoveThreat?: number
}): WeightedRange {
  const {
    prior,
    action,
    position,
    villainPosition,
    spot,
    tableFormat,
    stackBB,
    profile,
    reshoveThreat = 0,
  } = params
  if (action === 'fold') return createEmptyRange()

  const sol = generatePreflopSolution({
    tableFormat,
    position,
    villainPosition,
    spot,
    stackBB,
    profile,
    ante: false,
    reshoveThreat,
  })

  const next = createEmptyRange()
  let maxWeight = 0

  for (const cell of ALL_169_HANDS) {
    const pw = prior[cell.label] ?? 0
    if (pw <= 0.001) continue
    const f = sol.matrix[cell.label]
    let likelihood = 0

    if (action === 'allin') {
      likelihood = f.allin + f.raise * 0.25
    } else if (action === 'raise' || action === 'bet') {
      likelihood = f.raise + f.allin * 0.45
    } else if (action === 'call') {
      likelihood = f.call + (spot === 'RFI' ? 0.15 * f.raise : 0.08 * f.raise)
    } else if (action === 'check') {
      // BB checking option after a limp/walk retains full prior minus top raises
      likelihood = Math.max(0.25, 1 - f.raise * 0.65 - f.allin * 0.9)
    }

    // Small smoothing floor so range never collapses completely on surprise lines
    const updated = pw * Math.max(0.02 * (f.allin + f.raise + f.call > 0.05 ? 1 : 0.15), likelihood)
    next[cell.label] = updated
    if (updated > maxWeight) maxWeight = updated
  }

  if (maxWeight > 0) {
    const inv = 1 / maxWeight
    for (const cell of ALL_169_HANDS) {
      const v = next[cell.label] * inv
      next[cell.label] = v < 0.03 ? 0 : Math.min(1, Math.round(v * 100) / 100)
    }
  }
  return next
}

/**
 * Evaluates a hand label's average relative strength [0..1] on a given postflop board,
 * including flush draw / straight draw bonus on flop & turn.
 */
function handBoardStrength(label: string, board: CardId[], boardMask: bigint): {
  madeStrength: number // 0..1
  drawPotential: number // 0..1
} {
  const combos = expandHandLabelToCombos(label, boardMask)
  if (combos.length === 0) return { madeStrength: 0, drawPotential: 0 }

  // Sample up to 4 representative combos for speed while keeping suit diversity
  const step = Math.max(1, Math.floor(combos.length / 4))
  let sumMade = 0
  let sumDraw = 0
  let count = 0

  const boardSuitCounts = [0, 0, 0, 0]
  const boardRankCounts = new Int8Array(13)
  let boardRankMask = 0
  let topBoardRank = 0
  for (const bc of board) {
    boardSuitCounts[cardSuit(bc)]++
    const r = cardRank(bc)
    boardRankCounts[r]++
    boardRankMask |= 1 << r
    if (r > topBoardRank) topBoardRank = r
  }

  // Detect board-owned pairs / trips so an unimproved hand on a paired board (e.g. A5 on T-9-T-K-8)
  // is NEVER falsely scored as a made One Pair!
  let boardPairCount = 0
  let boardHasTrips = false
  let boardHasQuads = false
  for (let r = 0; r < 13; r++) {
    if (boardRankCounts[r] === 2) boardPairCount++
    else if (boardRankCounts[r] === 3) boardHasTrips = true
    else if (boardRankCounts[r] === 4) boardHasQuads = true
  }

  for (let idx = 0; idx < combos.length && count < 4; idx += step) {
    const [c0, c1] = combos[idx]
    const r0 = cardRank(c0)
    const r1 = cardRank(c1)
    const score = evaluateCards([c0, c1, ...board])
    const cat = scoreCategory(score)

    // Normalize category + kicker into 0..1 relative made hand score, discounting board-owned pairs/trips
    let made = 0.08
    if (cat === 0) {
      const hi = Math.max(r0, r1)
      made = hi === 12 ? 0.22 : hi >= 10 ? 0.15 : 0.08
    } else if (cat === 1) {
      if (boardPairCount === 1) {
        // Playing the board pair ONLY (missed everything -> effectively High Card!)
        const hi = Math.max(r0, r1)
        made = hi === 12 ? 0.22 : hi >= 11 ? 0.15 : 0.08
      } else {
        const pairRank = (score >> 12) & 0xf
        if (pairRank > topBoardRank) made = 0.68
        else if (pairRank === topBoardRank) made = 0.62
        else made = 0.36 + (pairRank / 12) * 0.16
      }
    } else if (cat === 2) {
      if (boardPairCount >= 2) {
        // Playing two pairs on the board -> just high-card kicker
        const hi = Math.max(r0, r1)
        made = hi === 12 ? 0.24 : 0.12
      } else if (boardPairCount === 1) {
        // One pair in hand + board pair -> effectively a single made pair (top pair vs underpair)
        const hiPair = (score >> 8) & 0xf
        const loPair = (score >> 4) & 0xf
        const handPairRank = boardRankCounts[hiPair] === 2 ? loPair : hiPair
        if (handPairRank > topBoardRank) made = 0.66
        else if (handPairRank === topBoardRank) made = 0.58
        else made = 0.34 + (handPairRank / 12) * 0.16
      } else {
        made = 0.78
      }
    } else if (cat === 3) {
      if (boardHasTrips) {
        const hi = Math.max(r0, r1)
        made = hi === 12 ? 0.28 : 0.14
      } else {
        made = 0.85
      }
    } else if (cat === 4) {
      made = 0.9
    } else if (cat === 5) {
      made = 0.93
    } else if (cat === 6) {
      made = 0.96
    } else if (cat >= 7) {
      made = boardHasQuads ? 0.45 : 0.99
    }

    // Draw potential (flop & turn only)
    let draw = 0
    if (board.length < 5) {
      const s0 = cardSuit(c0)
      const s1 = cardSuit(c1)
      if (s0 === s1 && boardSuitCounts[s0] === 2) draw += 0.65 // flush draw
      else if (boardSuitCounts[s0] === 3 || boardSuitCounts[s1] === 3) draw += 0.45

      const allMask = boardRankMask | (1 << cardRank(c0)) | (1 << cardRank(c1))
      // Check 4-card straight windows
      let bestWindow = 0
      for (let st = 0; st <= 8; st++) {
        let m = allMask & (0x1f << st)
        let bits = 0
        while (m) {
          m &= m - 1
          bits++
        }
        if (bits > bestWindow) bestWindow = bits
      }
      if (bestWindow === 4) draw += 0.45
      draw = Math.min(1, draw)
    }

    sumMade += made
    sumDraw += draw
    count++
  }

  return {
    madeStrength: sumMade / count,
    drawPotential: sumDraw / count,
  }
}

/**
 * Bayesian postflop range narrowing based on board texture, action, bet-to-pot ratio, and player profile.
 */
export function narrowPostflopRange(params: {
  prior: WeightedRange
  board: CardId[]
  action: ActionKind
  betToPot: number // 0 for check, ~0.33/0.5/0.75/1.5 for bet/raise/call
  profile: StrategyProfile
}): WeightedRange {
  const { prior, board, action, betToPot, profile } = params
  if (action === 'fold') return createEmptyRange()
  if (board.length < 3) return cloneRange(prior)

  const boardMask = cardsToMask(board)
  const next = createEmptyRange()
  let maxW = 0

  // Profile aggression & bluff frequency adjustments
  const bluffFactor =
    profile === 'lag'
      ? 1.5
      : profile === 'exploit_nit'
        ? 1.35
        : profile === 'tight'
          ? 0.45
          : profile === 'exploit_station'
            ? 0.4
            : 1.0

  const looseCallFactor =
    profile === 'exploit_station' ? 1.55 : profile === 'lag' ? 1.15 : profile === 'tight' ? 0.65 : 1.0

  for (const cell of ALL_169_HANDS) {
    const pw = prior[cell.label] ?? 0
    if (pw <= 0.001) continue

    const { madeStrength: s, drawPotential: d } = handBoardStrength(cell.label, board, boardMask)
    let likelihood = 0.2

    if (action === 'check') {
      // Checking caps the very top slightly (though GTO keeps some traps) and keeps medium pairs / weak hands
      if (s >= 0.8) likelihood = 0.28
      else if (s >= 0.45) likelihood = 0.78
      else if (d >= 0.45) likelihood = 0.55
      else likelihood = 0.85
    } else if (action === 'call') {
      // Calling facing bet removes pure air and caps some nuts (which would raise), retains bluff-catchers & draws
      const thresh = Math.min(0.62, 0.24 + betToPot * 0.22) / looseCallFactor
      if (s >= 0.82) {
        likelihood = 0.45 // slowplay / trap portion
      } else if (s >= thresh) {
        likelihood = 0.92
      } else if (d >= 0.4 && board.length < 5) {
        likelihood = 0.85
      } else if (s >= thresh * 0.7) {
        likelihood = 0.35 * looseCallFactor
      } else {
        likelihood = 0.06 * looseCallFactor
      }
    } else if (action === 'bet' || action === 'raise' || action === 'allin') {
      // Polarized value + semi-bluff draws; larger sizing polarizes more strongly
      const valueThresh = action === 'allin' ? 0.74 : Math.min(0.75, 0.52 + betToPot * 0.16)
      if (s >= valueThresh) {
        likelihood = 0.95
      } else if (s >= valueThresh - 0.14) {
        likelihood = action === 'allin' ? 0.28 : 0.52
      } else if (d >= 0.42 && board.length < 5) {
        likelihood = Math.min(0.9, 0.62 * bluffFactor)
      } else {
        // Pure air bluffs
        likelihood = Math.min(0.45, 0.11 * bluffFactor * (betToPot <= 0.4 ? 1.4 : 0.8))
      }
    }

    const updated = pw * Math.max(0.02, likelihood)
    next[cell.label] = updated
    if (updated > maxW) maxW = updated
  }

  if (maxW > 0) {
    const inv = 1 / maxW
    for (const cell of ALL_169_HANDS) {
      const v = next[cell.label] * inv
      next[cell.label] = v < 0.04 ? 0 : Math.min(1, Math.round(v * 100) / 100)
    }
  }
  return next
}

export interface DecisionCellStrategy {
  weight: number // Actor's reaching range weight in [0..1]
  allin: number // 0..1 (All-in / Overbet / Heavy Raise)
  raise: number // 0..1 (Bet / Raise)
  call: number // 0..1 (Check / Call)
  fold: number // 0..1 (Fold — 0 when facing 0 bet)
  ev: number // Estimated node EV in BB
}

export interface DecisionRangeMatrix {
  street: 'preflop' | 'flop' | 'turn' | 'river'
  facingBet: boolean
  cells: Record<string, DecisionCellStrategy>
  actionLabels: {
    allin: string
    raise: string
    call: string
    fold: string
  }
  totals: {
    reachingCombos: number
    reachingPct: number
    allinPct: number
    raisePct: number
    callPct: number
    foldPct: number
  }
}

/**
 * Computes a complete 13x13 GTO strategy matrix for a specific decision node
 * (both Preflop and Postflop), conditioned on the actor's reaching range!
 * Each cell shows exact mixed action frequencies for every hand in the actor's range.
 */
export function computeDecisionRangeMatrix(params: {
  street: 'preflop' | 'flop' | 'turn' | 'river'
  actorRange: WeightedRange
  board: CardId[]
  potBB: number
  effectiveStackBB: number
  facingBetBB: number
  position: Position
  villainPosition: Position
  spot: SpotType
  tableFormat: TableFormat
  profile: StrategyProfile
  reshoveThreat?: number
  facingAllInOnly?: boolean
  raiseEqualsAllIn?: boolean
}): DecisionRangeMatrix {
  const {
    street,
    actorRange,
    board,
    potBB,
    effectiveStackBB,
    facingBetBB,
    position,
    villainPosition,
    spot,
    tableFormat,
    profile,
    reshoveThreat = 0,
    facingAllInOnly = false,
    raiseEqualsAllIn = false,
  } = params

  const facingBet = facingBetBB > 0.001
  const cells: Record<string, DecisionCellStrategy> = {}
  let reachCombos = 0
  let sumAllin = 0
  let sumRaise = 0
  let sumCall = 0
  let sumFold = 0

  if (street === 'preflop' || board.length < 3) {
    const sol = generatePreflopSolution({
      tableFormat,
      position,
      villainPosition,
      spot,
      stackBB: effectiveStackBB,
      profile,
      ante: false,
      reshoveThreat,
    })

    const freeCheckOption = !facingBet && position === 'BB'
    const actionLabels = facingAllInOnly
      ? { ...sol.actionLabels, call: 'Call 跟注全下' }
      : raiseEqualsAllIn
        ? { ...sol.actionLabels, allin: 'All-in / 覆盖全下' }
        : freeCheckOption
          ? { ...sol.actionLabels, call: 'Check 免费过牌', fold: 'Fold (不可用)' }
          : sol.actionLabels

    for (const cell of ALL_169_HANDS) {
      const w = actorRange[cell.label] ?? 0
      const f = sol.matrix[cell.label]
      let allin = f.allin
      let raise = f.raise
      let call = f.call
      let fold = f.fold

      if (facingAllInOnly) {
        call = Math.round(Math.min(1, f.allin + f.raise + f.call) * 100) / 100
        allin = 0
        raise = 0
      } else if (raiseEqualsAllIn) {
        allin = Math.round(Math.min(1, f.allin + f.raise) * 100) / 100
        raise = 0
      } else if (freeCheckOption) {
        call = Math.round(Math.min(1, f.call + f.fold) * 100) / 100
        fold = 0
      }

      cells[cell.label] = {
        weight: w,
        allin,
        raise,
        call,
        fold,
        ev: f.ev,
      }
      if (w > 0.01) {
        const eff = cell.combos * w
        reachCombos += eff
        sumAllin += eff * allin
        sumRaise += eff * raise
        sumCall += eff * call
        sumFold += eff * fold
      }
    }

    const denom = Math.max(1e-6, reachCombos)
    return {
      street: 'preflop',
      facingBet,
      cells,
      actionLabels,
      totals: {
        reachingCombos: reachCombos,
        reachingPct: (reachCombos / 1326) * 100,
        allinPct: (sumAllin / denom) * 100,
        raisePct: (sumRaise / denom) * 100,
        callPct: (sumCall / denom) * 100,
        foldPct: (sumFold / denom) * 100,
      },
    }
  }

  // Postflop 13x13 GTO strategy matrix over actor's reaching range
  // Note: potBB from live table already includes facingBetBB when facing a bet
  const potWithBet = Math.max(1, potBB)
  const preBetPot = facingBet ? Math.max(1, potWithBet - facingBetBB) : potWithBet
  const safePot = preBetPot
  const spr = Math.max(0.2, effectiveStackBB / potWithBet)
  const betToPot = facingBetBB / preBetPot
  const boardMask = cardsToMask(board)

  const bluffMod =
    profile === 'lag'
      ? 1.35
      : profile === 'exploit_nit'
        ? 1.45
        : profile === 'tight'
          ? 0.55
          : profile === 'exploit_station'
            ? 0.32
            : 1.0

  const looseCallMod =
    profile === 'exploit_station' ? 1.35 : profile === 'tight' || profile === 'icm_bubble' ? 0.72 : 1.0

  const actionLabels = facingBet
    ? {
        allin: spr <= 1.8 ? 'Raise All-in' : '重加注 / All-in',
        raise: 'Raise 加注',
        call: 'Call 跟注',
        fold: 'Fold 弃牌',
      }
    : {
        allin: spr <= 1.8 ? 'All-in 推全下' : '大注 75%~125%',
        raise: '轻注 33%~50%',
        call: 'Check 过牌',
        fold: 'Fold (不可用)',
      }

  for (const cell of ALL_169_HANDS) {
    const w = actorRange[cell.label] ?? 0
    if (w <= 0.01) {
      cells[cell.label] = { weight: 0, allin: 0, raise: 0, call: 0, fold: 0, ev: 0 }
      continue
    }

    const { madeStrength: s, drawPotential: d } = handBoardStrength(cell.label, board, boardMask)
    let allin = 0
    let raise = 0
    let call = 0
    let fold = 0
    let ev = 0

    if (!facingBet) {
      // Acting first: Big Bet/Overbet (allin slot), Small/Med Bet (raise slot), Check (call slot)
      if (s >= 0.8) {
        allin = 0.65
        raise = 0.22
        call = 0.13
      } else if (s >= 0.62) {
        allin = 0.25
        raise = 0.55
        call = 0.2
      } else if (s >= 0.42) {
        allin = 0.05
        raise = 0.25
        call = 0.7
      } else if (d >= 0.45 && board.length < 5) {
        allin = Math.min(0.65, 0.35 * bluffMod)
        raise = Math.min(0.55, 0.42 * bluffMod)
        call = Math.max(0.05, 1 - allin - raise)
      } else if (d >= 0.25 && board.length < 5) {
        allin = Math.min(0.25, 0.1 * bluffMod)
        raise = Math.min(0.45, 0.28 * bluffMod)
        call = Math.max(0.1, 1 - allin - raise)
      } else {
        // Air: occasional polarized bluff / range c-bet
        allin = Math.min(0.2, 0.06 * bluffMod)
        raise = Math.min(0.35, 0.14 * bluffMod)
        call = Math.max(0.2, 1 - allin - raise)
      }
      ev = safePot * (s * 0.95 + d * 0.22 - 0.15)
    } else {
      // Facing a bet: Heavy Raise/Jam (allin), Raise (raise), Call (call), Fold (fold)
      const callCost = Math.min(effectiveStackBB, facingBetBB)
      const potOdds = callCost / (potWithBet + callCost)
      const callThresh = Math.min(0.68, potOdds * 1.15 + betToPot * 0.12) / looseCallMod

      if (s >= 0.82) {
        allin = spr <= 2.2 ? 0.65 : 0.3
        raise = spr <= 2.2 ? 0.15 : 0.45
        call = Math.max(0.15, 1 - allin - raise)
      } else if (s >= 0.64) {
        allin = spr <= 1.5 ? 0.25 : 0.05
        raise = 0.2
        call = 1 - allin - raise
      } else if (s >= callThresh) {
        raise = 0.05
        call = 0.85
        fold = 0.1
      } else if (d >= 0.45 && board.length < 5) {
        raise = Math.min(0.45, 0.24 * bluffMod)
        call = Math.min(0.85, 0.66 * looseCallMod)
        fold = Math.max(0, 1 - raise - call)
      } else if (s >= callThresh * 0.78) {
        call = Math.min(0.65, 0.38 * looseCallMod)
        fold = 1 - call
      } else {
        // Pure air facing bet: mostly fold, rare blocker raise
        raise = Math.min(0.12, 0.04 * bluffMod)
        call = Math.min(0.12, 0.04 * looseCallMod)
        fold = Math.max(0, 1 - raise - call)
      }

      if (facingAllInOnly) {
        call = Math.min(1, allin + raise + call)
        allin = 0
        raise = 0
      } else if (raiseEqualsAllIn) {
        allin = Math.min(1, allin + raise)
        raise = 0
      }
      ev = Math.max(0, (potWithBet + callCost) * (s + d * 0.2) - callCost)
    }

    const total = allin + raise + call + fold
    if (total > 0) {
      allin = Math.round((allin / total) * 100) / 100
      raise = Math.round((raise / total) * 100) / 100
      call = Math.round((call / total) * 100) / 100
      fold = Math.max(0, Math.round((1 - allin - raise - call) * 100) / 100)
    }

    cells[cell.label] = {
      weight: w,
      allin,
      raise,
      call,
      fold,
      ev: Math.round(ev * 100) / 100,
    }

    const eff = cell.combos * w
    reachCombos += eff
    sumAllin += eff * allin
    sumRaise += eff * raise
    sumCall += eff * call
    sumFold += eff * fold
  }

  const denom = Math.max(1e-6, reachCombos)
  return {
    street,
    facingBet,
    cells,
    actionLabels,
    totals: {
      reachingCombos: reachCombos,
      reachingPct: (reachCombos / 1326) * 100,
      allinPct: (sumAllin / denom) * 100,
      raisePct: (sumRaise / denom) * 100,
      callPct: (sumCall / denom) * 100,
      foldPct: (sumFold / denom) * 100,
    },
  }
}
