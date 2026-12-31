import { ALL_169_HANDS, CardId, Combo } from './cards'
import { Position, SpotType, StrategyProfile, TableFormat } from './preflopGto'
import {
  ActionKind,
  DecisionRangeMatrix,
  computeDecisionRangeMatrix,
  createFullRange,
} from './rangeNarrowing'
import { WeightedRange, createEmptyRange } from './rangeParser'
import { PotSlice } from './sidePots'
import { solveDcfr } from './dcfrSolver'

export type SparseRange = Record<string, number>

export function compressRange(range: WeightedRange): SparseRange {
  const out: SparseRange = {}
  for (const cell of ALL_169_HANDS) {
    const w = range[cell.label] ?? 0
    if (w >= 0.03) {
      out[cell.label] = Math.round(w * 100) / 100
    }
  }
  return out
}

export function decompressRange(sparse?: SparseRange): WeightedRange {
  if (!sparse) return createFullRange()
  const out = createEmptyRange()
  for (const [k, v] of Object.entries(sparse)) {
    out[k] = v
  }
  return out
}

export interface SnapshotSeat {
  id: number
  name: string
  isHero: boolean
  avatar: string
  personaSubtitle?: string
  profile: StrategyProfile
  position: Position
  stack: number
  committed: number
  totalInvested: number
  cards: Combo
  folded: boolean
  allIn: boolean
  lastActionText: string
  range: SparseRange
}

export interface StepFeedbackSummary {
  chosenLabel: string
  gtoBestLabel: string
  gtoFreqOfChosen: number
  evLossBB: number
  grade: '最佳 (GTO)' | '可行混合' | '偏离 (Inaccuracy)' | '严重失误 (Blunder)'
  explanation: string
}

export interface HandStepSnapshot {
  stepIndex: number
  street: 'preflop' | 'flop' | 'turn' | 'river' | 'showdown'
  board: CardId[]
  potBeforeBB: number
  potAfterBB: number
  currentBetBeforeBB: number
  facingBetBB: number
  preflopSpot: SpotType
  actorSeatId: number // -1 on final showdown/summary step
  actorName: string
  actorPosition: Position
  actorIsHero: boolean
  actorProfile: StrategyProfile
  primaryVillainSeatId: number | null
  actionKind?: ActionKind
  actionLabel: string
  amountBB: number
  heroHandEquityPct: number | null
  rangeVsRangeEquityPct: number | null
  heroNutSharePct: number | null
  villainNutSharePct: number | null
  potOddsPct: number
  mdfPct: number
  spr: number
  effectiveStackBB?: number
  effectiveStackDesc?: string
  reshoveThreat?: number
  facingAllInOnly?: boolean
  raiseEqualsAllIn?: boolean
  actualHandDecision?: {
    handLabel: string
    allin: number
    raise: number
    call: number
    fold: number
    ev: number
  } | null
  potSlices?: PotSlice[]
  seatsBefore: SnapshotSeat[]
  seatsAfter: SnapshotSeat[]
  feedback?: StepFeedbackSummary | null
}

export interface SavedHandRecord {
  id: string
  savedAt: number
  handNumber: number
  mode: 'hu' | '6max'
  tableFormat: TableFormat
  startingStackBB: number
  coachProfile: StrategyProfile
  buttonIndex: number
  heroPosition: Position
  heroCards: Combo
  heroHandLabel: string
  finalBoard: CardId[]
  finalPotBB: number
  heroDeltaBB: number
  totalEvLossBB: number
  winnerSummary: string
  winners: number[]
  opponentsSummary: string
  steps: HandStepSnapshot[]
}

const STORAGE_KEY = 'gto_lab_hand_history_v1'
const MAX_SAVED_HANDS = 40

export function loadHandHistory(): SavedHandRecord[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return []
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed as SavedHandRecord[]
  } catch {
    return []
  }
}

export function saveHandRecord(record: SavedHandRecord): SavedHandRecord[] {
  const existing = loadHandHistory().filter((h) => h.id !== record.id)
  const next = [record, ...existing].slice(0, MAX_SAVED_HANDS)
  persistHistory(next)
  return next
}

export function deleteHandRecord(id: string): SavedHandRecord[] {
  const next = loadHandHistory().filter((h) => h.id !== id)
  persistHistory(next)
  return next
}

export function clearHandHistory(): SavedHandRecord[] {
  persistHistory([])
  return []
}

function persistHistory(list: SavedHandRecord[]) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return
    // Trim oldest entries if localStorage quota is ever tight
    let working = list
    while (working.length > 0) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(working))
        return
      } catch {
        working = working.slice(0, Math.max(0, working.length - 5))
      }
    }
    window.localStorage.setItem(STORAGE_KEY, '[]')
  } catch {
    // ignore storage failures in private browsing
  }
}

/**
 * Reconstructs the full 13x13 GTO decision strategy matrix for any step in a saved hand!
 * Evaluates the exact action breakdown of the acting player's reaching range before their move.
 */
export function buildStepDecisionMatrix(
  record: SavedHandRecord,
  step: HandStepSnapshot,
  overrideProfile?: StrategyProfile,
): DecisionRangeMatrix | null {
  if (step.street === 'showdown' || step.actorSeatId < 0) return null
  const actorBefore = step.seatsBefore.find((s) => s.id === step.actorSeatId)
  if (!actorBefore) return null

  const villainSeat =
    step.seatsBefore.find((s) => s.id === step.primaryVillainSeatId) ??
    step.seatsBefore.find((s) => s.id !== step.actorSeatId && !s.folded)

  const fallbackEff = Math.max(
    1,
    Math.min(
      actorBefore.stack + actorBefore.committed,
      (villainSeat?.stack ?? actorBefore.stack) + (villainSeat?.committed ?? 0),
    ),
  )
  const effStack = step.effectiveStackBB ?? fallbackEff
  const liveOppsBefore = step.seatsBefore.filter(
    (s) => s.id !== step.actorSeatId && !s.folded && !s.allIn && s.stack > 0.001,
  )
  const facingAllInOnly = step.facingAllInOnly ?? (liveOppsBefore.length === 0 && step.facingBetBB > 0.001)
  const raiseEqualsAllIn = step.raiseEqualsAllIn ?? false
  const effectiveProfile =
    overrideProfile ?? (actorBefore.isHero ? record.coachProfile : actorBefore.profile)

  // On River in GTO mode, solve the ENTIRE 13x13 matrix with our true 2-player zero-sum DCFR Nash solver!
  if (step.street === 'river' && step.board.length === 5 && effectiveProfile === 'gto' && villainSeat) {
    const nSeats = step.seatsBefore.length
    const orderOf = (seatId: number) => (seatId - (record.buttonIndex + 1) + nSeats) % nSeats
    const actorIsIP = orderOf(actorBefore.id) > orderOf(villainSeat.id)
    const actorRange = decompressRange(actorBefore.range)
    const villainRange = decompressRange(villainSeat.range)

    const preBetPot =
      step.facingBetBB > 0.001
        ? Math.max(1, step.potBeforeBB - step.facingBetBB)
        : Math.max(1, step.potBeforeBB)
    const solverEffStack = facingAllInOnly
      ? Math.min(actorBefore.stack, step.facingBetBB)
      : effStack

    const dcfr = solveDcfr({
      board: step.board,
      oopRange: actorIsIP ? villainRange : actorRange,
      ipRange: actorIsIP ? actorRange : villainRange,
      potBB: preBetPot,
      effectiveStackBB: Math.max(0.5, solverEffStack),
      facingBetBB: step.facingBetBB > 0.001 ? step.facingBetBB : 0,
      actingPlayer: actorIsIP ? 1 : 0,
      betSizesPotPct: [0.33, 0.75, 1.25],
      iterations: 140,
      maxCombosPerSide: 280,
    })

    if (dcfr.rootActions.length > 0 && dcfr.rootPlayer === (actorIsIP ? 1 : 0)) {
      const cells: DecisionRangeMatrix['cells'] = {}
      let reachCombos = 0
      let sumAllin = 0
      let sumRaise = 0
      let sumCall = 0
      let sumFold = 0

      for (const cell of ALL_169_HANDS) {
        const st = dcfr.matrix169[cell.label]
        if (!st || st.weight <= 0.01) {
          cells[cell.label] = { weight: 0, allin: 0, raise: 0, call: 0, fold: 0, ev: 0 }
          continue
        }
        let allin = 0
        let raise = 0
        let call = 0
        let fold = 0
        dcfr.rootActions.forEach((act, idx) => {
          const p = st.probs[idx] ?? 0
          if (act.kind === 'fold') fold += p
          else if (act.kind === 'call' || act.kind === 'check') call += p
          else if (act.kind === 'allin' || act.potPct >= 100) allin += p
          else raise += p
        })
        const total = allin + raise + call + fold
        if (total > 0) {
          allin = Math.round((allin / total) * 100) / 100
          raise = Math.round((raise / total) * 100) / 100
          call = Math.round((call / total) * 100) / 100
          fold = Math.max(0, Math.round((1 - allin - raise - call) * 100) / 100)
        }
        cells[cell.label] = {
          weight: st.weight,
          allin,
          raise,
          call,
          fold,
          ev: st.evBB,
        }
        const eff = cell.combos * st.weight
        reachCombos += eff
        sumAllin += eff * allin
        sumRaise += eff * raise
        sumCall += eff * call
        sumFold += eff * fold
      }

      if (!overrideProfile && step.actualHandDecision) {
        const d = step.actualHandDecision
        const ex = cells[d.handLabel]
        if (ex) {
          cells[d.handLabel] = {
            ...ex,
            weight: Math.max(ex.weight, 0.25),
            allin: d.allin,
            raise: d.raise,
            call: d.call,
            fold: d.fold,
            ev: d.ev,
          }
        }
      }

      const denom = Math.max(1e-6, reachCombos)
      const facingBet = step.facingBetBB > 0.001
      return {
        street: 'river',
        facingBet,
        cells,
        actionLabels: facingBet
          ? {
              allin: 'Raise All-in',
              raise: 'Raise 加注',
              call: 'Call 跟注',
              fold: 'Fold 弃牌',
            }
          : {
              allin: 'Overbet / All-in',
              raise: 'Bet 下注',
              call: 'Check 过牌',
              fold: 'Fold (不可用)',
            },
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
  }

  const matrix = computeDecisionRangeMatrix({
    street: step.street,
    actorRange: decompressRange(actorBefore.range),
    board: step.board,
    potBB: Math.max(1, step.potBeforeBB),
    effectiveStackBB: effStack,
    facingBetBB: step.facingBetBB,
    position: actorBefore.position,
    villainPosition: villainSeat?.position ?? 'BB',
    spot: step.preflopSpot,
    tableFormat: record.tableFormat,
    profile: effectiveProfile,
    reshoveThreat: step.reshoveThreat ?? 0,
    facingAllInOnly,
    raiseEqualsAllIn,
  })

  // When viewing the default profile (not comparing an alternative profile), sync the actor's
  // exact hand cell with the recorded solver frequencies so the 13x13 chart and coaching grade
  // are 100% consistent (single source of truth).
  if (!overrideProfile && step.actualHandDecision) {
    const d = step.actualHandDecision
    const existing = matrix.cells[d.handLabel]
    if (existing) {
      matrix.cells[d.handLabel] = {
        ...existing,
        weight: Math.max(existing.weight, 0.25),
        allin: d.allin,
        raise: d.raise,
        call: d.call,
        fold: d.fold,
        ev: d.ev,
      }
    }
  }

  return matrix
}
