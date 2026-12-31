import { ALL_169_HANDS } from './cards'
import { parseRangeString, WeightedRange } from './rangeParser'

/**
 * Calibrated GTO Wizard 100BB Cash (NL500 Rake) & HU 100BB Reference Range Charts.
 * Target frequencies aligned with modern MonkerSolver / GTO Wizard preflop solutions:
 *
 * 6-Max 100BB RFI:
 *   UTG: ~17.5% | HJ: ~22.5% | CO: ~29.5% | BTN: ~44.5% | SB: ~42.5% (Raise ~37% + Limp ~5%)
 * HU 100BB BTN (SB):
 *   ~82.5% total VPIP (Raise ~67% + Limp ~15.5%, Fold ~17.5%)
 *
 * 6-Max 100BB vs RFI:
 *   SB: Pure 3-Bet or Fold (~11.5% 3-Bet, ~0% Cold Call vs CO/BTN in raked cash)
 *   BB vs BTN: ~57% total defend (~13% polarized 3-Bet + ~44% Call)
 *   BB vs UTG: ~36% total defend (~6.5% 3-Bet + ~29.5% Call)
 *   IP (BTN vs CO): ~10.5% 3-Bet + ~9.5% Cold Call
 */

export interface ChartSpec {
  allin?: string
  raise?: string
  call?: string
}

export interface ParsedChart {
  allin: WeightedRange
  raise: WeightedRange
  call: WeightedRange
}

function compileChart(spec: ChartSpec): ParsedChart {
  return {
    allin: spec.allin ? parseRangeString(spec.allin) : {},
    raise: spec.raise ? parseRangeString(spec.raise) : {},
    call: spec.call ? parseRangeString(spec.call) : {},
  }
}

// ============================================================
// 1. RFI CHARTS (100BB Baseline, GTO Wizard 6-Max NL500 & HU)
// ============================================================
export const RFI_100BB_CHARTS: Record<string, ParsedChart> = {
  // UTG 6-Max (~17.5% GTO Wizard NL500): 55+, 44:0.4, A2s+, K9s+, Q9s+, J9s+, T9s, 98s, 87s:0.6, 76s:0.5, ATo+, KJo+, QJo:0.4
  UTG: compileChart({
    raise:
      '55+, 44:0.4, A2s+, K9s+, Q9s+, J9s+, T9s, 98s, 87s:0.6, 76s:0.5, 65s:0.4, ATo+, KJo+, QJo:0.4',
  }),

  // UTG+1 / 9-Max EP (~13.5%)
  'UTG+1': compileChart({
    raise:
      '77+, 66:0.6, 55:0.3, ATs+, A5s:0.75, A4s:0.45, KTs+, QTs+, JTs, T9s:0.75, 98s:0.35, AJo+, KQo:0.8',
  }),

  // LJ 9-Max (~16.5%)
  LJ: compileChart({
    raise:
      '66+, 55:0.45, ATs+, A9s:0.4, A5s-A4s, KTs+, K9s:0.5, QTs+, Q9s:0.35, JTs, J9s:0.5, T9s, 98s:0.5, 87s:0.35, AJo+, ATo:0.4, KQo, KJo:0.3',
  }),

  // HJ 6-Max (~22.5%)
  HJ: compileChart({
    raise:
      '55+, 44:0.5, 33:0.25, A2s+, K9s+, K8s:0.45, Q9s+, Q8s:0.3, J9s+, T8s+, 98s, 87s, 76s:0.75, 65s:0.6, 54s:0.35, ATo+, KJo+, QJo:0.75, A9o:0.2',
  }),

  // CO 6-Max (~29.5%)
  CO: compileChart({
    raise:
      '33+, 22:0.55, A2s+, K6s+, K5s:0.6, Q8s+, Q7s:0.4, J8s+, J7s:0.35, T8s+, T7s:0.4, 97s+, 86s+, 76s, 75s:0.5, 65s, 54s, A9o+, A8o:0.45, KTo+, QTo+, JTo, A5o:0.3',
  }),

  // BTN 6-Max (~44.5%)
  BTN: compileChart({
    raise:
      '22+, A2s+, K2s+, Q2s+, J5s+, J4s:0.5, T6s+, T5s:0.4, 96s+, 85s+, 75s+, 74s:0.4, 64s+, 53s+, 43s:0.65, A4o+, A3o:0.7, A2o:0.5, K8o+, K7o:0.5, Q9o+, Q8o:0.6, J9o+, J8o:0.45, T8o+, 98o, 87o:0.5',
  }),

  // SB 6-Max vs BB (~43%: Raise ~38% + Limp ~5% in raked cash)
  SB: compileChart({
    raise:
      '22+, A2s+, K2s+, Q3s+, Q2s:0.6, J5s+, T6s+, 96s+, 85s+, 75s+, 64s+, 54s, 53s:0.6, 43s:0.4, A5o+, A4o:0.6, K8o+, Q9o+, J9o+, T9o, 98o:0.7, 87o:0.45',
    call:
      'Q2s:0.4, J4s:0.6, J3s:0.4, T5s:0.6, 95s:0.6, 84s:0.5, 74s:0.6, 63s:0.5, 43s:0.4, A3o:0.6, A2o:0.55, K7o:0.6, K6o:0.45, Q8o:0.65, J8o:0.65, T8o:0.65, 97o:0.45',
  }),

  // HU BTN (SB) 100BB (~82.5% VPIP: Raise ~67% + Limp ~15.5%, Fold only worst ~17.5% trash!)
  HU_BTN: compileChart({
    raise:
      '22+, A2s+, K2s+, Q2s+, J2s+, T2s+, 94s+, 84s+, 74s+, 63s+, 53s+, 43s, 32s:0.45, A2o+, K2o+, Q4o+, Q3o:0.6, J6o+, J5o:0.5, T7o+, T6o:0.5, 97o+, 86o+, 76o, 75o:0.6, 65o, 54o:0.7',
    call:
      '93s:0.75, 92s:0.65, 83s:0.7, 82s:0.55, 73s:0.75, 72s:0.45, 62s:0.6, 52s:0.65, 42s:0.6, 32s:0.45, Q3o:0.4, Q2o:0.8, J5o:0.5, J4o:0.75, J3o:0.6, J2o:0.4, T6o:0.5, T5o:0.7, T4o:0.5, 96o:0.75, 95o:0.55, 85o:0.65, 75o:0.4, 74o:0.45, 64o:0.65, 54o:0.3, 53o:0.45',
  }),
}

// ============================================================
// 2. VS RFI CHARTS (100BB GTO Wizard)
// ============================================================
export const VS_RFI_100BB_CHARTS: Record<string, ParsedChart> = {
  // IP vs EP/MP (e.g. BTN/CO vs UTG/HJ): tight polarized 3bet (~7.5%) + selective call (~9.5%)
  IP_VS_EP: compileChart({
    raise:
      'QQ+, JJ:0.65, TT:0.35, AKs, AQs, AJs:0.5, A5s, A4s:0.65, KQs:0.6, KJs:0.35, QJs:0.3, JTs:0.3, 76s:0.3, 65s:0.3, AKo, AQo:0.45',
    call:
      'JJ:0.35, TT:0.65, 99-66, 55:0.55, AQs:0.0, AJs:0.5, ATs, KQs:0.4, KJs:0.65, KTs:0.75, QJs:0.7, QTs:0.75, JTs:0.7, T9s:0.75, 98s:0.6, 87s:0.5, AQo:0.55, KQo:0.35',
  }),

  // IP vs Late (e.g. BTN vs CO): wider linear+polar 3bet (~11%) + call (~12%)
  IP_VS_LP: compileChart({
    raise:
      'TT+, 99:0.45, AJs+, ATs:0.45, A5s-A3s, KJs+, KTs:0.45, K5s:0.4, QJs:0.65, QTs:0.4, JTs:0.45, T9s:0.4, 87s:0.35, 76s:0.35, 65s:0.4, AQo+, AJo:0.45, KQo:0.55',
    call:
      '99:0.55, 88-55, 44:0.4, ATs:0.55, A9s-A6s, KTs:0.55, K9s:0.65, QJs:0.35, QTs:0.6, Q9s:0.55, JTs:0.55, J9s:0.5, T9s:0.6, 98s:0.7, 87s:0.55, 76s:0.45, AJo:0.55, ATo:0.35, KQo:0.45, KJo:0.3',
  }),

  // SB vs EP/MP: Pure 3-Bet or Fold (GTO Wizard NL500 cash rake eliminates SB cold-calling!)
  SB_VS_EP: compileChart({
    raise:
      'TT+, 99:0.55, 88:0.3, ATs+, A5s:0.75, A4s:0.5, KJs+, KTs:0.55, QJs:0.65, JTs:0.6, T9s:0.45, AQo+, AJo:0.4, KQo:0.5',
    call: '88:0.15, 77:0.15, AQs:0.0',
  }),

  // SB vs CO/BTN: Pure 3-Bet or Fold (~12.5% 3-Bet)
  SB_VS_LP: compileChart({
    raise:
      '88+, 77:0.6, 66:0.35, A9s+, A5s-A2s, KTs+, K9s:0.6, K8s:0.35, QTs+, Q9s:0.5, J9s+, T9s, 98s:0.65, 87s:0.5, 76s:0.45, AJo+, ATo:0.65, KQo, KJo:0.6, QJo:0.35',
    call: '66:0.15, 55:0.15',
  }),

  // BB vs EP/MP (~36% defend: ~6.5% polarized 3-bet + ~29.5% call)
  BB_VS_EP: compileChart({
    raise:
      'QQ+, JJ:0.65, TT:0.35, AKs, AQs:0.75, AJs:0.35, A5s:0.7, A4s:0.55, KQs:0.45, K5s:0.3, QJs:0.3, J9s:0.3, T8s:0.3, 76s:0.35, 65s:0.35, AKo, AQo:0.35',
    call:
      'JJ:0.35, TT:0.65, 99-22, AQs:0.25, AJs:0.65, ATs-A6s, A5s:0.3, A4s:0.45, A3s-A2s, KQs:0.55, KJs-K6s, K5s:0.55, K4s-K2s:0.4, QJs:0.7, QTs-Q7s, JTs-J8s, T9s-T7s, 98s-97s, 87s-86s, 76s:0.65, 65s:0.65, 54s, AQo:0.65, AJo-ATo, KQo, KJo:0.75, QJo:0.6',
  }),

  // BB vs BTN (~56% defend: ~13% polarized 3-bet + ~43% call)
  BB_VS_BTN: compileChart({
    raise:
      '99+, 88:0.45, AJs+, ATs:0.6, A9s:0.35, A5s-A2s:0.5, KJs+, KTs:0.55, K7s-K5s:0.45, QJs:0.6, QTs:0.45, Q6s-Q5s:0.35, JTs:0.45, J7s:0.35, T7s:0.35, 96s:0.3, 86s:0.35, 75s:0.35, 64s:0.35, 53s:0.35, AJo+, ATo:0.45, KQo:0.7, KJo:0.35, QJo:0.3',
    call:
      '88:0.55, 77-22, ATs:0.4, A9s:0.65, A8s-A6s, A5s-A2s:0.5, KTs:0.45, K9s-K2s, QJs:0.4, QTs:0.55, Q9s-Q2s, JTs:0.55, J9s-J3s, T9s-T5s, 98s-95s, 87s-85s, 76s-74s, 65s-63s, 54s-53s, 43s, ATo:0.55, A9o-A2o, KQo:0.3, KJo:0.65, KTo-K6o, QJo:0.7, QTo-Q7o, JTo-J8o, T9o-T8o, 98o, 87o:0.7, 76o:0.5',
  }),

  // HU BB vs BTN (~71% defend: ~16.5% 3-Bet + ~54.5% Call)
  HU_BB_VS_BTN: compileChart({
    raise:
      '88+, 77:0.5, 66:0.3, ATs+, A9s:0.55, A5s-A2s:0.55, KTs+, K9s:0.5, K6s-K4s:0.45, QTs+, Q9s:0.4, Q6s-Q4s:0.35, J9s+:0.5, J7s-J6s:0.35, T8s+:0.45, 97s:0.4, 86s:0.4, 75s:0.4, 64s:0.4, 53s:0.4, ATo+, A9o:0.45, KQo, KJo:0.6, KTo:0.35, QJo:0.45, QTo:0.3, JTo:0.3',
    call:
      '77:0.5, 66:0.7, 55-22, A9s:0.45, A8s-A6s, A5s-A2s:0.45, K9s:0.5, K8s-K2s, Q9s:0.6, Q8s-Q2s, J9s+:0.5, J8s-J2s, T8s+:0.55, T7s-T2s, 98s, 97s:0.6, 96s-93s, 87s, 86s:0.6, 85s-83s, 76s, 75s:0.6, 74s-73s, 65s, 64s:0.6, 63s-62s, 54s, 53s:0.6, 52s, 43s, 42s:0.6, 32s:0.6, A9o:0.55, A8o-A2o, KJo:0.4, KTo:0.65, K9o-K2o, QJo:0.55, QTo:0.7, Q9o-Q4o, JTo:0.7, J9o-J5o, T9o-T6o, 98o-96o, 87o-86o, 76o-75o, 65o, 54o',
  }),
}

// ============================================================
// 3. VS 3-BET & VS 4-BET CHARTS (100BB GTO Wizard)
// ============================================================
export const VS_3BET_100BB_CHARTS: Record<string, ParsedChart> = {
  // Opener IP vs 3-Bet (e.g. BTN vs BB/SB 3-Bet): wider calls (~45% of open), polar 4-bet
  IP: compileChart({
    raise:
      'QQ+, JJ:0.4, AKs, AQs:0.35, A5s:0.75, A4s:0.6, KQs:0.3, KJs:0.3, K5s:0.35, QTs:0.25, AKo, AQo:0.45, AJo:0.3, KQo:0.4',
    call:
      'JJ:0.6, TT-66, 55:0.5, AQs:0.65, AJs-A8s, A5s:0.25, A4s:0.4, A3s-A2s:0.65, KQs:0.7, KJs:0.7, KTs-K9s, QJs-Q9s, JTs-J9s, T9s, 98s, 87s:0.75, 76s:0.65, 65s:0.6, AQo:0.55, AJo:0.5, KQo:0.6',
  }),

  // Opener OOP vs 3-Bet (e.g. UTG/CO vs BTN 3-Bet): tighter calls, slightly more 4-betting
  OOP: compileChart({
    raise:
      'QQ+, JJ:0.55, TT:0.25, AKs, AQs:0.45, A5s:0.8, A4s:0.55, KQs:0.35, AKo, AQo:0.55, KQo:0.35',
    call:
      'JJ:0.45, TT:0.75, 99-77, 66:0.5, AQs:0.55, AJs, ATs:0.7, KQs:0.65, KJs:0.75, KTs:0.5, QJs:0.8, QTs:0.5, JTs:0.75, T9s:0.65, 98s:0.5, 87s:0.35, AQo:0.45',
  }),
}

export const VS_4BET_100BB_CHARTS: Record<string, ParsedChart> = {
  STANDARD: compileChart({
    allin: 'KK+, QQ:0.7, JJ:0.3, AKs, AKo:0.8, A5s:0.45, A4s:0.25',
    call: 'QQ:0.3, JJ:0.6, TT:0.75, 99:0.35, AQs:0.75, AJs:0.35, KQs:0.55, AKo:0.2, A5s:0.3',
  }),
}

// ============================================================
// 4. SHORT-STACK 20BB NASH PUSH/FOLD + MIN-RAISE CHARTS
// ============================================================
export const RFI_20BB_CHARTS: Record<string, ParsedChart> = {
  UTG: compileChart({
    allin: '77-44, A9s-A7s:0.6, A5s-A4s:0.7, KJs-KTs:0.4, AQo-AJo:0.45, KQo:0.4',
    raise: '88+, ATs+, KQs, KJs:0.6, KTs:0.5, QJs, QTs:0.6, JTs:0.7, T9s:0.4, AKo, AQo:0.55, AJo:0.45, ATo:0.6, KQo:0.5, KJo:0.35',
  }),
  CO: compileChart({
    allin: '88-22, A9s-A2s:0.7, K9s-K8s:0.5, Q9s:0.4, AJo-A8o:0.65, KJo-KTo:0.5',
    raise: '99+, ATs+, KTs+, QTs+, J9s+, T9s, 98s:0.7, 87s:0.5, AKo-AQo, AJo:0.35, KQo, KJo:0.4, QJo:0.65',
  }),
  BTN: compileChart({
    allin: '77-22, A9s-A2s:0.75, K9s-K4s:0.5, Q9s-Q7s:0.4, J8s+:0.35, ATo-A2o:0.75, KJo-K8o:0.6, QTo+:0.55, JTo:0.5',
    raise: '88+, ATs+, KTs+, QTs+, J9s+, T8s+, 97s+, 87s, 76s, AKo-AJo, KQo, QJo:0.45',
  }),
  SB: compileChart({
    allin:
      '88-22, A9s-A2s, K9s-K2s:0.75, Q9s-Q5s:0.65, J8s+:0.55, T8s+:0.5, 97s+:0.4, 87s:0.4, AJo-A2o, KJo-K5o:0.75, QTo-Q8o:0.65, J9o+:0.55, T9o:0.5',
    raise: '99+, ATs+, KTs+, QTs+, JTs:0.45, AKo-AQo, KQo',
    call: 'Q4s-Q2s:0.65, J7s-J4s:0.65, T7s-T5s:0.65, 96s:0.6, 86s-85s:0.6, 75s+:0.6, 64s+:0.6, 54s:0.65, K4o-K2o:0.55, Q7o-Q6o:0.5, J8o:0.5, T8o:0.5, 98o:0.55',
  }),
  HU_BTN: compileChart({
    allin:
      '77-22, A8s-A2s:0.8, K8s-K2s:0.65, Q8s-Q4s:0.55, J8s-J6s:0.45, T8s-T7s:0.4, A9o-A2o:0.85, KTo-K4o:0.7, Q9o-Q7o:0.55, J9o-J8o:0.45, T9o:0.45',
    raise: '88+, A9s+, K9s+, Q9s+, J9s+, T9s, 98s:0.5, AKo-ATo, KQo-KJo, QJo-QTo, JTo',
    call:
      'Q3s-Q2s:0.75, J5s-J2s:0.7, T6s-T2s:0.7, 97s-92s:0.7, 87s-82s:0.7, 76s-72s:0.65, 65s-62s:0.65, 54s-52s:0.65, 43s-42s:0.6, 32s:0.5, K3o-K2o:0.7, Q6o-Q2o:0.65, J7o-J3o:0.6, T8o-T4o:0.6, 98o-95o:0.6, 87o-85o:0.6, 76o-75o:0.55, 65o:0.6, 54o:0.55',
  }),
}

// Helper to verify every hand exists cleanly
export function lookupChartFreq(chart: ParsedChart, label: string) {
  const allin = chart.allin[label] ?? 0
  const raise = chart.raise[label] ?? 0
  const call = chart.call[label] ?? 0
  const sum = allin + raise + call
  if (sum > 1) {
    return {
      allin: allin / sum,
      raise: raise / sum,
      call: call / sum,
      fold: 0,
    }
  }
  return {
    allin,
    raise,
    call,
    fold: Math.max(0, 1 - sum),
  }
}

export function chartVpipPct(chart: ParsedChart): number {
  let combos = 0
  for (const cell of ALL_169_HANDS) {
    const f = lookupChartFreq(chart, cell.label)
    combos += cell.combos * (1 - f.fold)
  }
  return (combos / 1326) * 100
}
