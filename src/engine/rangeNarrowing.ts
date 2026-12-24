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
}): WeightedRange {
  const { prior, action, position, villainPosition, spot, tableFormat, stackBB, profile } = params
  if (action === 'fold') return createEmptyRange()

  const sol = generatePreflopSolution({
    tableFormat,
    position,
    villainPosition,
    spot,
    stackBB: nearestStackBucket(stackBB),
    profile,
    ante: false,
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
  let boardRankMask = 0
  let topBoardRank = 0
  for (const bc of board) {
    boardSuitCounts[cardSuit(bc)]++
    const r = cardRank(bc)
    boardRankMask |= 1 << r
    if (r > topBoardRank) topBoardRank = r
  }

  for (let idx = 0; idx < combos.length && count < 4; idx += step) {
    const [c0, c1] = combos[idx]
    const score = evaluateCards([c0, c1, ...board])
    const cat = scoreCategory(score)

    // Normalize category + kicker into 0..1 made hand score
    let made = 0.08
    if (cat === 0) {
      // High card: Ace high / overcards get modest value
      const hi = Math.max(cardRank(c0), cardRank(c1))
      made = hi === 12 ? 0.24 : hi >= 10 ? 0.17 : 0.09
    } else if (cat === 1) {
      // One pair: distinguish overpair/top pair vs middle/underpair
      const pairRank = (score >> 12) & 0xf
      if (pairRank > topBoardRank) made = 0.68
      else if (pairRank === topBoardRank) made = 0.62
      else made = 0.38 + (pairRank / 12) * 0.16
    } else if (cat === 2) {
      made = 0.78
    } else if (cat === 3) {
      made = 0.85
    } else if (cat === 4) {
      made = 0.9
    } else if (cat === 5) {
      made = 0.93
    } else if (cat >= 6) {
      made = 0.98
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
