import { CardId, Combo, normalizeComboLabel } from './cards'
import { analyzeBoardTexture, BoardTexture } from './evaluator'
import { calculateEquity } from './equity'
import { WeightedRange } from './rangeParser'
import { StrategyProfile } from './preflopGto'
import { DcfrSolution, solveDcfr } from './dcfrSolver'

export interface PostflopInput {
  heroHand: Combo
  heroRange?: WeightedRange // When provided (or on River), runs true 2-player DCFR equilibrium!
  villainRange: WeightedRange
  board: CardId[]
  potBB: number
  effectiveStackBB: number
  facingBetBB: number // 0 means Hero acts first (Check / Bet); >0 means facing a bet (Fold / Call / Raise)
  potIncludesFacingBet?: boolean // True when potBB already includes villain's facingBetBB (e.g. live table pot)
  isIP: boolean
  profile: StrategyProfile
  useTrueDcfr?: boolean // Default true when profile==='gto' and heroRange is provided on river
}

export interface PostflopActionLine {
  id: string
  label: string
  sizeBB: number
  potPct: number
  frequency: number // 0..100
  evBB: number
  foldEquityPct: number
  mdfPct: number
  alphaPct: number
  recommended: boolean
  reasoning: string
}

export interface PostflopSolution {
  heroEquity: number
  spr: number
  potOddsPct: number
  mdfPct: number
  alphaPct: number
  boardTexture: BoardTexture
  heroHandStrengthBucket: '坚果/超强牌 (Monster)' | '强成牌 (Strong Value)' | '中等抓诈唬 (Bluff Catcher)' | '强听牌/半诈唬 (Semi-Bluff)' | '弱牌/空气 (Air)'
  actions: PostflopActionLine[]
  bestAction: PostflopActionLine
  cfrIterations: number
  exploitabilityPctPot?: number
  dcfrSolution?: DcfrSolution | null
  strategicSummary: string
}

/**
 * Postflop GTO Approximate Solver using Regret-Matching (CFR-inspired equilibrium)
 * over discrete bet/raise sizing abstractions combined with exact/MC equity & board texture.
 */
export function solvePostflopSpot(input: PostflopInput): PostflopSolution {
  const {
    heroHand,
    heroRange,
    villainRange,
    board,
    potBB,
    effectiveStackBB,
    facingBetBB,
    potIncludesFacingBet = false,
    isIP,
    profile,
    useTrueDcfr = true,
  } = input

  // Separate pre-bet pot vs current table pot (which includes villain's bet)
  const potWithBet = potIncludesFacingBet
    ? Math.max(1, potBB)
    : Math.max(1, potBB + Math.max(0, facingBetBB))
  const preBetPot = potIncludesFacingBet
    ? Math.max(1, potBB - Math.max(0, facingBetBB))
    : Math.max(1, potBB)
  const safePot = preBetPot
  const safeStack = Math.max(0.5, effectiveStackBB)
  const spr = safeStack / potWithBet
  const boardTexture = analyzeBoardTexture(board)

  const eqRes = calculateEquity({
    heroHand,
    villainRange,
    board,
    iterations: 6000,
  })
  const heroEq = eqRes.heroEquity / 100 // 0..1
  const callCost = facingBetBB > 0 ? Math.min(safeStack, facingBetBB) : 0
  const potOddsPct = callCost > 0 ? (callCost / (potWithBet + callCost)) * 100 : 0
  const mdfPct = facingBetBB > 0 ? (preBetPot / (preBetPot + facingBetBB)) * 100 : 100
  const alphaPct = facingBetBB > 0 ? (facingBetBB / (preBetPot + facingBetBB)) * 100 : 0

  // Determine hand bucket
  const nutPotential = eqRes.heroNutShare
  let heroHandStrengthBucket: PostflopSolution['heroHandStrengthBucket']
  if (heroEq >= 0.78) {
    heroHandStrengthBucket = '坚果/超强牌 (Monster)'
  } else if (heroEq >= 0.6) {
    heroHandStrengthBucket = '强成牌 (Strong Value)'
  } else if (heroEq >= 0.42) {
    heroHandStrengthBucket = '中等抓诈唬 (Bluff Catcher)'
  } else if (heroEq >= 0.24 && board.length < 5) {
    heroHandStrengthBucket = '强听牌/半诈唬 (Semi-Bluff)'
  } else {
    heroHandStrengthBucket = '弱牌/空气 (Air)'
  }

  // TRUE 2-PLAYER ZERO-SUM DCFR NASH SOLVER PATH:
  // On River (exact Nash!) or whenever Hero's range is supplied in GTO mode, run real DCFR
  // over both ranges with exact card-removal blockers!
  if (useTrueDcfr && profile === 'gto' && heroRange && board.length === 5) {
    // Ensure Hero's exact hand label is present in Hero's range so lookup always succeeds
    const hLabel = normalizeComboLabel(heroHand[0], heroHand[1])
    const effHeroRange: WeightedRange =
      (heroRange[hLabel] ?? 0) > 0.01 ? heroRange : { ...heroRange, [hLabel]: 1 }

    const oopRange = isIP ? villainRange : effHeroRange
    const ipRange = isIP ? effHeroRange : villainRange
    const actingPlayer: 0 | 1 = isIP ? 1 : 0

    const dcfr = solveDcfr({
      board,
      oopRange,
      ipRange,
      potBB: preBetPot,
      effectiveStackBB: safeStack,
      facingBetBB: facingBetBB > 0.001 ? facingBetBB : 0,
      actingPlayer,
      betSizesPotPct: [0.33, 0.75, 1.25],
      iterations: 140,
      maxCombosPerSide: 280,
    })

    const handStrat = dcfr.lookupCombo(heroHand)
    if (handStrat && dcfr.rootActions.length > 0 && dcfr.rootPlayer === actingPlayer) {
      const actions: PostflopActionLine[] = dcfr.rootActions.map((act, idx) => {
        const freqPct = Math.round((handStrat.probs[idx] ?? 0) * 1000) / 10
        const actEv = handStrat.actionEvsBB[idx] ?? handStrat.evBB
        const alpha = act.sizeBB > 0 ? (act.sizeBB / (preBetPot + act.sizeBB)) * 100 : 0
        const mdf = act.sizeBB > 0 ? (preBetPot / (preBetPot + act.sizeBB)) * 100 : 100
        return {
          id: act.id,
          label: act.label,
          sizeBB: act.sizeBB,
          potPct: act.potPct,
          frequency: freqPct,
          evBB: actEv,
          foldEquityPct: Math.round(alpha * 10) / 10,
          mdfPct: Math.round(mdf * 10) / 10,
          alphaPct: Math.round(alpha * 10) / 10,
          recommended: false,
          reasoning: `真·双人零和 DCFR 河牌纳什求解（该动作 EV ${actEv >= 0 ? '+' : ''}${actEv.toFixed(2)}BB · 可剥削度 ${dcfr.exploitabilityPctPot.toFixed(2)}% Pot）。`,
        }
      })
      actions.sort((a, b) => b.frequency - a.frequency || b.evBB - a.evBB)
      if (actions.length > 0) actions[0].recommended = true
      const bestAction = actions[0]
      return {
        heroEquity: Math.round(heroEq * 1000) / 10,
        spr: Math.round(spr * 100) / 100,
        potOddsPct: Math.round(potOddsPct * 10) / 10,
        mdfPct: Math.round(mdfPct * 10) / 10,
        alphaPct: Math.round(alphaPct * 10) / 10,
        boardTexture,
        heroHandStrengthBucket,
        actions,
        bestAction,
        cfrIterations: dcfr.iterations,
        exploitabilityPctPot: dcfr.exploitabilityPctPot,
        dcfrSolution: dcfr,
        strategicSummary: `河牌真·双人零和 DCFR 纳什均衡求解完成（${dcfr.iterations} 轮，可剥削度 ${dcfr.exploitabilityPctPot.toFixed(2)}% 底池）：${bestAction.label} 频率 ${bestAction.frequency.toFixed(1)}%，该动作 EV ${bestAction.evBB >= 0 ? '+' : ''}${bestAction.evBB.toFixed(2)}BB。`,
      }
    }
  }

  // Estimate Hero's equity realization factor (IP realizes more equity, deep wet boards penalize OOP)
  const eqRealization = isIP
    ? 1.04 - (boardTexture.wetness > 70 ? 0.03 : 0)
    : 0.88 - (boardTexture.wetness > 70 ? 0.05 : 0)

  // Profile behavioral distortion for villain fold frequency
  let villainFoldMod = 1
  if (profile === 'exploit_station') villainFoldMod = 0.58
  else if (profile === 'exploit_nit') villainFoldMod = 1.38
  else if (profile === 'lag') villainFoldMod = 1.08
  else if (profile === 'tight') villainFoldMod = 0.92
  else if (profile === 'icm_bubble') villainFoldMod = 1.22

  interface Candidate {
    id: string
    label: string
    sizeBB: number
    potPct: number
    ev: number
    foldEq: number
    mdf: number
    alpha: number
    reasoning: string
  }

  const candidates: Candidate[] = []

  if (facingBetBB <= 0) {
    // Node: Hero acts first -> Check vs Bet sizes (33%, 50%, 75%, 125% Overbet, All-in)
    const checkEv = safePot * heroEq * eqRealization
    candidates.push({
      id: 'check',
      label: 'Check 过牌',
      sizeBB: 0,
      potPct: 0,
      ev: checkEv,
      foldEq: 0,
      mdf: 100,
      alpha: 0,
      reasoning:
        heroEq >= 0.42 && heroEq < 0.62
          ? '中等牌力优先控池并保护过牌范围，避免面对过牌加注被迫弃牌。'
          : heroEq >= 0.78 && !isIP
            ? '部分慢打保护过牌范围，同时保留过牌加注陷阱。'
            : '保留免费看牌机会或放弃无胜率空气牌。',
    })

    // Street-aware sizing calibration (matches GTO Wizard: Flop uses 33%/75%; Turn/River polarize toward 75%/125%!)
    const isFlop = board.length === 3
    const isRiver = board.length === 5
    const betFractions = isFlop
      ? [
          { id: 'bet_33', label: 'Bet 33% 轻注', frac: 0.33 },
          { id: 'bet_50', label: 'Bet 50% 半池', frac: 0.5 },
          { id: 'bet_75', label: 'Bet 75% 重注', frac: 0.75 },
          { id: 'bet_125', label: 'Overbet 125% 超池', frac: 1.25 },
        ]
      : [
          { id: 'bet_33', label: 'Bet 33% 轻注', frac: 0.33 },
          { id: 'bet_75', label: 'Bet 75% 重注', frac: 0.75 },
          { id: 'bet_125', label: 'Overbet 125% 超池', frac: 1.25 },
        ]

    for (const bf of betFractions) {
      const size = Math.min(safeStack, Math.round(safePot * bf.frac * 10) / 10)
      if (size <= 0.1) continue
      const isJam = size >= safeStack * 0.96
      const actualPct = Math.round((size / safePot) * 100)
      const alpha = (size / (safePot + size)) * 100
      const mdf = (safePot / (safePot + size)) * 100

      // GTO baseline fold frequency ~ alpha, adjusted by street & villain profile:
      // On Turn/River, small 33% bets get called at very high frequency (low fold equity!)
      const streetSmallPenalty = !isFlop && bf.frac <= 0.4 ? (isRiver ? 0.52 : 0.72) : 1.0
      const textureFoldAdj = boardTexture.wetness > 65 ? 0.92 : boardTexture.wetness < 30 ? 1.08 : 1.0
      const foldProb = Math.max(
        0.04,
        Math.min(0.75, (alpha / 100) * streetSmallPenalty * textureFoldAdj * villainFoldMod),
      )

      // When called, villain's continuing range is stronger -> Hero equity shrinks proportional to bet size
      // On Turn/River, medium bluff-catchers lose value when bloating pot unnecessarily
      const rangeNarrowPenalty = Math.min(
        0.38,
        (size / (safePot + size)) * (isRiver ? 0.48 : 0.38) * (1 - heroEq * 0.5),
      )
      const eqWhenCalled = Math.max(
        0.04,
        Math.min(0.97, heroEq - rangeNarrowPenalty + (nutPotential > 22 && bf.frac >= 0.75 ? 0.04 : 0)),
      )

      // GTO Wizard sizing preference:
      // - Flop dry boards favor 33% range bet
      // - Turn/River polarize: Check medium strength (40%-62%), Bet big (75%/125%) with nuts/polar bluffs
      let sizingFitBonus = 0
      if (isFlop && bf.frac <= 0.35 && boardTexture.wetness <= 40) sizingFitBonus = safePot * 0.025
      if (!isFlop && bf.frac <= 0.4 && heroEq < 0.65) sizingFitBonus -= safePot * (isRiver ? 0.14 : 0.08)
      if (bf.frac >= 0.7 && bf.frac <= 0.85 && (heroEq >= 0.68 || (!isRiver && heroEq <= 0.32))) {
        sizingFitBonus = safePot * 0.03
      }
      if (bf.frac >= 1.2 && spr >= 1.3 && (heroEq >= 0.82 || (heroEq <= 0.25 && !isFlop))) {
        sizingFitBonus = safePot * 0.04
      }

      const evWhenCalled = eqWhenCalled * (safePot + size) - (1 - eqWhenCalled) * size
      const totalEv = foldProb * safePot + (1 - foldProb) * evWhenCalled + sizingFitBonus

      candidates.push({
        id: isJam ? 'bet_allin' : bf.id,
        label: isJam ? `All-in (${size.toFixed(1)}BB)` : `${bf.label} (${size.toFixed(1)}BB)`,
        sizeBB: size,
        potPct: actualPct,
        ev: totalEv,
        foldEq: foldProb * 100,
        mdf,
        alpha,
        reasoning:
          bf.frac <= 0.35
            ? '小尺度范围持续下注，低风险夺取死钱并压缩对手空气牌胜率实现。'
            : bf.frac <= 0.6
              ? '均衡价值/保护尺度，惩罚单抽牌听牌同时保留广泛跟注范围。'
              : bf.frac <= 0.85
                ? '极化重注尺度，最大化强牌价值并迫使对手边缘抓诈唬牌陷入艰难抉择。'
                : '超池极化施压，利用坚果优势最大化榨取顶对并制造极高弃牌率。',
      })

      if (isJam) break
    }
  } else {
    // Node: Facing a bet -> Fold / Call / Raise (2.8x) / All-in
    candidates.push({
      id: 'fold',
      label: 'Fold 弃牌',
      sizeBB: 0,
      potPct: 0,
      ev: 0,
      foldEq: 0,
      mdf: mdfPct,
      alpha: alphaPct,
      reasoning:
        heroEq * 100 < potOddsPct
          ? `当前胜率 (${(heroEq * 100).toFixed(1)}%) 低于底池赔率阈值 (${potOddsPct.toFixed(1)}%)，长期跟注为负期望。`
          : '在极紧或高 ICM 压力下放弃边缘牌。',
    })

    const callSize = Math.min(safeStack, facingBetBB)
    // EV(Call) = Equity * FinalPot - CallSize (where FinalPot = potWithBet + callSize)
    const callEqRealization = callSize >= safeStack * 0.95 ? 1.0 : eqRealization
    const callEv = heroEq * callEqRealization * (potWithBet + callSize) - callSize
    candidates.push({
      id: 'call',
      label: `Call 跟注 (${callSize.toFixed(1)}BB)`,
      sizeBB: callSize,
      potPct: Math.round((callSize / preBetPot) * 100),
      ev: callEv,
      foldEq: 0,
      mdf: mdfPct,
      alpha: alphaPct,
      reasoning:
        heroEq * 100 >= potOddsPct
          ? `胜率 (${(heroEq * 100).toFixed(1)}%) 满足底池赔率 (${potOddsPct.toFixed(1)}%)，跟注可保留对手诈唬范围并实现隐含赔率。`
          : '仅在具备听牌隐含赔率或满足 MDF 防守底线时低频混合跟注。',
    })

    // Raise sizing (~2.8x bet or All-in)
    if (safeStack > facingBetBB * 1.35) {
      const raiseSize = Math.min(safeStack, Math.round(facingBetBB * 2.8 * 10) / 10)
      const isJam = raiseSize >= safeStack * 0.92
      const potAfterCall = potWithBet + facingBetBB
      const raiseExtra = raiseSize - facingBetBB
      const raiseAlpha = (raiseExtra / (potAfterCall + raiseExtra)) * 100
      const raiseMdf = (potAfterCall / (potAfterCall + raiseExtra)) * 100
      const foldProb = Math.max(0.08, Math.min(0.72, (raiseAlpha / 100) * 1.05 * villainFoldMod))

      const narrowPenalty = Math.min(0.28, 0.24 * (1 - heroEq * 0.65))
      const eqWhenCalled = Math.max(0.08, Math.min(0.95, heroEq - narrowPenalty))
      const evWhenCalled = eqWhenCalled * (potWithBet + raiseSize) - raiseSize
      const raiseEv = foldProb * potWithBet + (1 - foldProb) * evWhenCalled

      candidates.push({
        id: isJam ? 'raise_allin' : 'raise_28x',
        label: isJam ? `Raise All-in (${raiseSize.toFixed(1)}BB)` : `Raise 2.8x (${raiseSize.toFixed(1)}BB)`,
        sizeBB: raiseSize,
        potPct: Math.round((raiseSize / safePot) * 100),
        ev: raiseEv,
        foldEq: foldProb * 100,
        mdf: raiseMdf,
        alpha: raiseAlpha,
        reasoning:
          heroEq >= 0.72
            ? '强成牌直接加注建立大底池，拒绝对手听牌低成本实现胜率。'
            : '利用听牌或阻断牌作为半诈唬加注，结合弃牌率与成牌后门胜率获取正期望。',
      })
    }
  }

  // Run Regret-Matching / Softmax-CFR equilibrium solver over candidate actions
  const cfrIterations = 400
  const n = candidates.length
  const evs = candidates.map((c) => c.ev)
  const maxEv = Math.max(...evs)
  const regretSum = new Float64Array(n)
  const strategySum = new Float64Array(n)

  // Temperature scales with pot size so close EVs produce realistic GTO mixed frequencies
  const temp = Math.max(0.45, safePot * 0.065)

  for (let iter = 0; iter < cfrIterations; iter++) {
    // Current strategy via positive regret matching
    let posSum = 0
    const curStrat = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      const r = regretSum[i] > 0 ? regretSum[i] : 0
      curStrat[i] = r
      posSum += r
    }
    if (posSum > 0) {
      for (let i = 0; i < n; i++) curStrat[i] /= posSum
    } else {
      for (let i = 0; i < n; i++) curStrat[i] = 1 / n
    }

    // Node EV under current strategy + entropy regularization (QRE / Quantal Response Equilibrium)
    let nodeVal = 0
    for (let i = 0; i < n; i++) {
      const entBonus = -temp * Math.log(Math.max(1e-4, curStrat[i])) * 0.18
      nodeVal += curStrat[i] * (evs[i] + entBonus)
    }

    for (let i = 0; i < n; i++) {
      const entBonus = -temp * Math.log(Math.max(1e-4, curStrat[i])) * 0.18
      const regret = evs[i] + entBonus - nodeVal
      regretSum[i] = Math.max(0, regretSum[i] + regret)
      if (iter >= cfrIterations * 0.25) {
        strategySum[i] += curStrat[i]
      }
    }
  }

  // Blend regret-matched equilibrium with QRE sharpness so clearly dominated EVs stay near 0%
  let sumW = 0
  const finalWeights = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const gap = maxEv - evs[i]
    const qre = Math.exp(-gap / temp)
    const cfrAvg = strategySum[i] / (cfrIterations * 0.75)
    finalWeights[i] = qre * 0.65 + cfrAvg * 0.35
    if (gap > temp * 3.2) finalWeights[i] = 0
    sumW += finalWeights[i]
  }

  const actions: PostflopActionLine[] = candidates.map((c, i) => {
    const freq = sumW > 0 ? (finalWeights[i] / sumW) * 100 : i === 0 ? 100 : 0
    return {
      id: c.id,
      label: c.label,
      sizeBB: c.sizeBB,
      potPct: c.potPct,
      frequency: Math.round(freq * 10) / 10,
      evBB: Math.round(c.ev * 100) / 100,
      foldEquityPct: Math.round(c.foldEq * 10) / 10,
      mdfPct: Math.round(c.mdf * 10) / 10,
      alphaPct: Math.round(c.alpha * 10) / 10,
      recommended: false,
      reasoning: c.reasoning,
    }
  })

  actions.sort((a, b) => b.frequency - a.frequency)
  if (actions.length > 0) actions[0].recommended = true

  const bestAction = actions[0]
  const strategicSummary =
    facingBetBB > 0
      ? `面对 ${facingBetBB}BB 下注（底池赔率 ${potOddsPct.toFixed(1)}%，MDF ${mdfPct.toFixed(1)}%），Hero 当前属于「${heroHandStrengthBucket}」（胜率 ${(heroEq * 100).toFixed(1)}%），推荐主线为 ${bestAction.label}（频率 ${bestAction.frequency.toFixed(1)}%，EV ${bestAction.evBB >= 0 ? '+' : ''}${bestAction.evBB.toFixed(2)}BB）。`
      : `当前 SPR=${spr.toFixed(2)}，牌面为「${boardTexture.wetnessLabel}」，Hero 处于「${heroHandStrengthBucket}」（胜率 ${(heroEq * 100).toFixed(1)}%），${isIP ? '有位置 (IP)' : '不利位置 (OOP)'} 推荐主线为 ${bestAction.label}（频率 ${bestAction.frequency.toFixed(1)}%，EV ${bestAction.evBB >= 0 ? '+' : ''}${bestAction.evBB.toFixed(2)}BB）。`

  return {
    heroEquity: Math.round(heroEq * 1000) / 10,
    spr: Math.round(spr * 100) / 100,
    potOddsPct: Math.round(potOddsPct * 10) / 10,
    mdfPct: Math.round(mdfPct * 10) / 10,
    alphaPct: Math.round(alphaPct * 10) / 10,
    boardTexture,
    heroHandStrengthBucket,
    actions,
    bestAction,
    cfrIterations,
    strategicSummary,
  }
}
