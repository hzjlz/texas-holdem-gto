import { ALL_169_HANDS, HandCell } from './cards'

export type TableFormat = '6max' | '9max' | 'hu'

export type Position =
  | 'UTG'
  | 'UTG+1'
  | 'LJ'
  | 'HJ'
  | 'CO'
  | 'BTN'
  | 'SB'
  | 'BB'

export type SpotType = 'RFI' | 'VS_RFI' | 'VS_3BET' | 'VS_4BET' | 'SB_VS_BB'

export type StackDepth = 20 | 40 | 60 | 100 | 150 | 200

export type StrategyProfile =
  | 'gto'
  | 'tight'
  | 'lag'
  | 'exploit_station'
  | 'exploit_nit'
  | 'icm_bubble'

export interface ActionFrequencies {
  allin: number // 0..1
  raise: number // 0..1 (Open / 3-Bet / 4-Bet / ISO)
  call: number // 0..1 (Call / Limp)
  fold: number // 0..1
  ev: number // Estimated EV in BB
}

export interface PreflopConfig {
  tableFormat: TableFormat
  position: Position
  villainPosition: Position
  spot: SpotType
  stackBB: number
  profile: StrategyProfile
  ante: boolean
  reshoveThreat?: number // 0..1 intensity of short-stack re-shove threats behind Hero
}

export interface PreflopSolution {
  matrix: Record<string, ActionFrequencies>
  summary: {
    allinPct: number
    raisePct: number
    callPct: number
    foldPct: number
    vpipPct: number
    totalPlayCombos: number
    recommendedSizing: string
    strategyNotes: string[]
  }
  actionLabels: {
    allin: string
    raise: string
    call: string
    fold: string
  }
}

export const TABLE_POSITIONS: Record<TableFormat, Position[]> = {
  '6max': ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  '9max': ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  hu: ['BTN', 'BB'],
}

export const STACK_DEPTHS: StackDepth[] = [20, 40, 60, 100, 150, 200]

export const STRATEGY_PROFILES: Record<
  StrategyProfile,
  { name: string; tag: string; description: string }
> = {
  gto: {
    name: 'GTO 均衡策略',
    tag: 'Nash Approx',
    description: '基于博弈论均衡的不可剥削范围，平衡价值牌与阻断/连张诈唬。',
  },
  tight: {
    name: '紧凶策略 (TAG/Nit)',
    tag: 'Low Variance',
    description: '收缩边缘跟注与低频诈唬，在高抽水桌或未知强敌桌降低波动。',
  },
  lag: {
    name: '松凶策略 (LAG)',
    tag: 'High Pressure',
    description: '扩展有位置加注、同花连张与轻度 3-Bet 频率，持续施压夺取死钱。',
  },
  exploit_station: {
    name: '剥削跟注站 (vs Station)',
    tag: 'Linear Value',
    description: '对手弃牌率极低：大幅减少纯诈唬，转为线性宽价值加注与更大尺度。',
  },
  exploit_nit: {
    name: '剥削紧弱 (vs Nit)',
    tag: 'Steal & Overfold',
    description: '对手过度弃牌：激进扩宽偷盲与 A-x/K-x 阻断 3-Bet，面对反击果断弃牌。',
  },
  icm_bubble: {
    name: 'ICM 泡沫期 (MTT Bubble)',
    tag: 'Risk Premium',
    description: '高风险溢价下收缩边缘跟注全下范围，保留强阻断施压筹码优势。',
  },
}

// Compute multi-dimensional hand features for realistic poker range modeling
interface HandFeatures {
  strength: number // 0..100 raw preflop equity / playability
  allinPower: number // 0..100 short-stack push/call power (favors pairs, Ax, high cards)
  impliedOdds: number // 0..100 deep-stack nutted potential (pocket pairs, suited connectors, Axs)
  blockerValue: number // 0..100 A/K high card blocker for 3bet/4bet/5bet bluffs
  postflopPlay: number // 0..100 suitedness + connectedness
}

const HAND_FEATURES: Record<string, HandFeatures> = {}

;(function initHandFeatures() {
  for (const cell of ALL_169_HANDS) {
    HAND_FEATURES[cell.label] = computeHandFeatures(cell)
  }
})()

function computeHandFeatures(cell: HandCell): HandFeatures {
  const hi = cell.highRank // 0..12 (2..A)
  const lo = cell.lowRank
  const gap = hi - lo

  // Base Chen-inspired strength normalized to 0..100
  let strength = 0
  if (cell.kind === 'pair') {
    strength = 46 + hi * 4.5 // 22 = 46, AA = 100
  } else {
    const hiScore = hi === 12 ? 32 : hi === 11 ? 25 : hi === 10 ? 20 : hi === 9 ? 16 : hi * 1.45
    const loScore = lo === 11 ? 26 : lo === 10 ? 21 : lo === 9 ? 17 : lo === 8 ? 14 : lo * 1.35
    const suitedBonus = cell.kind === 'suited' ? 11.5 : 0
    let gapPenalty = 0
    if (gap === 1) gapPenalty = -4.5 // connector bonus
    else if (gap === 2) gapPenalty = -1.5
    else if (gap === 3) gapPenalty = 2.5
    else if (gap === 4) gapPenalty = 6.0
    else gapPenalty = Math.min(13, gap * 1.8)

    // Wheel suited Aces (A5s-A2s) get extra playability
    const wheelBonus = hi === 12 && cell.kind === 'suited' && lo <= 3 ? 6.5 : 0
    const suitedKingBonus = hi === 11 && cell.kind === 'suited' && lo <= 6 ? 3.2 : 0
    const broadwayBonus = hi >= 9 && lo >= 8 ? 5.5 : 0

    strength = hiScore + loScore + suitedBonus - gapPenalty + wheelBonus + suitedKingBonus + broadwayBonus
  }
  strength = Math.max(4, Math.min(100, strength))

  // Short-stack all-in power (Nash push/fold favors high card raw equity & pocket pairs)
  let allinPower = strength
  if (cell.kind === 'pair') {
    allinPower = 54 + hi * 3.8
  } else {
    allinPower =
      hi * 4.4 +
      lo * 2.5 +
      (cell.kind === 'suited' ? 6.5 : 0) +
      (hi === 12 ? 12 : 0) +
      (hi === 11 && lo >= 7 ? 5 : 0)
  }
  allinPower = Math.max(5, Math.min(100, allinPower))

  // Deep stack implied odds (pairs for sets, suited connectors, suited aces for nut flushes)
  let impliedOdds = 15
  if (cell.kind === 'pair') {
    impliedOdds = 72 + (hi >= 4 && hi <= 9 ? 16 : 8)
  } else if (cell.kind === 'suited') {
    if (hi === 12) impliedOdds = 84
    else if (gap === 1 && lo >= 2) impliedOdds = 86 - Math.abs(lo - 5) * 2
    else if (gap === 2 && lo >= 3) impliedOdds = 72 - Math.abs(lo - 5) * 2
    else if (hi === 11) impliedOdds = 64
    else impliedOdds = 38 + lo * 1.6
  } else {
    impliedOdds = hi >= 10 && lo >= 8 ? 42 : 12 + (gap === 1 ? 14 : 0)
  }
  impliedOdds = Math.max(5, Math.min(100, impliedOdds))

  // Blocker value for 3-bet / 4-bet light (A5s, A4s, K5s, AJo, KQo, etc.)
  let blockerValue = 10
  if (cell.kind !== 'pair') {
    if (hi === 12 && cell.kind === 'suited' && lo >= 1 && lo <= 4) blockerValue = 92
    else if (hi === 12 && cell.kind === 'suited') blockerValue = 78
    else if (hi === 12 && lo >= 8) blockerValue = 74
    else if (hi === 11 && cell.kind === 'suited' && lo >= 3 && lo <= 7) blockerValue = 72
    else if (hi === 11 && lo >= 8) blockerValue = 62
    else if (hi === 10 && cell.kind === 'suited' && lo >= 6) blockerValue = 54
    else if (cell.kind === 'suited' && gap === 1 && lo >= 3 && lo <= 7) blockerValue = 58
  } else if (hi >= 8) {
    blockerValue = 65
  }

  const postflopPlay =
    cell.kind === 'suited'
      ? Math.min(100, 58 + (gap <= 2 ? 28 : gap === 3 ? 14 : 0) + hi * 1.5)
      : cell.kind === 'pair'
        ? 55 + hi * 3
        : Math.max(10, 22 + hi * 2 + (gap === 1 ? 16 : 0))

  return { strength, allinPower, impliedOdds, blockerValue, postflopPlay }
}

// Position looseness index: higher means looser opening/defending spot
const POSITION_LOOSENESS: Record<Position, number> = {
  UTG: 0,
  'UTG+1': 1,
  LJ: 2,
  HJ: 3,
  CO: 4.6,
  BTN: 7.4,
  SB: 6.2,
  BB: 8.0,
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

function smoothStep(score: number, threshold: number, width = 7): number {
  if (score >= threshold + width) return 1
  if (score <= threshold - width) return 0
  const x = (score - (threshold - width)) / (2 * width)
  return x * x * (3 - 2 * x)
}

function roundFreq(v: number): number {
  return Math.round(v * 100) / 100
}

export function generatePreflopSolution(config: PreflopConfig): PreflopSolution {
  const {
    tableFormat,
    position,
    villainPosition,
    spot,
    stackBB,
    profile,
    ante,
    reshoveThreat = 0,
  } = config

  const matrix: Record<string, ActionFrequencies> = {}
  const posIdx = POSITION_LOOSENESS[position]
  const vilIdx = POSITION_LOOSENESS[villainPosition]

  // Table format tightness adjustment
  const formatDelta = tableFormat === '9max' ? -4.5 : tableFormat === 'hu' ? 11.0 : 0
  const anteDelta = ante ? 3.2 : 0

  // Continuous stack depth weights (supports arbitrary 5BB..300BB unequal stacks)
  const clampedStack = Math.max(5, Math.min(300, stackBB))
  const shortFactor = clamp01((52 - clampedStack) / 34)
  const deepFactor = clamp01((clampedStack - 85) / 115)
  const threat = clamp01(reshoveThreat)

  // Profile modifiers
  let thresholdShift = 0
  let bluffMult = 1
  let aggressionMult = 1
  let callMult = 1
  let linearize = 0

  switch (profile) {
    case 'tight':
      thresholdShift = 6.5
      bluffMult = 0.45
      aggressionMult = 0.85
      callMult = 0.72
      break
    case 'lag':
      thresholdShift = -6.2
      bluffMult = 1.45
      aggressionMult = 1.25
      callMult = 1.08
      break
    case 'exploit_station':
      thresholdShift = -2.2
      bluffMult = 0.22
      aggressionMult = 1.15
      callMult = 0.92
      linearize = 0.85
      break
    case 'exploit_nit':
      thresholdShift = -7.8
      bluffMult = 1.75
      aggressionMult = 1.32
      callMult = 0.75
      break
    case 'icm_bubble':
      thresholdShift = 5.4
      bluffMult = 0.68
      aggressionMult = 0.9
      callMult = 0.52
      break
    default:
      break
  }

  // Action labels per spot
  const actionLabels = getActionLabels(spot, stackBB)

  let sumAllin = 0
  let sumRaise = 0
  let sumCall = 0
  let sumFold = 0

  for (const cell of ALL_169_HANDS) {
    const f = HAND_FEATURES[cell.label]
    // Composite play score conditioned on continuous stack depth & behind short-stack re-shove threat
    // When short stacks sit behind Hero, suited connectors lose implied odds while high cards/pairs gain call-off value
    const reshoveAdj =
      threat > 0
        ? threat * ((f.allinPower - f.impliedOdds) * 0.14 - (f.allinPower < 58 ? 4.2 : 0))
        : 0

    const composite =
      f.strength * (1 - shortFactor * 0.45 - deepFactor * 0.2) +
      f.allinPower * (shortFactor * 0.45) +
      f.impliedOdds * (deepFactor * 0.26) +
      reshoveAdj

    let allin = 0
    let raise = 0
    let call = 0
    let fold = 0
    let ev = 0

    if (spot === 'RFI' || spot === 'SB_VS_BB') {
      const baseThresh =
        spot === 'SB_VS_BB'
          ? 42.5
          : 66.5 - posIdx * 3.85 - formatDelta - anteDelta

      const effThresh = baseThresh + thresholdShift

      if (stackBB <= 20) {
        // Short stack: Push / Min-raise / Limp (SB) mix
        const openProb = smoothStep(composite, effThresh - 2, 5.5)
        const jamAffinity =
          f.allinPower >= 60 && f.allinPower <= 84
            ? 0.72
            : f.allinPower > 84
              ? 0.35
              : f.allinPower >= 48 && (position === 'SB' || position === 'BTN')
                ? 0.68
                : 0.2
        if (spot === 'SB_VS_BB' || position === 'SB') {
          allin = openProb * clamp01(jamAffinity * aggressionMult)
          const rem = Math.max(0, openProb - allin)
          raise = rem * 0.42
          call = rem * 0.58 * callMult
        } else {
          allin = openProb * clamp01(jamAffinity * (position === 'BTN' ? 0.95 : 0.75))
          raise = Math.max(0, openProb - allin)
        }
      } else {
        const openProb = smoothStep(composite, effThresh, 5.5)
        if (spot === 'SB_VS_BB' || position === 'SB') {
          // SB GTO uses Raise + Limp mix at medium/deep stacks
          const strongPart = smoothStep(composite, effThresh + 12, 6)
          const limpPool = Math.max(0, openProb - strongPart) * (profile === 'tight' ? 0.25 : 0.52)
          raise = clamp01((strongPart + (openProb - strongPart) * 0.48) * aggressionMult)
          call = clamp01(limpPool * callMult)
        } else {
          raise = openProb
        }
      }

      const active = allin + raise + call
      if (active > 1) {
        allin /= active
        raise /= active
        call /= active
      }
      fold = Math.max(0, 1 - (allin + raise + call))
      ev = ((composite - effThresh) / 14) * (1 + posIdx * 0.08)
    } else if (spot === 'VS_RFI') {
      // Defending against villain open (3-bet / Call / Fold / Jam at 20BB)
      const vilTightness = Math.max(0, 7 - vilIdx) * 1.45 // Tighter opener -> tighter defend
      const isBB = position === 'BB'
      const isIP = posIdx > vilIdx && position !== 'SB' && position !== 'BB'

      const baseDefendThresh =
        (isBB ? 43.5 : isIP ? 56.5 : 62.5) +
        vilTightness -
        formatDelta * 0.5 -
        anteDelta * 0.7 +
        thresholdShift

      const value3bThresh = 74.5 + vilTightness * 0.75 + thresholdShift * 0.55 - linearize * 7.5
      const defendProb = smoothStep(composite, baseDefendThresh, 5.8)

      // Polarized 3-bet bluffs (A5s-A2s, Kxs, suited connectors) unless linearized vs station
      const bluffCandidate =
        f.blockerValue >= 56 &&
        composite >= baseDefendThresh - 4 &&
        composite <= value3bThresh - 4 &&
        (cell.kind === 'suited' || (cell.highRank === 12 && cell.lowRank >= 9))

      const rawValue3b = smoothStep(composite, value3bThresh, 4.8)
      const rawBluff3b = bluffCandidate
        ? clamp01(((f.blockerValue - 50) / 55) * 0.62 * bluffMult * (1 - linearize * 0.7))
        : 0

      let threeBetTotal = clamp01((rawValue3b + rawBluff3b * (1 - rawValue3b)) * aggressionMult)

      if (stackBB <= 20) {
        // 20BB: 3-bet is mostly all-in jam for pairs/Ax/broadways, small 3bet trap for AA/KK
        const isMonsterTrap = f.strength >= 93 && isIP
        allin = isMonsterTrap ? threeBetTotal * 0.35 : threeBetTotal * 0.85
        raise = Math.max(0, threeBetTotal - allin)
      } else {
        raise = threeBetTotal
      }

      // Calling range: BB calls widest; SB plays mostly 3-bet or fold at 100bb+
      const sbColdCallPenalty = position === 'SB' && stackBB >= 60 ? 0.38 : 1
      const deepCallBoost = deepFactor * (f.impliedOdds >= 70 ? 0.25 : 0)
      const rawCall = Math.max(0, defendProb - (allin + raise))
      call = clamp01((rawCall * sbColdCallPenalty + deepCallBoost * (1 - raise)) * callMult)

      const active = allin + raise + call
      if (active > 1) {
        const scale = 1 / active
        allin *= scale
        raise *= scale
        call *= scale
      }
      fold = Math.max(0, 1 - (allin + raise + call))
      ev = ((composite - baseDefendThresh) / 12) * (isIP ? 1.15 : 0.9)
    } else if (spot === 'VS_3BET') {
      // Facing a 3-bet after opening
      const vilTightness = Math.max(0, 6.5 - vilIdx) * 1.1
      const isIP = posIdx > vilIdx || position === 'BTN'
      const defendThresh =
        (isIP ? 62.5 : 68.0) +
        vilTightness -
        deepFactor * 3.5 +
        shortFactor * 3.0 +
        thresholdShift * 0.85

      const fourBetValueThresh = 83.5 + vilTightness * 0.5 - linearize * 5.0
      const defendProb = smoothStep(composite, defendThresh, 5.2)

      const value4b = smoothStep(composite, fourBetValueThresh, 4.2)
      const bluff4bCandidate =
        f.blockerValue >= 70 &&
        composite >= defendThresh - 5 &&
        composite < fourBetValueThresh - 5
      const bluff4b = bluff4bCandidate
        ? clamp01(((f.blockerValue - 64) / 40) * 0.48 * bluffMult * (1 - linearize * 0.8))
        : 0

      const fourBetTotal = clamp01((value4b + bluff4b * (1 - value4b)) * aggressionMult)

      if (stackBB <= 40) {
        allin = fourBetTotal * (stackBB <= 20 ? 0.95 : 0.78)
        raise = Math.max(0, fourBetTotal - allin)
      } else {
        // At 100bb+, 4-bet non-allin; at 60bb partial jam with AK/QQ
        allin = stackBB <= 60 && f.allinPower >= 84 && f.allinPower <= 93 ? fourBetTotal * 0.5 : 0
        raise = Math.max(0, fourBetTotal - allin)
      }

      const rawCall = Math.max(0, defendProb - (allin + raise))
      // Pocket pairs & suited connectors call 3-bets more at deep stacks
      const deepBonus = deepFactor * (f.impliedOdds >= 75 ? 0.22 : 0)
      call = clamp01((rawCall + deepBonus * (1 - fourBetTotal)) * callMult * (stackBB <= 20 ? 0.45 : 1))

      const active = allin + raise + call
      if (active > 1) {
        const scale = 1 / active
        allin *= scale
        raise *= scale
        call *= scale
      }
      fold = Math.max(0, 1 - (allin + raise + call))
      ev = ((composite - defendThresh) / 10) * (isIP ? 1.1 : 0.85)
    } else {
      // VS_4BET: Facing a 4-bet -> 5-Bet Jam / Call / Fold
      const defendThresh = 78.5 - deepFactor * 4.5 + thresholdShift * 0.75
      const jamValueThresh = 89.5 - shortFactor * 4.0

      const valueJam = smoothStep(composite, jamValueThresh, 3.6)
      const bluffJamCandidate =
        (cell.label === 'A5s' || cell.label === 'A4s' || cell.label === 'AKo' || cell.label === 'AQs') &&
        stackBB >= 60
      const bluffJam = bluffJamCandidate
        ? clamp01(0.32 * bluffMult * (1 - linearize * 0.85))
        : 0

      allin = clamp01((valueJam + bluffJam * (1 - valueJam)) * aggressionMult)
      // At 150-200bb, QQ/JJ/AQs/AKs/TT often flat 4-bet IP instead of jamming
      const defendProb = smoothStep(composite, defendThresh, 4.5)
      if (stackBB >= 150 && f.strength >= 84 && f.strength < 94) {
        allin *= 0.45
      }
      call = clamp01(Math.max(0, defendProb - allin) * callMult * (stackBB <= 40 ? 0.35 : 1))

      const active = allin + call
      if (active > 1) {
        allin /= active
        call /= active
      }
      fold = Math.max(0, 1 - (allin + call))
      ev = (composite - defendThresh) / 8
    }

    // Snap tiny noise < 0.03 to 0 for cleaner readable GTO grids
    if (allin < 0.03) allin = 0
    if (raise < 0.03) raise = 0
    if (call < 0.03) call = 0
    const nonFold = allin + raise + call
    if (nonFold > 0.97) {
      const s = 1 / nonFold
      allin *= s
      raise *= s
      call *= s
      fold = 0
    } else {
      fold = Math.max(0, 1 - nonFold)
    }

    matrix[cell.label] = {
      allin: roundFreq(allin),
      raise: roundFreq(raise),
      call: roundFreq(call),
      fold: roundFreq(fold),
      ev: Math.round(ev * 100) / 100,
    }

    sumAllin += cell.combos * allin
    sumRaise += cell.combos * raise
    sumCall += cell.combos * call
    sumFold += cell.combos * fold
  }

  const totalPlayCombos = sumAllin + sumRaise + sumCall

  return {
    matrix,
    summary: {
      allinPct: (sumAllin / 1326) * 100,
      raisePct: (sumRaise / 1326) * 100,
      callPct: (sumCall / 1326) * 100,
      foldPct: (sumFold / 1326) * 100,
      vpipPct: (totalPlayCombos / 1326) * 100,
      totalPlayCombos,
      recommendedSizing: getRecommendedSizing(config),
      strategyNotes: buildStrategyNotes(config),
    },
    actionLabels,
  }
}

function getActionLabels(spot: SpotType, stackBB: number) {
  switch (spot) {
    case 'RFI':
      return {
        allin: 'All-in 推全下',
        raise: stackBB <= 20 ? 'Min-Raise (2BB)' : 'Open 加注',
        call: 'Limp 溜入',
        fold: 'Fold 弃牌',
      }
    case 'SB_VS_BB':
      return {
        allin: 'All-in 推全下',
        raise: 'Open (3BB)',
        call: 'SB Limp 溜入',
        fold: 'Fold 弃牌',
      }
    case 'VS_RFI':
      return {
        allin: '3-Bet All-in',
        raise: '3-Bet 再加注',
        call: 'Flat Call 跟注',
        fold: 'Fold 弃牌',
      }
    case 'VS_3BET':
      return {
        allin: '4-Bet All-in',
        raise: '4-Bet 再加注',
        call: 'Call 3-Bet 跟注',
        fold: 'Fold 弃牌',
      }
    case 'VS_4BET':
      return {
        allin: '5-Bet All-in',
        raise: '5-Bet 小加注',
        call: 'Call 4-Bet 跟注',
        fold: 'Fold 弃牌',
      }
  }
}

function getRecommendedSizing(config: PreflopConfig): string {
  const { spot, position, stackBB, profile } = config
  if (spot === 'RFI') {
    if (stackBB <= 20) return '2.0BB Open / 20BB Push'
    if (position === 'SB') return '3.0BB Open / 1.0BB Limp'
    if (profile === 'exploit_station') return '3.0BB ~ 3.5BB（放大价值尺度）'
    return position === 'BTN' ? '2.2BB ~ 2.5BB' : '2.3BB ~ 2.5BB'
  }
  if (spot === 'SB_VS_BB') {
    return stackBB <= 20 ? '2.0BB / Limp / All-in 混合' : '3.0BB Open + 高频 Limp 混合'
  }
  if (spot === 'VS_RFI') {
    if (stackBB <= 20) return 'All-in Jam 或 2.6x 非全下诱捕'
    const isOOP = position === 'SB' || position === 'BB'
    const deep = stackBB >= 150 ? '（深筹码放大 0.5x）' : ''
    return isOOP ? `4.0x ~ 4.5x OOP 3-Bet${deep}` : `3.0x ~ 3.3x IP 3-Bet${deep}`
  }
  if (spot === 'VS_3BET') {
    if (stackBB <= 40) return 'All-in 推全下为主'
    return stackBB >= 150 ? '2.5x ~ 2.7x 4-Bet' : '2.2x ~ 2.4x 4-Bet'
  }
  return stackBB >= 150 ? 'Call IP 或 All-in Jam' : '5-Bet All-in Jam'
}

function buildStrategyNotes(config: PreflopConfig): string[] {
  const notes: string[] = []
  const { spot, stackBB, profile, position } = config

  if (stackBB <= 25) {
    notes.push(`短筹码（${Math.round(stackBB)}BB）：高牌原始胜率与口袋对价值大幅上升，同花小连张隐含赔率缩水，优先 Push/Fold。`)
  } else if (stackBB >= 140) {
    notes.push(`深筹码（${Math.round(stackBB)}BB）：同花 A-x、同花连张与中低口袋对的坚果隐含赔率显著提升，降低大牌全下频率、增加翻后控制。`)
  } else {
    notes.push(`有效筹码（${Math.round(stackBB)}BB）：平衡高牌阻断与翻后可玩性，兼顾范围优势与坚果覆盖率。`)
  }

  if ((config.reshoveThreat ?? 0) >= 0.25) {
    notes.push('后位存在短码再推全下威胁：自动收缩边缘同花小连张开池，提高强高牌与口袋对的接全下比重。')
  }

  if (spot === 'VS_RFI') {
    notes.push(
      position === 'SB'
        ? 'SB 处于最差不利位置（OOP），GTO 倾向以 3-Bet 或弃牌策略为主，极少冷跟注以防被 BB 挤压。'
        : position === 'BB'
          ? 'BB 享有最佳底池赔率且关闭行动，防守范围最宽，采用极化 3-Bet（顶强牌 + 弱同花阻断牌）。'
          : '有位置面对加注时，兼顾线性强牌 3-Bet 与隐含赔率跟注，防范后位挤压。',
    )
  } else if (spot === 'VS_3BET') {
    notes.push('面对 3-Bet 时，A5s/A4s 等同花阻断牌与强高牌承担 4-Bet 诈唬职责，中强牌根据位置与 SPR 决定跟注。')
  } else if (spot === 'VS_4BET') {
    notes.push('面对 4-Bet 时底池承诺度极高，范围高度极化为顶级价值与少量 A-blocker 5-Bet 诈唬。')
  }

  if (profile === 'exploit_station') {
    notes.push('剥削跟注站：大幅砍掉纯诈唬 3-Bet/4-Bet，拓宽 AQ/KQ/AJ/TT 等线性价值加注并增大下注尺度。')
  } else if (profile === 'exploit_nit') {
    notes.push('剥削紧弱对手：显著放宽偷盲与阻断 3-Bet 频率，但一旦遭到对手反加注，果断放弃边缘牌。')
  } else if (profile === 'icm_bubble') {
    notes.push('ICM 泡沫期：淘汰代价大于翻倍收益，大幅收紧边缘跟注全下范围，保留大筹码施压优势。')
  }

  return notes
}
