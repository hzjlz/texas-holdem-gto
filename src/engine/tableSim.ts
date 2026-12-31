import { CardId, Combo, normalizeComboLabel } from './cards'
import { EquityResult, calculateEquity } from './equity'
import { HAND_CATEGORY_NAMES, evaluateCards, scoreCategory } from './evaluator'
import {
  ActionFrequencies,
  Position,
  SpotType,
  StrategyProfile,
  TableFormat,
  generatePreflopSolution,
} from './preflopGto'
import { PostflopSolution, solvePostflopSpot } from './postflopSolver'
import {
  ActionKind,
  cloneRange,
  createFullRange,
  narrowPostflopRange,
  narrowPreflopRange,
} from './rangeNarrowing'
import { WeightedRange, rangeStats } from './rangeParser'
import {
  HandStepSnapshot,
  SavedHandRecord,
  SnapshotSeat,
  compressRange,
} from './handHistory'
import {
  EffectiveStackContext,
  PotPayout,
  PotSlice,
  analyzeEffectiveStacks,
  buildSidePots,
  resolvePotPayouts,
} from './sidePots'

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown'

export type BotPersonaId =
  | 'gto_pro'
  | 'tag_reg'
  | 'nit_rock'
  | 'lag_shark'
  | 'calling_station'
  | 'maniac'
  | 'icm_pro'

export interface BotPersona {
  id: BotPersonaId
  name: string
  subtitle: string
  profile: StrategyProfile
  avatar: string
  badgeColor: string
  styleNote: string
}

export const BOT_PERSONAS: Record<BotPersonaId, BotPersona> = {
  gto_pro: {
    id: 'gto_pro',
    name: 'AlphaGTO',
    subtitle: '均衡求解器型',
    profile: 'gto',
    avatar: '🤖',
    badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    styleNote: '严格按 GTO Wizard 范围与 DCFR 平衡价值与诈唬，难以剥削。',
  },
  tag_reg: {
    id: 'tag_reg',
    name: '紧凶常客 TAG',
    subtitle: '稳健紧凶型',
    profile: 'tight',
    avatar: '🎯',
    badgeColor: 'bg-teal-500/20 text-teal-300 border-teal-500/40',
    styleNote: '起手严谨、有位置强攻、翻后价值下注扎实，典型高胜率常客。',
  },
  nit_rock: {
    id: 'nit_rock',
    name: '老岩石 Nit',
    subtitle: '紧弱保守型',
    profile: 'tight',
    avatar: '🪨',
    badgeColor: 'bg-slate-500/25 text-slate-300 border-slate-500/40',
    styleNote: '入池极紧、很少诈唬、面对持续施压容易过度弃牌。',
  },
  lag_shark: {
    id: 'lag_shark',
    name: '深海鲨鱼 LAG',
    subtitle: '松凶压迫型',
    profile: 'lag',
    avatar: '🦈',
    badgeColor: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    styleNote: '高频偷盲、宽范围 3-Bet、翻后高频半诈唬与超池施压。',
  },
  calling_station: {
    id: 'calling_station',
    name: '跟注站鱼王',
    subtitle: '宽松跟注型',
    profile: 'exploit_station',
    avatar: '🐟',
    badgeColor: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
    styleNote: '极度讨厌弃牌，拿任意对子或听牌都爱跟到底，怕线性重注。',
  },
  maniac: {
    id: 'maniac',
    name: '疯狂推土机',
    subtitle: '高频激进型',
    profile: 'exploit_nit',
    avatar: '🔥',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    styleNote: '极高加注与持续下注率，经常用阻断牌与空气发起猛攻。',
  },
  icm_pro: {
    id: 'icm_pro',
    name: 'MTT 泡沫大师',
    subtitle: 'ICM 保守施压型',
    profile: 'icm_bubble',
    avatar: '🏆',
    badgeColor: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40',
    styleNote: '高风险溢价下严控边缘跟注全下，专注用筹码优势压榨中短码。',
  },
}

export interface PlayerSeat {
  id: number
  name: string
  isHero: boolean
  persona?: BotPersona
  position: Position
  stack: number // BB remaining
  committed: number // BB put in current street
  totalInvested: number // BB put in entire hand
  cards: Combo
  folded: boolean
  allIn: boolean
  actedThisStreet: boolean
  lastActionText: string
  range: WeightedRange
}

export interface HandLogEntry {
  step: number
  street: Street
  actorName: string
  position: Position
  isHero: boolean
  action: ActionKind
  amountBB: number
  potAfterBB: number
  rangePctAfter: number
  note: string
}

export interface DecisionFeedback {
  step: number
  street: Street
  chosenLabel: string
  gtoBestLabel: string
  gtoFreqOfChosen: number // 0..100
  evLossBB: number
  grade: '最佳 (GTO)' | '可行混合' | '偏离 (Inaccuracy)' | '严重失误 (Blunder)'
  explanation: string
}

export interface LiveGtoAdvice {
  street: Street
  heroHandEquity: EquityResult | null // Hero hand vs primary villain range
  rangeVsRangeEquity: EquityResult | null // Hero perceived range vs villain range
  preflopAdvice?: {
    spot: SpotType
    handLabel: string
    freq: ActionFrequencies
    matrix: Record<string, ActionFrequencies>
    recommendedSizing: string
    actionLabels: { allin: string; raise: string; call: string; fold: string }
  }
  postflopAdvice?: PostflopSolution
  primaryVillainId: number | null
  potOddsPct: number
  mdfPct: number
  spr: number
  stackContext: EffectiveStackContext
}

export interface SimSettings {
  mode: 'hu' | '6max'
  startingStackBB: number
  seatStacksBB?: number[] // Individual starting stack per seat (Hero at index 0)
  persistStacks?: boolean // Carry over stacks between hands (auto top-up busted seats)
  botLineup: BotPersonaId[] // 1 for HU, up to 5 for 6max
  revealBotCards: boolean
  coachProfile: StrategyProfile
}

export interface GameState {
  handId: string
  handNumber: number
  mode: 'hu' | '6max'
  tableFormat: TableFormat
  startingStackBB: number
  coachProfile: StrategyProfile
  deck: CardId[]
  board: CardId[]
  street: Street
  pot: number
  potSlices: PotSlice[]
  payouts: PotPayout[]
  currentBet: number
  minRaiseTo: number
  preflopRaises: number
  buttonIndex: number
  activeSeatIndex: number // -1 when hand ended
  players: PlayerSeat[]
  logs: HandLogEntry[]
  feedbacks: DecisionFeedback[]
  snapshots: HandStepSnapshot[]
  winnerSummary: string | null
  winners: number[]
  heroDeltaBB: number
  heroNetBB: number
  liveAdvice: LiveGtoAdvice | null
}

function shuffledDeck(): CardId[] {
  const d: CardId[] = Array.from({ length: 52 }, (_, i) => i)
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[d[i], d[j]] = [d[j], d[i]]
  }
  return d
}

function assignPositions(count: number, buttonIndex: number): Position[] {
  const huOrder: Position[] = ['BTN', 'BB']
  const sixOrder: Position[] = ['BTN', 'SB', 'BB', 'UTG', 'HJ', 'CO']
  const template = count === 2 ? huOrder : sixOrder
  const out: Position[] = new Array(count)
  for (let offset = 0; offset < count; offset++) {
    out[(buttonIndex + offset) % count] = template[offset]
  }
  return out
}

function findSeatByPosition(players: PlayerSeat[], pos: Position): number {
  return players.findIndex((p) => p.position === pos)
}

function inferPreflopSpot(preflopRaises: number, pos: Position, mode: 'hu' | '6max'): SpotType {
  if (preflopRaises === 0) {
    if (pos === 'SB' || (mode === 'hu' && pos === 'BTN')) return 'SB_VS_BB'
    return 'RFI'
  }
  if (preflopRaises === 1) return 'VS_RFI'
  if (preflopRaises === 2) return 'VS_3BET'
  return 'VS_4BET'
}

export function startNewHand(
  settings: SimSettings,
  prevHandNumber = 0,
  prevButtonIndex = -1,
  prevHeroNetBB = 0,
  carryStacks?: number[],
): GameState {
  const seatCount = settings.mode === 'hu' ? 2 : 6
  const buttonIndex = (prevButtonIndex + 1) % seatCount
  const positions = assignPositions(seatCount, buttonIndex)
  const deck = shuffledDeck()
  let ptr = 0

  const defaultSixBots: BotPersonaId[] = [
    'gto_pro',
    'lag_shark',
    'calling_station',
    'nit_rock',
    'maniac',
  ]

  const players: PlayerSeat[] = []
  for (let i = 0; i < seatCount; i++) {
    const isHero = i === 0
    const botId =
      settings.botLineup[i - 1] ?? defaultSixBots[(i - 1) % defaultSixBots.length]
    const persona = isHero ? undefined : BOT_PERSONAS[botId]
    const cards: Combo = [deck[ptr++], deck[ptr++]]
    const configuredStack = settings.seatStacksBB?.[i] ?? settings.startingStackBB
    const carried = carryStacks?.[i]
    // In persistent mode, carry over remaining chips; auto-rebuy if busted (< 2BB)
    const initialStack =
      settings.persistStacks && carried !== undefined && carried >= 2
        ? roundBB(carried)
        : Math.max(5, Math.min(500, configuredStack))

    players.push({
      id: i,
      name: isHero ? 'You (Hero)' : persona!.name,
      isHero,
      persona,
      position: positions[i],
      stack: initialStack,
      committed: 0,
      totalInvested: 0,
      cards,
      folded: false,
      allIn: false,
      actedThisStreet: false,
      lastActionText: '',
      range: createFullRange(),
    })
  }

  // Post blinds: HU -> BTN posts SB (0.5BB), BB posts 1BB; 6-max -> SB 0.5BB, BB 1BB
  const sbIdx = settings.mode === 'hu' ? findSeatByPosition(players, 'BTN') : findSeatByPosition(players, 'SB')
  const bbIdx = findSeatByPosition(players, 'BB')

  const postBlind = (idx: number, amount: number, label: string) => {
    const p = players[idx]
    const actual = Math.min(p.stack, amount)
    p.stack = roundBB(p.stack - actual)
    p.committed = roundBB(actual)
    p.totalInvested = roundBB(actual)
    if (p.stack <= 0.001) p.allIn = true
    p.lastActionText = label
    return actual
  }

  const sbPosted = postBlind(sbIdx, 0.5, 'SB 0.5BB')
  const bbPosted = postBlind(bbIdx, 1.0, 'BB 1BB')
  const pot = roundBB(sbPosted + bbPosted)

  // Preflop first to act: HU -> BTN (SB); 6-max -> UTG (left of BB)
  const firstToAct = settings.mode === 'hu' ? sbIdx : (bbIdx + 1) % seatCount

  const state: GameState = {
    handId: `hand_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    handNumber: prevHandNumber + 1,
    mode: settings.mode,
    tableFormat: settings.mode === 'hu' ? 'hu' : '6max',
    startingStackBB: settings.startingStackBB,
    coachProfile: settings.coachProfile,
    deck: deck.slice(ptr),
    board: [],
    street: 'preflop',
    pot,
    potSlices: buildSidePots(players),
    payouts: [],
    currentBet: 1.0,
    minRaiseTo: 2.0,
    preflopRaises: 0,
    buttonIndex,
    activeSeatIndex: firstToAct,
    players,
    logs: [],
    feedbacks: [],
    snapshots: [],
    winnerSummary: null,
    winners: [],
    heroDeltaBB: 0,
    heroNetBB: prevHeroNetBB,
    liveAdvice: null,
  }

  state.liveAdvice = computeLiveAdvice(state, settings.coachProfile)
  return state
}

function captureSeats(players: PlayerSeat[], coachProfile: StrategyProfile): SnapshotSeat[] {
  return players.map((p) => ({
    id: p.id,
    name: p.name,
    isHero: p.isHero,
    avatar: p.isHero ? '🧑' : (p.persona?.avatar ?? '🤖'),
    personaSubtitle: p.persona?.subtitle,
    profile: p.isHero ? coachProfile : (p.persona?.profile ?? 'gto'),
    position: p.position,
    stack: p.stack,
    committed: p.committed,
    totalInvested: p.totalInvested,
    cards: [p.cards[0], p.cards[1]],
    folded: p.folded,
    allIn: p.allIn,
    lastActionText: p.lastActionText,
    range: compressRange(p.range),
  }))
}

export function buildSavedHandRecord(state: GameState): SavedHandRecord {
  const hero = state.players[0]
  const totalEvLossBB = roundBB(state.feedbacks.reduce((s, f) => s + f.evLossBB, 0))
  const opponents = state.players
    .filter((p) => !p.isHero)
    .map((p) => p.name)
    .slice(0, 3)
    .join(', ')

  return {
    id: state.handId,
    savedAt: Date.now(),
    handNumber: state.handNumber,
    mode: state.mode,
    tableFormat: state.tableFormat,
    startingStackBB: state.startingStackBB,
    coachProfile: state.coachProfile,
    buttonIndex: state.buttonIndex,
    heroPosition: hero.position,
    heroCards: [hero.cards[0], hero.cards[1]],
    heroHandLabel: normalizeComboLabel(hero.cards[0], hero.cards[1]),
    finalBoard: [...state.board],
    finalPotBB: state.pot,
    heroDeltaBB: state.heroDeltaBB,
    totalEvLossBB,
    winnerSummary: state.winnerSummary ?? '对局进行中',
    winners: [...state.winners],
    opponentsSummary: state.mode === 'hu' ? opponents : `6-Max (${opponents}...)`,
    steps: state.snapshots,
  }
}

function roundBB(v: number): number {
  return Math.round(v * 100) / 100
}

export function getActiveContenders(state: GameState): PlayerSeat[] {
  return state.players.filter((p) => !p.folded)
}

export function getPrimaryVillain(state: GameState): PlayerSeat | null {
  const contenders = state.players.filter((p) => !p.folded && !p.isHero)
  if (contenders.length === 0) return null
  // Prefer the villain with largest investment (aggressor / main opponent)
  return contenders.reduce((best, cur) => (cur.totalInvested > best.totalInvested ? cur : best), contenders[0])
}

/**
 * Computes real-time GTO advice, Hero equity vs primary villain's live narrowed range,
 * and Range vs Range equity on every decision point.
 */
export function computeLiveAdvice(
  state: GameState,
  coachProfile: StrategyProfile = 'gto',
): LiveGtoAdvice | null {
  const hero = state.players[0]
  const villain = getPrimaryVillain(state)
  if (!hero || hero.folded || !villain) {
    return null
  }

  const toCall = Math.max(0, roundBB(state.currentBet - hero.committed))
  const stackContext = analyzeEffectiveStacks({
    actor: hero,
    players: state.players,
    street: state.street,
    preflopRaises: state.preflopRaises,
    currentBet: state.currentBet,
  })
  const effStack = Math.max(0.5, stackContext.effectiveStackBB)
  const spr = roundBB(effStack / Math.max(1, state.pot))
  const potOddsPct = toCall > 0 ? roundBB((toCall / (state.pot + toCall)) * 100) : 0
  const mdfPct = toCall > 0 ? roundBB((state.pot / (state.pot + toCall)) * 100) : 100

  const heroHandEquity = calculateEquity({
    heroHand: hero.cards,
    villainRange: villain.range,
    board: state.board,
    iterations: state.street === 'preflop' ? 3500 : 4500,
  })

  const rangeVsRangeEquity = calculateEquity({
    heroRange: hero.range,
    villainRange: villain.range,
    board: state.board,
    iterations: 2200,
  })

  if (state.street === 'preflop') {
    const spot = inferPreflopSpot(state.preflopRaises, hero.position, state.mode)
    const sol = generatePreflopSolution({
      tableFormat: state.tableFormat,
      position: hero.position,
      villainPosition: villain.position,
      spot,
      stackBB: effStack,
      profile: coachProfile,
      ante: false,
      reshoveThreat: stackContext.reshoveThreat,
    })
    const handLabel = normalizeComboLabel(hero.cards[0], hero.cards[1])
    const rawFreq = sol.matrix[handLabel]

    // Collapse impossible raise/shove frequencies into legal actions when opponents are all-in or short-capped
    const liveOppsWithChips = state.players.filter(
      (o) => !o.isHero && !o.folded && !o.allIn && o.stack > 0.001,
    )
    const facingAllInOnly = liveOppsWithChips.length === 0 && toCall > 0.001
    const maxOppTotal =
      liveOppsWithChips.length > 0
        ? Math.max(...liveOppsWithChips.map((o) => o.committed + o.stack))
        : state.currentBet
    const effCap = Math.min(hero.committed + hero.stack, maxOppTotal)
    const minNormalAggTarget =
      toCall > 0.001
        ? Math.max(state.minRaiseTo, state.currentBet * 2.5)
        : hero.committed + 2.5
    const raiseEqualsAllIn = !facingAllInOnly && minNormalAggTarget >= effCap - 0.5

    let displayFreq = rawFreq
    let displayLabels = sol.actionLabels
    let displaySizing = sol.summary.recommendedSizing
    const freeCheckOption = toCall <= 0.001 && hero.position === 'BB'

    if (facingAllInOnly) {
      displayFreq = {
        ...rawFreq,
        allin: 0,
        raise: 0,
        call: Math.round(Math.min(1, rawFreq.allin + rawFreq.raise + rawFreq.call) * 100) / 100,
      }
      displayLabels = { ...sol.actionLabels, call: 'Call 跟注全下' }
      displaySizing = '对手已全下，仅存在跟注 / 弃牌选择'
    } else if (raiseEqualsAllIn) {
      displayFreq = {
        ...rawFreq,
        allin: Math.round(Math.min(1, rawFreq.allin + rawFreq.raise) * 100) / 100,
        raise: 0,
      }
      displayLabels = { ...sol.actionLabels, allin: 'All-in / 覆盖全下' }
      displaySizing = `有效筹码上限 ${effCap.toFixed(1)}BB（加注即覆盖全下）`
    } else if (freeCheckOption) {
      // BB facing no raise can check for free (cannot fold), so fold frequency collapses into Check
      displayFreq = {
        ...rawFreq,
        call: Math.round(Math.min(1, rawFreq.call + rawFreq.fold) * 100) / 100,
        fold: 0,
      }
      displayLabels = { ...sol.actionLabels, call: 'Check 免费过牌' }
    }

    return {
      street: 'preflop',
      heroHandEquity,
      rangeVsRangeEquity,
      preflopAdvice: {
        spot,
        handLabel,
        freq: displayFreq,
        matrix: sol.matrix,
        recommendedSizing: displaySizing,
        actionLabels: displayLabels,
      },
      primaryVillainId: villain.id,
      potOddsPct,
      mdfPct,
      spr,
      stackContext,
    }
  }

  if (state.board.length >= 3 && state.street !== 'showdown') {
    const isIP = isHeroInPositionPostflop(state, hero.id, villain.id)
    const liveOppsWithChips = state.players.filter(
      (o) => !o.isHero && !o.folded && !o.allIn && o.stack > 0.001,
    )
    // When all opponents are all-in, Hero's remaining stack cannot raise—pass facingBet as stack cap so solver only evaluates Fold vs Call
    const solverEffStack =
      liveOppsWithChips.length === 0 && toCall > 0.001 ? Math.min(hero.stack, toCall) : effStack
    const postflopAdvice = solvePostflopSpot({
      heroHand: hero.cards,
      heroRange: hero.range,
      villainRange: villain.range,
      board: state.board,
      potBB: state.pot,
      effectiveStackBB: solverEffStack,
      facingBetBB: toCall,
      potIncludesFacingBet: true,
      isIP,
      profile: coachProfile,
    })
    return {
      street: state.street,
      heroHandEquity,
      rangeVsRangeEquity,
      postflopAdvice,
      primaryVillainId: villain.id,
      potOddsPct,
      mdfPct,
      spr,
      stackContext,
    }
  }

  return {
    street: state.street,
    heroHandEquity,
    rangeVsRangeEquity,
    primaryVillainId: villain.id,
    potOddsPct,
    mdfPct,
    spr,
    stackContext,
  }
}

function isHeroInPositionPostflop(state: GameState, heroId: number, villainId: number): boolean {
  const n = state.players.length
  // Postflop order starts at (buttonIndex + 1) % n and ends at buttonIndex
  const orderOf = (seatId: number) => (seatId - (state.buttonIndex + 1) + n) % n
  return orderOf(heroId) > orderOf(villainId)
}

export interface LegalActionOption {
  kind: ActionKind
  label: string
  targetTotalBB: number // Total committed on this street after action
  extraCostBB: number
  isEffectiveAllIn?: boolean // True when this bet/raise puts all remaining live opponents all-in (or commits Hero's stack)
}

export function getLegalActions(state: GameState): LegalActionOption[] {
  if (state.activeSeatIndex < 0 || state.street === 'showdown') return []
  const p = state.players[state.activeSeatIndex]
  if (!p || p.folded || p.allIn) return []

  const toCall = Math.max(0, roundBB(state.currentBet - p.committed))
  const heroMaxTotal = roundBB(p.committed + p.stack)

  // Live opponents who still have chips behind (can actually face a bet or raise)
  const liveOppsWithChips = state.players.filter(
    (o) => o.id !== p.id && !o.folded && !o.allIn && o.stack > 0.001,
  )
  // Maximum total commitment on this street any opponent can actually match
  const maxOpponentTotal =
    liveOppsWithChips.length > 0
      ? roundBB(Math.max(...liveOppsWithChips.map((o) => o.committed + o.stack)))
      : state.currentBet
  // Effective maximum bet/raise cap: putting in more than maxOpponentTotal is uncallable excess
  const effectiveMaxTotal = roundBB(Math.min(heroMaxTotal, maxOpponentTotal))
  const canRaiseAgainstSomeone =
    liveOppsWithChips.length > 0 && effectiveMaxTotal > state.currentBet + 0.2

  const opts: LegalActionOption[] = []

  if (toCall > 0.001) {
    opts.push({ kind: 'fold', label: '弃牌 Fold', targetTotalBB: p.committed, extraCostBB: 0 })
    const callCost = Math.min(p.stack, toCall)
    const isCallAllIn = callCost >= p.stack - 0.01
    // Calling all-in is still a CALL (not an aggressive shove/raise) for GTO grading & range narrowing!
    opts.push({
      kind: 'call',
      label: isCallAllIn ? `全下跟注 (${callCost.toFixed(1)}BB)` : `跟注 ${callCost.toFixed(1)}BB`,
      targetTotalBB: roundBB(p.committed + callCost),
      extraCostBB: roundBB(callCost),
      isEffectiveAllIn: isCallAllIn,
    })

    // Only offer raise / all-in when at least one opponent actually has chips behind to respond
    if (canRaiseAgainstSomeone) {
      const potAfterCall = state.pot + toCall
      const presets =
        state.street === 'preflop'
          ? [
              { tag: '2.5x', to: roundBB(Math.max(state.minRaiseTo, state.currentBet * 2.5)) },
              { tag: '3.2x', to: roundBB(Math.max(state.minRaiseTo, state.currentBet * 3.2)) },
            ]
          : [
              { tag: '加注 2.5x', to: roundBB(Math.max(state.minRaiseTo, state.currentBet * 2.5)) },
              { tag: '满池加注', to: roundBB(Math.max(state.minRaiseTo, state.currentBet + potAfterCall)) },
            ]

      const seen = new Set<number>()
      for (const pr of presets) {
        if (pr.to < effectiveMaxTotal - 0.5 && !seen.has(pr.to)) {
          seen.add(pr.to)
          opts.push({
            kind: 'raise',
            label: `${pr.tag} (${pr.to.toFixed(1)}BB)`,
            targetTotalBB: pr.to,
            extraCostBB: roundBB(pr.to - p.committed),
            isEffectiveAllIn: false,
          })
        }
      }
      const effAllInExtra = roundBB(effectiveMaxTotal - p.committed)
      const coversOpponents = effectiveMaxTotal < heroMaxTotal - 0.05
      opts.push({
        kind: 'allin',
        label: coversOpponents
          ? `覆盖全下 (${effectiveMaxTotal.toFixed(1)}BB)`
          : `All-in (${effectiveMaxTotal.toFixed(1)}BB)`,
        targetTotalBB: effectiveMaxTotal,
        extraCostBB: effAllInExtra,
        isEffectiveAllIn: true,
      })
    }
  } else {
    // Facing 0 bet: Check / Bet sizes / All-in
    opts.push({ kind: 'check', label: '过牌 Check', targetTotalBB: p.committed, extraCostBB: 0 })

    if (liveOppsWithChips.length > 0 && effectiveMaxTotal > p.committed + 0.1) {
      const betSizes =
        state.street === 'preflop'
          ? [
              { tag: 'Open 2.5BB', size: 2.5 },
              { tag: 'Open 3.0BB', size: 3.0 },
            ]
          : [
              { tag: '下注 33%', size: roundBB(Math.max(1, state.pot * 0.33)) },
              { tag: '下注 50%', size: roundBB(Math.max(1, state.pot * 0.5)) },
              { tag: '下注 75%', size: roundBB(Math.max(1, state.pot * 0.75)) },
              { tag: '超池 125%', size: roundBB(Math.max(1, state.pot * 1.25)) },
            ]

      const seen = new Set<number>()
      for (const bs of betSizes) {
        const target = roundBB(p.committed + bs.size)
        if (target < effectiveMaxTotal - 0.5 && !seen.has(target)) {
          seen.add(target)
          opts.push({
            kind: 'bet',
            label: `${bs.tag} (${bs.size.toFixed(1)}BB)`,
            targetTotalBB: target,
            extraCostBB: bs.size,
            isEffectiveAllIn: false,
          })
        }
      }

      const effAllInExtra = roundBB(effectiveMaxTotal - p.committed)
      const coversOpponents = effectiveMaxTotal < heroMaxTotal - 0.05
      opts.push({
        kind: 'allin',
        label: coversOpponents
          ? `覆盖全下 (${effAllInExtra.toFixed(1)}BB)`
          : `All-in (${effAllInExtra.toFixed(1)}BB)`,
        targetTotalBB: effectiveMaxTotal,
        extraCostBB: effAllInExtra,
        isEffectiveAllIn: true,
      })
    }
  }

  return opts
}

function evaluateHeroDecision(
  state: GameState,
  chosen: LegalActionOption,
): DecisionFeedback | null {
  const advice = state.liveAdvice
  if (!advice) return null

  const step = state.logs.length + 1
  const hero = state.players[0]
  const liveOppsWithChips = state.players.filter(
    (o) => !o.isHero && !o.folded && !o.allIn && o.stack > 0.001,
  )
  const toCall = Math.max(0, roundBB(state.currentBet - hero.committed))
  const facingAllInOnly = liveOppsWithChips.length === 0 && toCall > 0.001
  const freeCheckOption = toCall <= 0.001 && hero.position === 'BB'
  const maxOppTotal =
    liveOppsWithChips.length > 0
      ? Math.max(...liveOppsWithChips.map((o) => o.committed + o.stack))
      : state.currentBet
  const effCap = Math.min(hero.committed + hero.stack, maxOppTotal)
  // True when no non-all-in raise/bet preset fits under effCap (i.e., raise & all-in collapse into one action)
  const legalOpts = getLegalActions(state)
  const hasNormalRaise = legalOpts.some((o) => o.kind === 'raise' || o.kind === 'bet')
  const hasAllInAgg = legalOpts.some((o) => o.kind === 'allin')
  const raiseEqualsAllIn = !facingAllInOnly && !hasNormalRaise && hasAllInAgg

  if (state.street === 'preflop' && advice.preflopAdvice) {
    const f = advice.preflopAdvice.freq

    // When all opponents are already all-in, aggressive raise/shove options don't exist:
    // any non-fold GTO continue frequency (allin + raise + call) maps to calling the all-in!
    let effAllin = f.allin
    let effRaise = f.raise
    let effCall = f.call
    let effFold = f.fold

    if (facingAllInOnly) {
      effCall = Math.min(1, f.allin + f.raise + f.call)
      effAllin = 0
      effRaise = 0
    } else if (raiseEqualsAllIn) {
      // When non-all-in raise is impossible (effective stack too short), Raise & All-in are identical
      const combinedAgg = Math.min(1, f.allin + f.raise)
      effAllin = combinedAgg
      effRaise = combinedAgg
    } else if (freeCheckOption) {
      effCall = Math.min(1, f.call + f.fold)
      effFold = 0
    }

    const freqs = (
      facingAllInOnly
        ? [
            { kind: 'call' as const, label: 'Call 跟注全下', pct: effCall * 100 },
            { kind: 'fold' as const, label: advice.preflopAdvice.actionLabels.fold, pct: effFold * 100 },
          ]
        : raiseEqualsAllIn
          ? [
              { kind: 'allin' as const, label: 'All-in / 加注全下', pct: effAllin * 100 },
              { kind: 'call' as const, label: advice.preflopAdvice.actionLabels.call, pct: effCall * 100 },
              { kind: 'fold' as const, label: advice.preflopAdvice.actionLabels.fold, pct: effFold * 100 },
            ]
          : [
              { kind: 'allin' as const, label: advice.preflopAdvice.actionLabels.allin, pct: effAllin * 100 },
              { kind: 'raise' as const, label: advice.preflopAdvice.actionLabels.raise, pct: effRaise * 100 },
              { kind: 'call' as const, label: advice.preflopAdvice.actionLabels.call, pct: effCall * 100 },
              { kind: 'fold' as const, label: advice.preflopAdvice.actionLabels.fold, pct: effFold * 100 },
            ]
    ).sort((a, b) => b.pct - a.pct)

    const best = freqs[0]
    let chosenFreq = 0
    if (chosen.kind === 'allin') {
      chosenFreq = (raiseEqualsAllIn || chosen.isEffectiveAllIn ? effAllin : f.allin) * 100
    } else if (chosen.kind === 'raise' || chosen.kind === 'bet') {
      chosenFreq = (raiseEqualsAllIn ? effRaise : f.raise + f.allin * 0.25) * 100
    } else if (chosen.kind === 'call' || chosen.kind === 'check') {
      chosenFreq = effCall * 100
    } else {
      chosenFreq = effFold * 100
    }

    const diff = Math.max(0, best.pct - chosenFreq)
    const evLossBB = roundBB((diff / 100) * Math.max(0.4, Math.abs(f.ev) * 0.55 + 0.35))
    const grade: DecisionFeedback['grade'] =
      chosenFreq >= 50 || diff <= 15
        ? '最佳 (GTO)'
        : chosenFreq >= 20
          ? '可行混合'
          : chosenFreq >= 5
            ? '偏离 (Inaccuracy)'
            : '严重失误 (Blunder)'

    return {
      step,
      street: 'preflop',
      chosenLabel: chosen.label,
      gtoBestLabel: `${best.label} (${best.pct.toFixed(0)}%)`,
      gtoFreqOfChosen: Math.round(chosenFreq),
      evLossBB,
      grade,
      explanation: facingAllInOnly
        ? `对手已全下无后手，当前仅存在跟注/弃牌抉择：${advice.preflopAdvice.handLabel} 建议 ${best.label} (${best.pct.toFixed(0)}%)。`
        : raiseEqualsAllIn
          ? `当前有效筹码已不足以做非全下加注，加注与全下等价：建议 ${best.label} (${best.pct.toFixed(0)}%)。`
          : `翻前 ${advice.preflopAdvice.handLabel} 在 ${advice.preflopAdvice.spot} 场景下的 GTO 建议：${best.label} ${best.pct.toFixed(0)}%。`,
    }
  }

  if (advice.postflopAdvice) {
    const acts = advice.postflopAdvice.actions
    const best = advice.postflopAdvice.bestAction

    // Map chosen option to closest solver action
    let matched = acts[acts.length - 1]
    if (chosen.kind === 'fold') {
      matched = acts.find((a) => a.id === 'fold') ?? matched
    } else if (chosen.kind === 'check') {
      matched = acts.find((a) => a.id === 'check') ?? matched
    } else if (chosen.kind === 'call') {
      matched = acts.find((a) => a.id === 'call') ?? matched
    } else {
      // Closest bet/raise size using effective cap (so covering all-in matches the solver's effective jam size)
      const effExtra = Math.min(chosen.extraCostBB, Math.max(0, effCap - hero.committed))
      const aggressive = acts.filter(
        (a) => a.id.startsWith('bet') || a.id.startsWith('raise'),
      )
      if (aggressive.length > 0) {
        matched = aggressive.reduce((prev, cur) =>
          Math.abs(cur.sizeBB - effExtra) < Math.abs(prev.sizeBB - effExtra) ? cur : prev,
        )
      }
    }

    const maxEv = Math.max(...acts.map((a) => a.evBB))
    const evLossBB = roundBB(Math.max(0, maxEv - matched.evBB))
    const grade: DecisionFeedback['grade'] =
      matched.frequency >= 35 || (evLossBB <= 0.12 && matched.frequency >= 5)
        ? '最佳 (GTO)'
        : matched.frequency >= 12 || (evLossBB <= 0.45 && matched.frequency >= 2)
          ? '可行混合'
          : evLossBB <= 1.0
            ? '偏离 (Inaccuracy)'
            : '严重失误 (Blunder)'

    return {
      step,
      street: state.street,
      chosenLabel: chosen.label,
      gtoBestLabel: `${best.label} (${best.frequency.toFixed(0)}%)`,
      gtoFreqOfChosen: Math.round(matched.frequency),
      evLossBB,
      grade,
      explanation: `${matched.reasoning}（估算 EV 差值 -${evLossBB.toFixed(2)}BB）`,
    }
  }

  return null
}

/**
 * Applies a player action, dynamically narrows that player's 13x13 range,
 * advances street/showdown if betting round closes, and recomputes live GTO & equity.
 */
export function applyAction(
  prevState: GameState,
  option: LegalActionOption,
  coachProfile: StrategyProfile = 'gto',
): GameState {
  if (prevState.activeSeatIndex < 0 || prevState.street === 'showdown') return prevState

  const players = prevState.players.map((p) => ({
    ...p,
    range: cloneRange(p.range),
  }))
  const actor = players[prevState.activeSeatIndex]
  const logs = [...prevState.logs]
  const feedbacks = [...prevState.feedbacks]
  const snapshots = [...prevState.snapshots]

  // Capture pre-action seat state & equity metrics for exact single-step replay
  const seatsBefore = captureSeats(prevState.players, coachProfile)
  const facingBetBefore = Math.max(0, roundBB(prevState.currentBet - actor.committed))
  const preflopSpotBefore = inferPreflopSpot(prevState.preflopRaises, actor.position, prevState.mode)

  // Record GTO coaching feedback before mutating if actor is Hero
  let stepFeedback: DecisionFeedback | null = null
  if (actor.isHero) {
    stepFeedback = evaluateHeroDecision(prevState, option)
    if (stepFeedback) feedbacks.push(stepFeedback)
  }

  const villainRef = getPrimaryVillain(prevState)
  const actorProfile: StrategyProfile = actor.isHero
    ? coachProfile
    : (actor.persona?.profile ?? 'gto')

  // Apply chip movement
  let pot = prevState.pot
  let currentBet = prevState.currentBet
  let minRaiseTo = prevState.minRaiseTo
  let preflopRaises = prevState.preflopRaises
  const betBefore = currentBet

  if (option.kind === 'fold') {
    actor.folded = true
    actor.actedThisStreet = true
    actor.lastActionText = 'Fold'
  } else if (option.kind === 'check') {
    actor.actedThisStreet = true
    actor.lastActionText = 'Check'
  } else {
    const pay = Math.min(actor.stack, Math.max(0, roundBB(option.targetTotalBB - actor.committed)))
    actor.stack = roundBB(actor.stack - pay)
    actor.committed = roundBB(actor.committed + pay)
    actor.totalInvested = roundBB(actor.totalInvested + pay)
    pot = roundBB(pot + pay)
    actor.actedThisStreet = true

    if (actor.stack <= 0.001) {
      actor.allIn = true
    }

    if (actor.committed > currentBet + 0.001) {
      const raiseDelta = actor.committed - currentBet
      minRaiseTo = roundBB(actor.committed + Math.max(1, raiseDelta))
      currentBet = actor.committed
      if (prevState.street === 'preflop') preflopRaises++
      // Other non-folded, non-allin players need to act again
      for (const other of players) {
        if (other.id !== actor.id && !other.folded && !other.allIn) {
          other.actedThisStreet = false
        }
      }
      actor.lastActionText = actor.allIn
        ? `All-in ${actor.committed.toFixed(1)}BB`
        : option.kind === 'bet'
          ? `Bet ${pay.toFixed(1)}BB`
          : `Raise ${actor.committed.toFixed(1)}BB`
    } else {
      actor.lastActionText = actor.allIn
        ? `All-in Call ${pay.toFixed(1)}BB`
        : `Call ${pay.toFixed(1)}BB`
    }
  }

  // Compute actor's pre-action multi-opponent effective stack context
  const actorStackCtx = analyzeEffectiveStacks({
    actor: prevState.players[prevState.activeSeatIndex],
    players: prevState.players,
    street: prevState.street,
    preflopRaises: prevState.preflopRaises,
    currentBet: prevState.currentBet,
  })

  // Dynamically narrow actor's perceived 13x13 range!
  if (prevState.street === 'preflop') {
    const spot = inferPreflopSpot(prevState.preflopRaises, actor.position, prevState.mode)
    actor.range = narrowPreflopRange({
      prior: actor.range,
      action: option.kind,
      position: actor.position,
      villainPosition: villainRef?.position ?? 'BB',
      spot,
      tableFormat: prevState.tableFormat,
      stackBB: actorStackCtx.effectiveStackBB,
      profile: actorProfile,
      reshoveThreat: actorStackCtx.reshoveThreat,
    })
  } else {
    const betToPot =
      option.kind === 'call'
        ? Math.max(0, betBefore - (actor.committed - option.extraCostBB)) / Math.max(1, prevState.pot)
        : option.extraCostBB / Math.max(1, prevState.pot)
    actor.range = narrowPostflopRange({
      prior: actor.range,
      board: prevState.board,
      action: option.kind,
      betToPot,
      profile: actorProfile,
    })
  }

  const potSlices = buildSidePots(players)
  const rStats = rangeStats(actor.range)
  logs.push({
    step: logs.length + 1,
    street: prevState.street,
    actorName: actor.name,
    position: actor.position,
    isHero: actor.isHero,
    action: option.kind,
    amountBB: option.extraCostBB,
    potAfterBB: pot,
    rangePctAfter: roundBB(rStats.percent),
    note:
      option.kind === 'fold'
        ? '弃牌退出底池'
        : `有效深度 ${actorStackCtx.effectiveStackBB.toFixed(0)}BB · 范围收缩至 ${rStats.percent.toFixed(1)}% (${Math.round(rStats.combos)} combos)`,
  })

  // Record rich step snapshot for single-step history replay
  const seatsAfter = captureSeats(players, coachProfile)
  const adv = prevState.liveAdvice
  const liveOppsBeforeActor = prevState.players.filter(
    (o) => o.id !== actor.id && !o.folded && !o.allIn && o.stack > 0.001,
  )
  const actorFacingAllInOnly = liveOppsBeforeActor.length === 0 && facingBetBefore > 0.001
  const legalBefore = getLegalActions(prevState)
  const actorRaiseEqualsAllIn =
    !actorFacingAllInOnly &&
    !legalBefore.some((o) => o.kind === 'raise' || o.kind === 'bet') &&
    legalBefore.some((o) => o.kind === 'allin')

  // Capture exact solver action frequencies for Hero's actual hand so replay 13x13 grid matches grading 100%
  let actualHandDecision: HandStepSnapshot['actualHandDecision'] = null
  if (actor.isHero && adv) {
    const hLabel = normalizeComboLabel(actor.cards[0], actor.cards[1])
    if (prevState.street === 'preflop' && adv.preflopAdvice) {
      const f = adv.preflopAdvice.freq
      actualHandDecision = {
        handLabel: hLabel,
        allin: f.allin,
        raise: f.raise,
        call: f.call,
        fold: f.fold,
        ev: f.ev,
      }
    } else if (adv.postflopAdvice) {
      const acts = adv.postflopAdvice.actions
      let allin = 0
      let raise = 0
      let call = 0
      let fold = 0
      for (const a of acts) {
        const w = a.frequency / 100
        if (a.id === 'fold') fold += w
        else if (a.id === 'call' || a.id === 'check') call += w
        else if (a.id.includes('allin') || a.id.includes('125') || a.id.includes('75')) allin += w
        else raise += w
      }
      const norm = allin + raise + call + fold
      if (norm > 0) {
        allin = Math.round((allin / norm) * 100) / 100
        raise = Math.round((raise / norm) * 100) / 100
        call = Math.round((call / norm) * 100) / 100
        fold = Math.max(0, Math.round((1 - allin - raise - call) * 100) / 100)
      }
      actualHandDecision = {
        handLabel: hLabel,
        allin,
        raise,
        call,
        fold,
        ev: adv.postflopAdvice.bestAction.evBB,
      }
    }
  }

  snapshots.push({
    stepIndex: snapshots.length,
    street: prevState.street,
    board: [...prevState.board],
    potBeforeBB: prevState.pot,
    potAfterBB: pot,
    currentBetBeforeBB: prevState.currentBet,
    facingBetBB: facingBetBefore,
    preflopSpot: preflopSpotBefore,
    actorSeatId: actor.id,
    actorName: actor.name,
    actorPosition: actor.position,
    actorIsHero: actor.isHero,
    actorProfile,
    primaryVillainSeatId: adv?.primaryVillainId ?? villainRef?.id ?? null,
    actionKind: option.kind,
    actionLabel: option.label,
    amountBB: option.extraCostBB,
    heroHandEquityPct: adv?.heroHandEquity ? roundBB(adv.heroHandEquity.heroEquity) : null,
    rangeVsRangeEquityPct: adv?.rangeVsRangeEquity ? roundBB(adv.rangeVsRangeEquity.heroEquity) : null,
    heroNutSharePct: adv?.rangeVsRangeEquity ? roundBB(adv.rangeVsRangeEquity.heroNutShare) : null,
    villainNutSharePct: adv?.rangeVsRangeEquity
      ? roundBB(adv.rangeVsRangeEquity.villainNutShare)
      : null,
    potOddsPct: adv?.potOddsPct ?? 0,
    mdfPct: adv?.mdfPct ?? 100,
    spr: adv?.spr ?? roundBB(actorStackCtx.effectiveStackBB / Math.max(1, prevState.pot)),
    effectiveStackBB: actorStackCtx.effectiveStackBB,
    effectiveStackDesc: actorStackCtx.description,
    reshoveThreat: actorStackCtx.reshoveThreat,
    facingAllInOnly: actorFacingAllInOnly,
    raiseEqualsAllIn: actorRaiseEqualsAllIn,
    actualHandDecision,
    potSlices,
    seatsBefore,
    seatsAfter,
    feedback: stepFeedback
      ? {
          chosenLabel: stepFeedback.chosenLabel,
          gtoBestLabel: stepFeedback.gtoBestLabel,
          gtoFreqOfChosen: stepFeedback.gtoFreqOfChosen,
          evLossBB: stepFeedback.evLossBB,
          grade: stepFeedback.grade,
          explanation: stepFeedback.explanation,
        }
      : null,
  })

  const nextState: GameState = {
    ...prevState,
    coachProfile,
    players,
    pot,
    potSlices,
    payouts: [],
    currentBet,
    minRaiseTo,
    preflopRaises,
    logs,
    feedbacks,
    snapshots,
  }

  // Check if only 1 player remains (everyone else folded)
  const alive = players.filter((p) => !p.folded)
  if (alive.length === 1) {
    const winner = alive[0]
    winner.stack = roundBB(winner.stack + pot)
    const hero = players[0]
    const heroDelta = winner.isHero ? roundBB(pot - hero.totalInvested) : roundBB(-hero.totalInvested)
    nextState.street = 'showdown'
    nextState.activeSeatIndex = -1
    nextState.winners = [winner.id]
    nextState.winnerSummary = `${winner.name} (${winner.position}) 逼退所有对手，赢得 ${pot.toFixed(1)}BB 底池！`
    nextState.heroDeltaBB = heroDelta
    nextState.heroNetBB = roundBB(prevState.heroNetBB + heroDelta)
    nextState.liveAdvice = null
    return nextState
  }

  // Find next player to act on this street
  const nextActorIdx = findNextActor(nextState, prevState.activeSeatIndex)
  if (nextActorIdx !== -1) {
    nextState.activeSeatIndex = nextActorIdx
    nextState.liveAdvice = computeLiveAdvice(nextState, coachProfile)
    return nextState
  }

  // Street completed -> advance to next street or run out all-in showdown
  return advanceStreetOrShowdown(nextState, coachProfile)
}

function findNextActor(state: GameState, fromIdx: number): number {
  const n = state.players.length
  for (let offset = 1; offset <= n; offset++) {
    const idx = (fromIdx + offset) % n
    const p = state.players[idx]
    if (!p.folded && !p.allIn && (!p.actedThisStreet || p.committed < state.currentBet - 0.001)) {
      return idx
    }
  }
  return -1
}

function advanceStreetOrShowdown(state: GameState, coachProfile: StrategyProfile): GameState {
  const deck = [...state.deck]
  const board = [...state.board]
  const players = state.players

  // Reset street bets
  for (const p of players) {
    p.committed = 0
    p.actedThisStreet = false
    if (!p.folded && !p.allIn) p.lastActionText = ''
  }

  const canBetCount = players.filter((p) => !p.folded && !p.allIn).length

  // If fewer than 2 players can still bet, deal remaining board cards and go straight to showdown
  if (canBetCount <= 1 || state.street === 'river') {
    while (board.length < 5 && deck.length > 0) {
      board.push(deck.shift()!)
    }
    return resolveShowdown({ ...state, deck, board })
  }

  let nextStreet: Street = 'flop'
  if (state.street === 'preflop') {
    board.push(deck.shift()!, deck.shift()!, deck.shift()!)
    nextStreet = 'flop'
  } else if (state.street === 'flop') {
    board.push(deck.shift()!)
    nextStreet = 'turn'
  } else if (state.street === 'turn') {
    board.push(deck.shift()!)
    nextStreet = 'river'
  }

  // Postflop first actor is first non-folded non-allin left of button
  const n = players.length
  let firstActor = -1
  for (let offset = 1; offset <= n; offset++) {
    const idx = (state.buttonIndex + offset) % n
    if (!players[idx].folded && !players[idx].allIn) {
      firstActor = idx
      break
    }
  }

  const advanced: GameState = {
    ...state,
    deck,
    board,
    street: nextStreet,
    currentBet: 0,
    minRaiseTo: 1,
    activeSeatIndex: firstActor,
  }

  advanced.liveAdvice = computeLiveAdvice(advanced, coachProfile)
  return advanced
}

function resolveShowdown(state: GameState): GameState {
  const contenders = state.players.filter((p) => !p.folded)
  const handScores = new Map<number, number>()
  for (const p of contenders) {
    handScores.set(p.id, evaluateCards([p.cards[0], p.cards[1], ...state.board]))
  }

  // Exact Main Pot + Side Pots resolution for arbitrary unequal stacks
  const potSlices = buildSidePots(state.players)
  const { payouts, awardsByPlayer } = resolvePotPayouts(potSlices, handScores)

  for (const p of state.players) {
    const award = awardsByPlayer.get(p.id) ?? 0
    if (award > 0) {
      p.stack = roundBB(p.stack + award)
    }
  }

  const hero = state.players[0]
  const heroAward = awardsByPlayer.get(hero.id) ?? 0
  const heroDelta = roundBB(heroAward - hero.totalInvested)

  const contestedPayouts = payouts.filter((po) => !po.isUncalledRefund)
  const allWinnerIds = Array.from(new Set(contestedPayouts.flatMap((po) => po.winnerIds)))

  const summaryParts = contestedPayouts.map((po) => {
    const winPlayers = po.winnerIds
      .map((id) => state.players.find((p) => p.id === id)!)
      .filter(Boolean)
    const topScore = handScores.get(po.winnerIds[0]) ?? 0
    const catName = HAND_CATEGORY_NAMES[scoreCategory(topScore)]
    const names = winPlayers.map((w) => `${w.name}(${w.position})`).join(' & ')
    return contestedPayouts.length > 1
      ? `${po.potName} ${po.amount.toFixed(1)}BB → ${names}「${catName}」`
      : winPlayers.length > 1
        ? `平分底池！${names} 以「${catName}」各分得 ${po.sharePerWinner.toFixed(1)}BB`
        : `摊牌结算：${names} 以「${catName}」赢得 ${po.amount.toFixed(1)}BB 底池`
  })
  const summary = summaryParts.join(' ｜ ') || '本手牌已结束'

  const finalSeats = captureSeats(state.players, state.coachProfile)
  const showdownSnap: HandStepSnapshot = {
    stepIndex: state.snapshots.length,
    street: 'showdown',
    board: [...state.board],
    potBeforeBB: state.pot,
    potAfterBB: state.pot,
    currentBetBeforeBB: 0,
    facingBetBB: 0,
    preflopSpot: 'RFI',
    actorSeatId: -1,
    actorName: '摊牌结算',
    actorPosition: hero.position,
    actorIsHero: false,
    actorProfile: state.coachProfile,
    primaryVillainSeatId: null,
    actionLabel: summary,
    amountBB: state.pot,
    heroHandEquityPct: heroAward > 0 ? roundBB(Math.min(100, (heroAward / Math.max(1, state.pot)) * 100)) : 0,
    rangeVsRangeEquityPct: null,
    heroNutSharePct: null,
    villainNutSharePct: null,
    potOddsPct: 0,
    mdfPct: 100,
    spr: 0,
    potSlices,
    seatsBefore: finalSeats,
    seatsAfter: finalSeats,
    feedback: null,
  }

  return {
    ...state,
    street: 'showdown',
    potSlices,
    payouts,
    activeSeatIndex: -1,
    winners: allWinnerIds,
    winnerSummary: summary,
    heroDeltaBB: heroDelta,
    heroNetBB: roundBB(state.heroNetBB + heroDelta),
    snapshots: [...state.snapshots, showdownSnap],
    liveAdvice: null,
  }
}

/**
 * Selects a realistic action for the active bot using its StrategyProfile + GTO/CFR solver.
 */
export function chooseBotAction(state: GameState): LegalActionOption {
  const options = getLegalActions(state)
  if (options.length <= 1) return options[0]

  const bot = state.players[state.activeSeatIndex]
  const profile: StrategyProfile = bot.persona?.profile ?? 'gto'
  const personaId = bot.persona?.id ?? 'gto_pro'
  const handLabel = normalizeComboLabel(bot.cards[0], bot.cards[1])
  const toCall = Math.max(0, roundBB(state.currentBet - bot.committed))

  // Reference main opponent (Hero if alive, else another contender)
  const opp =
    state.players.find((p) => !p.folded && p.id !== bot.id && p.isHero) ??
    state.players.find((p) => !p.folded && p.id !== bot.id)

  const r = Math.random()

  const botStackCtx = analyzeEffectiveStacks({
    actor: bot,
    players: state.players,
    street: state.street,
    preflopRaises: state.preflopRaises,
    currentBet: state.currentBet,
  })

  if (state.street === 'preflop') {
    const spot = inferPreflopSpot(state.preflopRaises, bot.position, state.mode)
    const sol = generatePreflopSolution({
      tableFormat: state.tableFormat,
      position: bot.position,
      villainPosition: opp?.position ?? 'BB',
      spot,
      stackBB: botStackCtx.effectiveStackBB,
      profile,
      ante: false,
      reshoveThreat: botStackCtx.reshoveThreat,
    })
    const f = sol.matrix[handLabel]
    let pAllin = f.allin
    let pRaise = f.raise
    let pCall = f.call

    // Personality flair
    if (personaId === 'calling_station' && toCall > 0) {
      pCall = Math.min(0.95, pCall + f.fold * 0.45)
    } else if (personaId === 'maniac') {
      pRaise = Math.min(0.92, pRaise + f.call * 0.45 + f.fold * 0.25)
    } else if (personaId === 'tag_reg') {
      // TAG: slightly more raises instead of passive calls when holding playable hands
      const shift = pCall * 0.25
      pCall -= shift
      pRaise = Math.min(0.95, pRaise + shift)
    }

    const total = pAllin + pRaise + pCall + f.fold
    const roll = r * Math.max(1, total)

    const pickByKind = (kinds: ActionKind[]): LegalActionOption | undefined =>
      options.find((o) => kinds.includes(o.kind))

    if (roll < pAllin) {
      return pickByKind(['allin', 'raise', 'bet', 'call']) ?? options[0]
    }
    if (roll < pAllin + pRaise) {
      const raises = options.filter((o) => o.kind === 'raise' || o.kind === 'bet')
      if (raises.length > 0) return raises[Math.floor(Math.random() * raises.length)]
      return pickByKind(['allin', 'call', 'check']) ?? options[0]
    }
    if (roll < pAllin + pRaise + pCall) {
      return pickByKind(['call', 'check']) ?? options[0]
    }
    return pickByKind(['check', 'fold']) ?? options[0]
  }

  // Postflop: run CFR solver from bot's perspective against opponent's perceived range using live effective stack
  const effStack = Math.max(1, botStackCtx.effectiveStackBB)
  const isIP = opp ? isHeroInPositionPostflop(state, bot.id, opp.id) : true
  const sol = solvePostflopSpot({
    heroHand: bot.cards,
    heroRange: bot.range,
    villainRange: opp?.range ?? createFullRange(),
    board: state.board,
    potBB: state.pot,
    effectiveStackBB: effStack,
    facingBetBB: toCall,
    potIncludesFacingBet: true,
    isIP,
    profile,
  })

  // Sample from solver mixed frequencies (with persona tweaks)
  const weighted = sol.actions.map((a) => {
    let w = a.frequency
    if (personaId === 'calling_station' && a.id === 'call') w += 35
    if (personaId === 'calling_station' && a.id === 'fold') w *= 0.35
    if (personaId === 'maniac' && (a.id.startsWith('bet') || a.id.startsWith('raise'))) w += 25
    if (personaId === 'nit_rock' && a.id === 'fold' && toCall > 0) w += 18
    if (personaId === 'tag_reg' && (a.id.startsWith('bet') || a.id.startsWith('raise'))) w += 10
    if (personaId === 'icm_pro' && a.id === 'fold' && toCall > 0) w += 14
    return { act: a, w: Math.max(0, w) }
  })

  const sumW = weighted.reduce((acc, x) => acc + x.w, 0)
  let pick = weighted[0].act
  if (sumW > 0) {
    let acc = 0
    const target = r * sumW
    for (const item of weighted) {
      acc += item.w
      if (target <= acc) {
        pick = item.act
        break
      }
    }
  }

  // Map solver line to concrete legal table option
  if (pick.id === 'fold') return options.find((o) => o.kind === 'fold') ?? options[0]
  if (pick.id === 'check') return options.find((o) => o.kind === 'check') ?? options[0]
  if (pick.id === 'call') return options.find((o) => o.kind === 'call' || o.kind === 'allin') ?? options[0]

  const aggressive = options.filter(
    (o) => o.kind === 'bet' || o.kind === 'raise' || o.kind === 'allin',
  )
  if (aggressive.length > 0) {
    return aggressive.reduce((best, cur) =>
      Math.abs(cur.extraCostBB - pick.sizeBB) < Math.abs(best.extraCostBB - pick.sizeBB)
        ? cur
        : best,
    )
  }
  return options[0]
}
