import { ALL_169_HANDS } from './cards'
import {
  ParsedChart,
  RFI_100BB_CHARTS,
  RFI_20BB_CHARTS,
  VS_3BET_100BB_CHARTS,
  VS_4BET_100BB_CHARTS,
  VS_RFI_100BB_CHARTS,
  lookupChartFreq,
} from './preflopCharts'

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
    tag: 'GTO Wizard Calibrated',
    description: '校准至 GTO Wizard 100BB/20BB 现金桌与单挑均衡范围，平衡价值与阻断诈唬。',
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

// Hand structural descriptors for stack-depth interpolation & profile shifts
interface HandMeta {
  strength: number // 0..100
  allinPower: number // 0..100
  impliedOdds: number // 0..100
  blockerValue: number // 0..100
}

const HAND_META: Record<string, HandMeta> = {}

;(function initMeta() {
  for (const cell of ALL_169_HANDS) {
    const hi = cell.highRank
    const lo = cell.lowRank
    const gap = hi - lo

    let strength =
      cell.kind === 'pair'
        ? 48 + hi * 4.3
        : (hi === 12 ? 32 : hi === 11 ? 25 : hi === 10 ? 20 : hi * 1.55) +
          (lo === 11 ? 25 : lo === 10 ? 20 : lo * 1.45) +
          (cell.kind === 'suited' ? 11 : 0) -
          (gap === 1 ? -4 : gap === 2 ? -1 : Math.min(12, gap * 1.7)) +
          (hi === 12 && cell.kind === 'suited' && lo <= 3 ? 6 : 0)
    strength = Math.max(5, Math.min(100, strength))

    const allinPower =
      cell.kind === 'pair'
        ? Math.min(100, 56 + hi * 3.6)
        : Math.max(
            5,
            Math.min(100, hi * 4.4 + lo * 2.5 + (cell.kind === 'suited' ? 6 : 0) + (hi === 12 ? 12 : 0)),
          )

    let impliedOdds = 18
    if (cell.kind === 'pair') impliedOdds = 76 + (hi >= 4 && hi <= 9 ? 14 : 6)
    else if (cell.kind === 'suited') {
      if (hi === 12) impliedOdds = 84
      else if (gap === 1 && lo >= 2) impliedOdds = 88 - Math.abs(lo - 5) * 2
      else if (gap === 2 && lo >= 3) impliedOdds = 74 - Math.abs(lo - 5) * 2
      else impliedOdds = 45 + lo * 1.5
    } else if (hi >= 10 && lo >= 8) {
      impliedOdds = 44
    }

    let blockerValue = 12
    if (cell.kind !== 'pair') {
      if (hi === 12 && cell.kind === 'suited' && lo >= 1 && lo <= 4) blockerValue = 94
      else if (hi === 12 && cell.kind === 'suited') blockerValue = 80
      else if (hi === 12 && lo >= 8) blockerValue = 72
      else if (hi === 11 && cell.kind === 'suited' && lo >= 3 && lo <= 7) blockerValue = 70
      else if (cell.kind === 'suited' && gap === 1 && lo >= 3 && lo <= 7) blockerValue = 58
    }

    HAND_META[cell.label] = { strength, allinPower, impliedOdds, blockerValue }
  }
})()

const POSITION_ORDER: Record<Position, number> = {
  UTG: 0,
  'UTG+1': 1,
  LJ: 2,
  HJ: 3,
  CO: 4,
  BTN: 5,
  SB: 6,
  BB: 7,
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

function roundFreq(v: number): number {
  return Math.round(v * 100) / 100
}

function select100bbChart(config: PreflopConfig): ParsedChart {
  const { tableFormat, position, villainPosition, spot } = config

  if (spot === 'RFI' || spot === 'SB_VS_BB') {
    if (tableFormat === 'hu' && (position === 'BTN' || position === 'SB' || spot === 'SB_VS_BB')) {
      return RFI_100BB_CHARTS.HU_BTN
    }
    if (spot === 'SB_VS_BB' || position === 'SB') {
      return RFI_100BB_CHARTS.SB
    }
    if (tableFormat === '9max' && position === 'UTG') {
      return RFI_100BB_CHARTS['UTG+1']
    }
    return RFI_100BB_CHARTS[position] ?? RFI_100BB_CHARTS.CO
  }

  if (spot === 'VS_RFI') {
    if (tableFormat === 'hu') return VS_RFI_100BB_CHARTS.HU_BB_VS_BTN
    const vilLate = villainPosition === 'CO' || villainPosition === 'BTN' || villainPosition === 'SB'
    if (position === 'BB') {
      return vilLate ? VS_RFI_100BB_CHARTS.BB_VS_BTN : VS_RFI_100BB_CHARTS.BB_VS_EP
    }
    if (position === 'SB') {
      return vilLate ? VS_RFI_100BB_CHARTS.SB_VS_LP : VS_RFI_100BB_CHARTS.SB_VS_EP
    }
    return vilLate ? VS_RFI_100BB_CHARTS.IP_VS_LP : VS_RFI_100BB_CHARTS.IP_VS_EP
  }

  if (spot === 'VS_3BET') {
    const isIP =
      (tableFormat === 'hu' && position === 'BTN') ||
      (position !== 'SB' &&
        position !== 'BB' &&
        (villainPosition === 'SB' ||
          villainPosition === 'BB' ||
          POSITION_ORDER[position] > POSITION_ORDER[villainPosition]))
    return isIP ? VS_3BET_100BB_CHARTS.IP : VS_3BET_100BB_CHARTS.OOP
  }

  return VS_4BET_100BB_CHARTS.STANDARD
}

function select20bbRfiChart(config: PreflopConfig): ParsedChart {
  if (config.tableFormat === 'hu') return RFI_20BB_CHARTS.HU_BTN
  if (config.spot === 'SB_VS_BB' || config.position === 'SB') return RFI_20BB_CHARTS.SB
  if (config.position === 'BTN') return RFI_20BB_CHARTS.BTN
  if (config.position === 'CO' || config.position === 'HJ') return RFI_20BB_CHARTS.CO
  return RFI_20BB_CHARTS.UTG
}

export function generatePreflopSolution(config: PreflopConfig): PreflopSolution {
  const { spot, stackBB, profile, ante, reshoveThreat = 0 } = config
  const clampedStack = Math.max(5, Math.min(300, stackBB))

  // Continuous stack interpolation: 0 = 100BB baseline, 1 = 20BB short-stack, deepFactor > 0 for 120..250BB
  const shortBlend = clamp01((60 - clampedStack) / 40)
  const deepBlend = clamp01((clampedStack - 110) / 110)
  const threat = clamp01(reshoveThreat)

  const chart100 = select100bbChart(config)
  const chart20 = spot === 'RFI' || spot === 'SB_VS_BB' ? select20bbRfiChart(config) : null

  const actionLabels = getActionLabels(spot, clampedStack)
  const matrix: Record<string, ActionFrequencies> = {}

  let sumAllin = 0
  let sumRaise = 0
  let sumCall = 0
  let sumFold = 0

  for (const cell of ALL_169_HANDS) {
    const meta = HAND_META[cell.label]
    const f100 = lookupChartFreq(chart100, cell.label)

    let allin = f100.allin
    let raise = f100.raise
    let call = f100.call

    // 1. Short-stack interpolation (blends cleanly into 20BB Push/Fold / 3-Bet Jam equilibrium)
    if (shortBlend > 0.01) {
      if (chart20) {
        const f20 = lookupChartFreq(chart20, cell.label)
        allin = f100.allin * (1 - shortBlend) + f20.allin * shortBlend
        raise = f100.raise * (1 - shortBlend) + f20.raise * shortBlend
        call = f100.call * (1 - shortBlend) + f20.call * shortBlend
      } else if (spot === 'VS_RFI' || spot === 'VS_3BET') {
        // Short-stack facing open/3bet: convert non-allin 3bet/4bet into jams and drop low-implied-odds suited connectors
        const jamConvert =
          meta.allinPower >= 68
            ? shortBlend * 0.85
            : meta.blockerValue >= 70 && meta.allinPower >= 58
              ? shortBlend * 0.6
              : shortBlend * 0.25
        allin = clamp01(allin + raise * jamConvert)
        raise = Math.max(0, raise * (1 - jamConvert))
        if (meta.impliedOdds >= 70 && meta.allinPower < 55) {
          // Small suited connectors & small pairs lose implied odds at 20BB
          call *= 1 - shortBlend * 0.55
        }
      } else if (spot === 'VS_4BET') {
        allin = clamp01(allin + call * shortBlend * 0.7)
        call *= 1 - shortBlend * 0.7
      }
    }

    // 2. Deep-stack adjustment (150-250BB): more flatting with implied-odds hands, less 5-bet jamming with QQ/AKo
    if (deepBlend > 0.01) {
      if (meta.impliedOdds >= 72 && (spot === 'VS_RFI' || spot === 'VS_3BET')) {
        const addCall = deepBlend * 0.28 * (1 - allin - raise - call)
        call = clamp01(call + addCall)
      }
      if (spot === 'VS_4BET' && meta.strength >= 84 && meta.strength < 94) {
        const shift = allin * deepBlend * 0.5
        allin -= shift
        call = clamp01(call + shift)
      }
    }

    // 3. Ante widens opening / defending slightly (~3-4% more hands)
    if (ante && allin + raise + call < 0.95 && meta.strength >= 42) {
      const anteBoost = 0.08
      if (spot === 'RFI' || spot === 'SB_VS_BB') raise = clamp01(raise + anteBoost)
      else call = clamp01(call + anteBoost)
    }

    // 4. Multi-stack behind short-stack re-shove threat (tightens low-calloff hands, keeps high-card calloffs)
    if (threat > 0.1 && (spot === 'RFI' || spot === 'SB_VS_BB')) {
      if (meta.allinPower < 54 && meta.impliedOdds >= 65) {
        raise *= 1 - threat * 0.45
      }
    }

    // 5. Strategy profile deviations from GTO baseline
    const activeBefore = allin + raise + call
    if (profile === 'tight') {
      if (meta.strength < 68) {
        raise *= 0.62
        call *= 0.68
        allin *= 0.75
      } else {
        raise *= 0.9
      }
    } else if (profile === 'lag') {
      if (activeBefore < 0.95 && meta.strength >= 36) {
        const boost = meta.blockerValue >= 56 || meta.impliedOdds >= 68 ? 0.26 : 0.14
        raise = clamp01(raise + boost * (1 - activeBefore))
      }
      if (call > 0.2 && meta.blockerValue >= 60) {
        const shift = call * 0.3
        call -= shift
        raise = clamp01(raise + shift)
      }
    } else if (profile === 'exploit_station') {
      // Vs calling station: remove polarized low-equity bluffs, widen linear high-card value raises
      if (meta.strength < 58 && spot !== 'RFI' && spot !== 'SB_VS_BB') {
        raise *= 0.2
        allin *= 0.15
      } else if (meta.strength >= 64) {
        const shift = call * 0.45
        call -= shift
        raise = clamp01(raise + shift)
      }
    } else if (profile === 'exploit_nit') {
      // Vs nit: steal super wide in RFI/3bet bluffs, overfold facing 3bet/4bet aggression
      if (spot === 'RFI' || spot === 'SB_VS_BB') {
        if (meta.strength >= 30) raise = clamp01(raise + 0.3 * (1 - activeBefore))
      } else if (spot === 'VS_RFI') {
        if (meta.blockerValue >= 55) raise = clamp01(raise + 0.25)
        call *= 0.7
      } else {
        // Facing Nit's 3-Bet / 4-Bet: tighten massively!
        if (meta.strength < 80) {
          raise *= 0.35
          call *= 0.45
          allin *= 0.35
        }
      }
    } else if (profile === 'icm_bubble') {
      // High risk premium: fold marginal calls, retain high-blocker pressure
      call *= 0.52
      if (meta.strength < 66) {
        raise *= 0.72
        allin *= 0.65
      }
    }

    // Normalize
    const sumActive = allin + raise + call
    if (sumActive > 1) {
      const inv = 1 / sumActive
      allin *= inv
      raise *= inv
      call *= inv
    }

    if (allin < 0.03) allin = 0
    if (raise < 0.03) raise = 0
    if (call < 0.03) call = 0
    const cleanActive = allin + raise + call
    let fold = 0
    if (cleanActive > 0.97) {
      const inv = 1 / cleanActive
      allin *= inv
      raise *= inv
      call *= inv
      fold = 0
    } else {
      fold = Math.max(0, 1 - cleanActive)
    }

    // Calibrated preflop EV estimate in BB
    const ev =
      cleanActive <= 0.01
        ? 0
        : ((meta.strength - 50) / 11) * cleanActive * (spot === 'VS_4BET' ? 2.8 : spot === 'VS_3BET' ? 1.8 : 1.0)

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
        raise: stackBB <= 25 ? 'Min-Raise (2BB)' : 'Open 加注',
        call: 'Limp 溜入',
        fold: 'Fold 弃牌',
      }
    case 'SB_VS_BB':
      return {
        allin: 'All-in 推全下',
        raise: stackBB <= 25 ? 'Min-Raise (2BB)' : 'Open (2.5~3BB)',
        call: 'Limp 溜入',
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
  const { spot, position, stackBB, profile, tableFormat } = config
  if (spot === 'RFI' || spot === 'SB_VS_BB') {
    if (tableFormat === 'hu') return stackBB <= 25 ? '2.0BB Open / Limp / Push 混合' : '2.0BB~2.5BB Open (67%) + Limp (15%)'
    if (stackBB <= 25) return '2.0BB Min-Raise / Push 混合'
    if (position === 'SB') return '3.0BB Open + 少量 Limp'
    if (profile === 'exploit_station') return '3.0BB ~ 3.5BB（放大价值尺度）'
    return position === 'BTN' ? '2.2BB ~ 2.5BB' : '2.3BB ~ 2.5BB'
  }
  if (spot === 'VS_RFI') {
    if (stackBB <= 25) return '3-Bet All-in Jam 或小 3-Bet 诱捕'
    const isOOP = position === 'SB' || position === 'BB'
    const deep = stackBB >= 150 ? '（深筹码放大 0.5x）' : ''
    return isOOP ? `4.0x ~ 4.5x OOP 3-Bet${deep}` : `3.0x ~ 3.3x IP 3-Bet${deep}`
  }
  if (spot === 'VS_3BET') {
    if (stackBB <= 40) return 'All-in 推全下为主'
    return stackBB >= 150 ? '2.5x ~ 2.7x 4-Bet' : '2.2x ~ 2.4x 4-Bet'
  }
  return stackBB >= 150 ? 'Call IP 或 5-Bet All-in Jam' : '5-Bet All-in Jam'
}

function buildStrategyNotes(config: PreflopConfig): string[] {
  const notes: string[] = []
  const { spot, stackBB, profile, position, tableFormat } = config

  if (tableFormat === 'hu' && (spot === 'RFI' || spot === 'SB_VS_BB')) {
    notes.push('HU BTN 100BB 校准至 GTO Wizard 标准：总入池约 82%（Raise ~67% + Limp ~15%），仅弃掉最弱 ~18% 垃圾杂色牌。')
  } else if (stackBB <= 25) {
    notes.push(`短筹码（${Math.round(stackBB)}BB）：插值切换至 20BB Nash Push/Fold + Min-Raise 混合骨架，高牌与对子价值大幅提升。`)
  } else if (stackBB >= 140) {
    notes.push(`深筹码（${Math.round(stackBB)}BB）：扩宽同花连张与口袋对的隐含赔率跟注，降低 4-Bet 面对强牌的轻率全下。`)
  } else {
    notes.push(`标准深度（${Math.round(stackBB)}BB）：基准范围对齐 GTO Wizard NL500 6-Max 求解结构（UTG ~17.5% → BTN ~44.5%）。`)
  }

  if (spot === 'VS_RFI') {
    notes.push(
      position === 'SB'
        ? 'SB 现金桌采用 GTO Wizard 纯 3-Bet or Fold 策略（极低冷跟注率），避免在最差位置被抽水与 BB 挤压双重惩罚。'
        : position === 'BB'
          ? 'BB 面对开池采用极化 3-Bet（顶级价值 + A5s-A2s/K5s/同花隔张阻断诈唬）+ 超宽平跟防守。'
          : '有位置面对加注以线性强牌与同花轮子 A 3-Bet 为主，保留中对与强同花连张平跟。',
    )
  }

  if ((config.reshoveThreat ?? 0) >= 0.25) {
    notes.push('后位存在短码再推全下威胁：自动收紧低接全下胜率的同花小连张，保留高牌与口袋对。')
  }

  if (profile === 'exploit_station') {
    notes.push('剥削跟注站：剔除纯阻断诈唬 3-Bet，改用线性高牌/中对价值加注。')
  } else if (profile === 'exploit_nit') {
    notes.push('剥削紧弱对手：偷盲与轻度 3-Bet 大幅放宽，但面对对手 3-Bet/4-Bet 反击果断弃牌。')
  } else if (profile === 'icm_bubble') {
    notes.push('ICM 泡沫期：显著提高跟注风险溢价，减少边缘平跟。')
  }

  return notes
}
