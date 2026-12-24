export interface PotContribution {
  id: number
  name: string
  totalInvested: number
  folded: boolean
}

export interface PotSlice {
  name: string // "主池 Main Pot" | "边池 Side Pot 1" | ...
  amount: number
  eligibleIds: number[]
  capPerPlayer: number
  isUncalledRefund: boolean
}

export interface PotPayout {
  potName: string
  amount: number
  winnerIds: number[]
  sharePerWinner: number
  isUncalledRefund: boolean
}

export interface EffectiveStackContext {
  effectiveStackBB: number // Effective stack in BB governing the current decision
  minBehindStackBB: number | null // Shortest remaining stack behind actor (preflop RFI threat)
  maxBehindStackBB: number | null // Deepest covered stack behind actor
  reshoveThreat: number // 0..1 intensity of short-stack 3-bet jam threat behind actor
  hasSidePotActive: boolean
  activeOpponentCount: number
  description: string
}

function roundBB(v: number): number {
  return Math.round(v * 100) / 100
}

/**
 * Splits total table investments into standard Texas Hold'em Main Pot + Side Pots.
 * Any slice where only 1 non-folded player contributed is flagged as an uncalled excess refund.
 */
export function buildSidePots(players: readonly PotContribution[]): PotSlice[] {
  // Unique positive investment levels sorted ascending
  const levels = Array.from(
    new Set(players.map((p) => roundBB(p.totalInvested)).filter((x) => x > 0.001)),
  ).sort((a, b) => a - b)

  if (levels.length === 0) return []

  const rawSlices: PotSlice[] = []
  let prev = 0
  let potIdx = 0

  for (const level of levels) {
    const band = roundBB(level - prev)
    if (band <= 0.001) {
      prev = level
      continue
    }

    const contributors = players.filter((p) => roundBB(p.totalInvested) >= level - 0.001)
    const eligible = contributors.filter((p) => !p.folded).map((p) => p.id)
    const sliceAmount = roundBB(band * contributors.length)

    if (sliceAmount <= 0.001) {
      prev = level
      continue
    }

    const isUncalled = contributors.length === 1 && eligible.length === 1

    // Merge consecutive slices with identical eligible sets (e.g. when a folded player had an intermediate bet)
    const last = rawSlices[rawSlices.length - 1]
    if (
      last &&
      !isUncalled &&
      !last.isUncalledRefund &&
      last.eligibleIds.length === eligible.length &&
      last.eligibleIds.every((id, i) => id === eligible[i])
    ) {
      last.amount = roundBB(last.amount + sliceAmount)
      last.capPerPlayer = level
    } else {
      rawSlices.push({
        name: isUncalled
          ? '未跟注超额退还'
          : potIdx === 0
            ? '主池 Main Pot'
            : `边池 Side Pot ${potIdx}`,
        amount: sliceAmount,
        eligibleIds: eligible,
        capPerPlayer: level,
        isUncalledRefund: isUncalled,
      })
      if (!isUncalled) potIdx++
    }

    prev = level
  }

  return rawSlices
}

/**
 * Resolves showdown payouts independently for every pot slice (Main Pot + Side Pots).
 * Guarantees strict chip conservation across arbitrary unequal stacks.
 */
export function resolvePotPayouts(
  slices: readonly PotSlice[],
  handScores: ReadonlyMap<number, number>,
): { payouts: PotPayout[]; awardsByPlayer: Map<number, number> } {
  const awardsByPlayer = new Map<number, number>()
  const payouts: PotPayout[] = []

  for (const slice of slices) {
    if (slice.amount <= 0.001 || slice.eligibleIds.length === 0) continue

    if (slice.eligibleIds.length === 1) {
      const winnerId = slice.eligibleIds[0]
      awardsByPlayer.set(winnerId, roundBB((awardsByPlayer.get(winnerId) ?? 0) + slice.amount))
      payouts.push({
        potName: slice.name,
        amount: slice.amount,
        winnerIds: [winnerId],
        sharePerWinner: slice.amount,
        isUncalledRefund: slice.isUncalledRefund,
      })
      continue
    }

    let bestScore = -1
    let winners: number[] = []
    for (const pid of slice.eligibleIds) {
      const sc = handScores.get(pid) ?? -1
      if (sc > bestScore) {
        bestScore = sc
        winners = [pid]
      } else if (sc === bestScore) {
        winners.push(pid)
      }
    }

    // Exact distribution down to 0.01BB without losing rounding pennies
    const baseShare = Math.floor((slice.amount / winners.length) * 100) / 100
    let remainder = roundBB(slice.amount - baseShare * winners.length)

    for (let i = 0; i < winners.length; i++) {
      const wid = winners[i]
      const extra = i === 0 ? remainder : 0
      const award = roundBB(baseShare + extra)
      awardsByPlayer.set(wid, roundBB((awardsByPlayer.get(wid) ?? 0) + award))
    }

    payouts.push({
      potName: slice.name,
      amount: slice.amount,
      winnerIds: winners,
      sharePerWinner: roundBB(slice.amount / winners.length),
      isUncalledRefund: false,
    })
  }

  return { payouts, awardsByPlayer }
}

export interface StackSeatLike {
  id: number
  position: string
  stack: number
  committed: number
  totalInvested: number
  folded: boolean
  allIn: boolean
  actedThisStreet: boolean
}

/**
 * Computes multi-opponent effective stack context for unequal-stack tables.
 * - Preflop RFI: aggregates all unacted opponents behind actor (captures short-stack re-shove threat + deep implied odds)
 * - Preflop facing raise / Postflop: focuses on live non-all-in opponents (ignoring already all-in shorties for side-pot betting)
 */
export function analyzeEffectiveStacks(params: {
  actor: StackSeatLike
  players: readonly StackSeatLike[]
  street: 'preflop' | 'flop' | 'turn' | 'river' | 'showdown'
  preflopRaises: number
  currentBet: number
}): EffectiveStackContext {
  const { actor, players, street, preflopRaises, currentBet } = params
  const actorTotal = roundBB(actor.stack + actor.totalInvested)
  const opponents = players.filter((p) => p.id !== actor.id && !p.folded)
  const allInOpps = opponents.filter((p) => p.allIn)
  const liveOpps = opponents.filter((p) => !p.allIn)
  const hasSidePotActive = allInOpps.length > 0 && liveOpps.length >= 1

  if (opponents.length === 0) {
    return {
      effectiveStackBB: Math.max(1, actor.stack),
      minBehindStackBB: null,
      maxBehindStackBB: null,
      reshoveThreat: 0,
      hasSidePotActive: false,
      activeOpponentCount: 0,
      description: `单人筹码 ${actor.stack.toFixed(1)}BB`,
    }
  }

  // Preflop RFI (no raise yet): every unacted player behind Hero matters
  if (street === 'preflop' && preflopRaises === 0 && currentBet <= 1.01) {
    const behindOpps = opponents.filter((p) => !p.actedThisStreet)
    const pool = behindOpps.length > 0 ? behindOpps : opponents
    const coveredTotals = pool.map((p) => Math.min(actorTotal, roundBB(p.stack + p.totalInvested)))
    const minBehind = Math.min(...coveredTotals)
    const maxBehind = Math.max(...coveredTotals)

    // Short stack (<= 30BB) behind creates 3-bet jam threat; weigh short & deep stacks realistically
    const shortStacks = coveredTotals.filter((s) => s <= 30)
    const reshoveThreat =
      shortStacks.length === 0
        ? 0
        : Math.min(
            1,
            shortStacks.reduce((acc, s) => acc + Math.max(0.15, (32 - s) / 26), 0) * 0.72,
          )

    // Weighted effective stack blends deepest opponent (implied odds) and shortest threat (re-shove cap)
    const avgCovered = coveredTotals.reduce((a, b) => a + b, 0) / coveredTotals.length
    const effective = roundBB(
      shortStacks.length > 0
        ? minBehind * 0.45 + avgCovered * 0.35 + maxBehind * 0.2
        : avgCovered * 0.55 + maxBehind * 0.45,
    )

    const desc =
      pool.length === 1
        ? `单挑有效筹码 ${effective.toFixed(1)}BB`
        : reshoveThreat > 0.2
          ? `多筹码聚合 ${effective.toFixed(1)}BB（后位最短 ${minBehind.toFixed(0)}BB 防再推 · 最深 ${maxBehind.toFixed(0)}BB）`
          : `多筹码聚合 ${effective.toFixed(1)}BB（后位 ${minBehind.toFixed(0)}~${maxBehind.toFixed(0)}BB）`

    return {
      effectiveStackBB: Math.max(1, effective),
      minBehindStackBB: minBehind,
      maxBehindStackBB: maxBehind,
      reshoveThreat: Math.round(reshoveThreat * 100) / 100,
      hasSidePotActive,
      activeOpponentCount: pool.length,
      description: desc,
    }
  }

  // Facing raise or postflop: if live opponents exist alongside an all-in short stack, side-pot betting depends on liveOpps
  const bettingPool = liveOpps.length > 0 ? liveOpps : opponents
  const remainingCovered = bettingPool.map((p) =>
    street === 'preflop'
      ? Math.min(actorTotal, roundBB(p.stack + p.totalInvested))
      : Math.min(actor.stack, p.stack),
  )

  const maxEff = Math.max(...remainingCovered)
  const minEff = Math.min(...remainingCovered)
  // Facing an aggressor: effective stack is capped by the largest live stack we can win/lose against
  const effective = roundBB(
    bettingPool.length === 1 ? maxEff : maxEff * 0.7 + minEff * 0.3,
  )

  // Check if short stack still left unacted behind when calling a preflop open
  let reshoveThreat = 0
  if (street === 'preflop') {
    const behindShort = liveOpps.filter(
      (p) => !p.actedThisStreet && p.stack + p.totalInvested <= 30,
    )
    if (behindShort.length > 0) {
      const shortest = Math.min(...behindShort.map((p) => p.stack + p.totalInvested))
      reshoveThreat = Math.min(1, Math.max(0.2, (32 - shortest) / 26))
    }
  }

  const desc = hasSidePotActive
    ? `边池有效筹码 ${effective.toFixed(1)}BB（${allInOpps.length}家已全下锁主池 · ${liveOpps.length}家边池对抗）`
    : bettingPool.length > 1
      ? `多人底池有效筹码 ${effective.toFixed(1)}BB（对手 ${minEff.toFixed(0)}~${maxEff.toFixed(0)}BB）`
      : `对阵主对手有效筹码 ${effective.toFixed(1)}BB`

  return {
    effectiveStackBB: Math.max(0.5, effective),
    minBehindStackBB: minEff,
    maxBehindStackBB: maxEff,
    reshoveThreat: Math.round(reshoveThreat * 100) / 100,
    hasSidePotActive,
    activeOpponentCount: opponents.length,
    description: desc,
  }
}

export interface StackPreset {
  id: string
  name: string
  desc: string
  stacks6Max: number[] // [Hero, Seat1, Seat2, Seat3, Seat4, Seat5]
  stacksHU: number[] // [Hero, Villain]
}

export const STACK_PRESETS: StackPreset[] = [
  {
    id: 'equal_100',
    name: '标准等码 100BB',
    desc: '所有人统一 100BB 常规深度',
    stacks6Max: [100, 100, 100, 100, 100, 100],
    stacksHU: [100, 100],
  },
  {
    id: 'mixed_cash',
    name: '深浅混合现金桌',
    desc: '含 220BB 大老板 + 100BB 常规 + 24BB 短码鲨鱼',
    stacks6Max: [100, 220, 45, 24, 150, 75],
    stacksHU: [100, 180],
  },
  {
    id: 'mtt_ft',
    name: 'MTT 决赛桌/泡沫期',
    desc: '筹码王 95BB 压迫 + 多名 14~38BB 中短码',
    stacks6Max: [36, 95, 16, 22, 58, 14],
    stacksHU: [32, 85],
  },
  {
    id: 'deep_whale',
    name: '超高额深码桌',
    desc: '150BB ~ 300BB 极深筹码隐含赔率对抗',
    stacks6Max: [200, 300, 160, 250, 120, 180],
    stacksHU: [200, 260],
  },
]
