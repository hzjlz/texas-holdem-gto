export const RANKS = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'] as const
export type RankChar = (typeof RANKS)[number]

export const SUITS = ['s', 'h', 'd', 'c'] as const
export type SuitChar = (typeof SUITS)[number]

export const SUIT_SYMBOLS: Record<SuitChar, string> = {
  s: '♠',
  h: '♥',
  d: '♦',
  c: '♣',
}

export const SUIT_COLORS: Record<SuitChar, string> = {
  s: 'text-slate-100',
  h: 'text-rose-400',
  d: 'text-sky-400',
  c: 'text-emerald-400',
}

// Card index 0..51: rank 0..12 (2..A) * 4 + suit 0..3 (s,h,d,c)
export type CardId = number

export const RANK_TO_VALUE: Record<RankChar, number> = {
  '2': 0,
  '3': 1,
  '4': 2,
  '5': 3,
  '6': 4,
  '7': 5,
  '8': 6,
  '9': 7,
  T: 8,
  J: 9,
  Q: 10,
  K: 11,
  A: 12,
}

export const VALUE_TO_RANK: RankChar[] = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A']

export const SUIT_TO_VALUE: Record<SuitChar, number> = {
  s: 0,
  h: 1,
  d: 2,
  c: 3,
}

export const VALUE_TO_SUIT: SuitChar[] = ['s', 'h', 'd', 'c']

export function makeCard(rank: RankChar, suit: SuitChar): CardId {
  return RANK_TO_VALUE[rank] * 4 + SUIT_TO_VALUE[suit]
}

export function cardRank(card: CardId): number {
  return card >> 2
}

export function cardSuit(card: CardId): number {
  return card & 3
}

export function cardToString(card: CardId): string {
  return `${VALUE_TO_RANK[card >> 2]}${VALUE_TO_SUIT[card & 3]}`
}

export function parseCard(str: string): CardId | null {
  const s = str.trim()
  if (s.length !== 2) return null
  const r = s[0].toUpperCase() as RankChar
  const suit = s[1].toLowerCase() as SuitChar
  if (!(r in RANK_TO_VALUE) || !(suit in SUIT_TO_VALUE)) return null
  return makeCard(r, suit)
}

export interface HandCell {
  label: string
  row: number
  col: number
  kind: 'pair' | 'suited' | 'offsuit'
  combos: number
  highRank: number
  lowRank: number
}

// 13x13 matrix indexed [row][col], row 0 = A .. row 12 = 2
export const MATRIX_HANDS: HandCell[][] = RANKS.map((r1, row) =>
  RANKS.map((r2, col) => {
    if (row === col) {
      return {
        label: `${r1}${r2}`,
        row,
        col,
        kind: 'pair',
        combos: 6,
        highRank: 12 - row,
        lowRank: 12 - col,
      }
    }
    if (row < col) {
      return {
        label: `${r1}${r2}s`,
        row,
        col,
        kind: 'suited',
        combos: 4,
        highRank: 12 - row,
        lowRank: 12 - col,
      }
    }
    return {
      label: `${r2}${r1}o`,
      row,
      col,
      kind: 'offsuit',
      combos: 12,
      highRank: 12 - col,
      lowRank: 12 - row,
    }
  }),
)

export const ALL_169_HANDS: HandCell[] = MATRIX_HANDS.flat()

export const HAND_MAP: Record<string, HandCell> = Object.fromEntries(
  ALL_169_HANDS.map((cell) => [cell.label, cell]),
)

export type Combo = [CardId, CardId]

export function expandHandLabelToCombos(label: string, deadMask: bigint = 0n): Combo[] {
  const cell = HAND_MAP[label]
  if (!cell) return []
  const combos: Combo[] = []
  const hi = cell.highRank
  const lo = cell.lowRank

  if (cell.kind === 'pair') {
    for (let s1 = 0; s1 < 4; s1++) {
      const c1 = hi * 4 + s1
      if ((deadMask & (1n << BigInt(c1))) !== 0n) continue
      for (let s2 = s1 + 1; s2 < 4; s2++) {
        const c2 = hi * 4 + s2
        if ((deadMask & (1n << BigInt(c2))) !== 0n) continue
        combos.push([c1, c2])
      }
    }
  } else if (cell.kind === 'suited') {
    for (let s = 0; s < 4; s++) {
      const c1 = hi * 4 + s
      const c2 = lo * 4 + s
      if ((deadMask & (1n << BigInt(c1))) !== 0n) continue
      if ((deadMask & (1n << BigInt(c2))) !== 0n) continue
      combos.push([c1, c2])
    }
  } else {
    for (let s1 = 0; s1 < 4; s1++) {
      const c1 = hi * 4 + s1
      if ((deadMask & (1n << BigInt(c1))) !== 0n) continue
      for (let s2 = 0; s2 < 4; s2++) {
        if (s1 === s2) continue
        const c2 = lo * 4 + s2
        if ((deadMask & (1n << BigInt(c2))) !== 0n) continue
        combos.push([c1, c2])
      }
    }
  }
  return combos
}

export function cardsToMask(cards: CardId[]): bigint {
  let mask = 0n
  for (const c of cards) {
    mask |= 1n << BigInt(c)
  }
  return mask
}

export function formatCombo(combo: Combo): string {
  return `${cardToString(combo[0])}${cardToString(combo[1])}`
}

export function normalizeComboLabel(c1: CardId, c2: CardId): string {
  const r1 = cardRank(c1)
  const r2 = cardRank(c2)
  const hi = Math.max(r1, r2)
  const lo = Math.min(r1, r2)
  if (hi === lo) return `${VALUE_TO_RANK[hi]}${VALUE_TO_RANK[lo]}`
  const suffix = cardSuit(c1) === cardSuit(c2) ? 's' : 'o'
  return `${VALUE_TO_RANK[hi]}${VALUE_TO_RANK[lo]}${suffix}`
}
