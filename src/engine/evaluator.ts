import { CardId, cardRank, cardSuit } from './cards'

export const HAND_CATEGORY_NAMES = [
  '高牌 (High Card)',
  '一对 (One Pair)',
  '两对 (Two Pair)',
  '三条 (Three of a Kind)',
  '顺子 (Straight)',
  '同花 (Flush)',
  '葫芦 (Full House)',
  '四条 (Four of a Kind)',
  '同花顺 (Straight Flush)',
] as const

export const HAND_CATEGORY_SHORT = [
  '高牌',
  '一对',
  '两对',
  '三条',
  '顺子',
  '同花',
  '葫芦',
  '四条',
  '同花顺',
] as const

// Precomputed 13-bit mask tables for O(1) straight & top-k kicker extraction
const STRAIGHT_HIGH = new Int8Array(8192)
const TOP5_SCORE = new Int32Array(8192)
const TOP3_SCORE = new Int32Array(8192)
const TOP2_SCORE = new Int32Array(8192)
const TOP1_RANK = new Int8Array(8192)
const POPCOUNT = new Uint8Array(8192)

;(function initTables() {
  for (let mask = 0; mask < 8192; mask++) {
    // popcount
    let m = mask
    let cnt = 0
    while (m) {
      m &= m - 1
      cnt++
    }
    POPCOUNT[mask] = cnt

    // straight detection (bit 12 = A .. bit 0 = 2)
    let sh = -1
    for (let high = 12; high >= 4; high--) {
      const pattern = 0x1f << (high - 4)
      if ((mask & pattern) === pattern) {
        sh = high
        break
      }
    }
    // wheel straight A-2-3-4-5: bit 12 + bits 3,2,1,0
    if (sh === -1 && (mask & 0x100f) === 0x100f) {
      sh = 3
    }
    STRAIGHT_HIGH[mask] = sh

    // top 1, 2, 3, 5 ranks encoded in base-16 nibbles
    let t1 = -1
    let s2 = 0
    let s3 = 0
    let s5 = 0
    let taken = 0
    for (let r = 12; r >= 0; r--) {
      if ((mask & (1 << r)) !== 0) {
        if (t1 === -1) t1 = r
        if (taken < 2) s2 = (s2 << 4) | r
        if (taken < 3) s3 = (s3 << 4) | r
        if (taken < 5) s5 = (s5 << 4) | r
        taken++
        if (taken === 5) break
      }
    }
    TOP1_RANK[mask] = t1
    TOP2_SCORE[mask] = s2
    TOP3_SCORE[mask] = s3
    TOP5_SCORE[mask] = s5
  }
})()

/**
 * Evaluates 5 to 7 cards and returns a comparable integer score.
 * Category is stored in score >> 20 (0 = High Card .. 8 = Straight Flush).
 * Higher score always beats lower score; equal scores tie.
 */
export function evaluateCards(cards: readonly CardId[]): number {
  const n = cards.length
  let suitMask0 = 0
  let suitMask1 = 0
  let suitMask2 = 0
  let suitMask3 = 0

  let r1 = 0
  let r2 = 0
  let r3 = 0
  let r4 = 0

  for (let i = 0; i < n; i++) {
    const c = cards[i]
    const rankBit = 1 << (c >> 2)
    const suit = c & 3
    if (suit === 0) suitMask0 |= rankBit
    else if (suit === 1) suitMask1 |= rankBit
    else if (suit === 2) suitMask2 |= rankBit
    else suitMask3 |= rankBit

    // Track exact rank multiplicity via bit-sliced counters
    r4 |= r3 & rankBit
    r3 |= r2 & rankBit
    r2 |= r1 & rankBit
    r1 |= rankBit
  }

  // Check flush / straight flush
  let flushMask = 0
  if (POPCOUNT[suitMask0] >= 5) flushMask = suitMask0
  else if (POPCOUNT[suitMask1] >= 5) flushMask = suitMask1
  else if (POPCOUNT[suitMask2] >= 5) flushMask = suitMask2
  else if (POPCOUNT[suitMask3] >= 5) flushMask = suitMask3

  if (flushMask !== 0) {
    const sfHigh = STRAIGHT_HIGH[flushMask]
    if (sfHigh !== -1) {
      return (8 << 20) | sfHigh
    }
  }

  // Four of a kind
  if (r4 !== 0) {
    const quadRank = TOP1_RANK[r4]
    const kicker = TOP1_RANK[r1 & ~(1 << quadRank)]
    return (7 << 20) | (quadRank << 4) | kicker
  }

  // Full house (trips + pair or two trips)
  if (r3 !== 0) {
    const tripRank = TOP1_RANK[r3]
    const pairPool = r2 & ~(1 << tripRank)
    if (pairPool !== 0) {
      const pairRank = TOP1_RANK[pairPool]
      return (6 << 20) | (tripRank << 4) | pairRank
    }
  }

  // Flush
  if (flushMask !== 0) {
    return (5 << 20) | TOP5_SCORE[flushMask]
  }

  // Straight
  const straightHigh = STRAIGHT_HIGH[r1]
  if (straightHigh !== -1) {
    return (4 << 20) | straightHigh
  }

  // Three of a kind
  if (r3 !== 0) {
    const tripRank = TOP1_RANK[r3]
    const kickers = TOP2_SCORE[r1 & ~(1 << tripRank)]
    return (3 << 20) | (tripRank << 8) | kickers
  }

  // Pair / Two Pair
  if (r2 !== 0) {
    const highPair = TOP1_RANK[r2]
    const remPairs = r2 & ~(1 << highPair)
    if (remPairs !== 0) {
      const lowPair = TOP1_RANK[remPairs]
      const kicker = TOP1_RANK[r1 & ~((1 << highPair) | (1 << lowPair))]
      return (2 << 20) | (highPair << 8) | (lowPair << 4) | kicker
    }
    const kickers = TOP3_SCORE[r1 & ~(1 << highPair)]
    return (1 << 20) | (highPair << 12) | kickers
  }

  // High card
  return TOP5_SCORE[r1]
}

export function evaluate7(
  c0: CardId,
  c1: CardId,
  c2: CardId,
  c3: CardId,
  c4: CardId,
  c5: CardId,
  c6: CardId,
): number {
  return evaluateCards([c0, c1, c2, c3, c4, c5, c6])
}

export function scoreCategory(score: number): number {
  return score >> 20
}

export interface BoardTexture {
  street: 'preflop' | 'flop' | 'turn' | 'river'
  wetness: number // 0..100
  wetnessLabel: '干燥 (Dry)' | '中等 (Medium)' | '湿润 (Wet)' | '极湿润 (Very Wet)'
  paired: boolean
  tripsOnBoard: boolean
  monotone: boolean
  twoTone: boolean
  rainbow: boolean
  flushDrawPossible: boolean
  straightDrawPossible: boolean
  highCardRank: number
  connectedness: number // 0..100
  summary: string
}

export function analyzeBoardTexture(board: CardId[]): BoardTexture {
  const n = board.length
  const street = n === 0 ? 'preflop' : n === 3 ? 'flop' : n === 4 ? 'turn' : 'river'
  if (n < 3) {
    return {
      street: 'preflop',
      wetness: 0,
      wetnessLabel: '干燥 (Dry)',
      paired: false,
      tripsOnBoard: false,
      monotone: false,
      twoTone: false,
      rainbow: true,
      flushDrawPossible: false,
      straightDrawPossible: false,
      highCardRank: 0,
      connectedness: 0,
      summary: '尚未发公共牌，处于翻前阶段。',
    }
  }

  const rankCounts = new Int8Array(13)
  const suitCounts = new Int8Array(4)
  let rankMask = 0
  let highCardRank = 0

  for (const c of board) {
    const r = cardRank(c)
    const s = cardSuit(c)
    rankCounts[r]++
    suitCounts[s]++
    rankMask |= 1 << r
    if (r > highCardRank) highCardRank = r
  }

  let maxRankCount = 0
  for (let r = 0; r < 13; r++) {
    if (rankCounts[r] > maxRankCount) maxRankCount = rankCounts[r]
  }
  const paired = maxRankCount >= 2
  const tripsOnBoard = maxRankCount >= 3

  let maxSuitCount = 0
  for (let s = 0; s < 4; s++) {
    if (suitCounts[s] > maxSuitCount) maxSuitCount = suitCounts[s]
  }

  const monotone = maxSuitCount >= 3
  const twoTone = !monotone && maxSuitCount === 2
  const rainbow = maxSuitCount === 1
  const flushDrawPossible = maxSuitCount >= 2

  // Count how many 5-card straight windows contain >= 3 board cards (or >=2 close cards on flop)
  let straightWindows3 = 0
  let straightWindows2 = 0
  for (let start = 0; start <= 8; start++) {
    const windowMask = 0x1f << start
    const hits = POPCOUNT[rankMask & windowMask]
    if (hits >= 3) straightWindows3++
    else if (hits === 2) straightWindows2++
  }
  // Wheel window A-2-3-4-5
  const wheelHits = POPCOUNT[rankMask & 0x100f]
  if (wheelHits >= 3) straightWindows3++
  else if (wheelHits === 2) straightWindows2++

  const straightDrawPossible = straightWindows3 > 0 || straightWindows2 >= 2
  const connectedness = Math.min(100, straightWindows3 * 28 + straightWindows2 * 10)

  let wetness = 15
  if (monotone) wetness += 38
  else if (twoTone) wetness += 18
  wetness += Math.round(connectedness * 0.45)
  if (paired) wetness -= 18
  if (highCardRank >= 10 && !monotone && straightWindows3 === 0) wetness -= 8
  wetness = Math.max(5, Math.min(100, wetness))

  const wetnessLabel =
    wetness >= 75
      ? '极湿润 (Very Wet)'
      : wetness >= 52
        ? '湿润 (Wet)'
        : wetness >= 30
          ? '中等 (Medium)'
          : '干燥 (Dry)'

  const tags: string[] = []
  if (monotone) tags.push('单花色听同花面')
  else if (twoTone) tags.push('双花色存在同花听牌')
  else tags.push('彩虹面')
  if (paired) tags.push(tripsOnBoard ? '公牌三条' : '公牌成对')
  if (straightWindows3 > 0) tags.push('强顺子连张结构')
  else if (straightWindows2 >= 2) tags.push('存在卡顺/两头顺听牌')
  else tags.push('牌面分散少顺听')

  return {
    street,
    wetness,
    wetnessLabel,
    paired,
    tripsOnBoard,
    monotone,
    twoTone,
    rainbow,
    flushDrawPossible,
    straightDrawPossible,
    highCardRank,
    connectedness,
    summary: tags.join(' · '),
  }
}
