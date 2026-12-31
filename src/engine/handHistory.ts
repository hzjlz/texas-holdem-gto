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
    profile: overrideProfile ?? (actorBefore.isHero ? record.coachProfile : actorBefore.profile),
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
