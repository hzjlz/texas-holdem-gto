import { ALL_169_HANDS, HAND_MAP, RANKS, RankChar } from './cards'

/**
 * Weighted range map: 169 hand labels -> weight in [0, 1]
 */
export type WeightedRange = Record<string, number>

export function createEmptyRange(): WeightedRange {
  const r: WeightedRange = {}
  for (const cell of ALL_169_HANDS) {
    r[cell.label] = 0
  }
  return r
}

export function rangeStats(range: WeightedRange): { combos: number; percent: number } {
  let combos = 0
  for (const cell of ALL_169_HANDS) {
    const w = range[cell.label] ?? 0
    if (w > 0) combos += cell.combos * Math.min(1, Math.max(0, w))
  }
  return {
    combos,
    percent: (combos / 1326) * 100,
  }
}

/**
 * Parses standard poker range syntax such as:
 * "AA-TT, AKs-ATs, KQs, AJo+, 87s:0.5"
 */
export function parseRangeString(input: string): WeightedRange {
  const out = createEmptyRange()
  const tokens = input
    .split(/[,;\n\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)

  for (const rawToken of tokens) {
    let token = rawToken
    let weight = 1
    if (token.includes(':')) {
      const [handPart, wPart] = token.split(':')
      token = handPart
      const parsed = Number(wPart)
      if (!Number.isNaN(parsed)) {
        weight = parsed > 1 ? Math.min(1, parsed / 100) : Math.max(0, Math.min(1, parsed))
      }
    }

    // Exact match
    if (HAND_MAP[token]) {
      out[token] = Math.max(out[token], weight)
      continue
    }

    // Pair plus e.g. "77+"
    const pairPlus = token.match(/^([AKQJT98765432])\1\+$/)
    if (pairPlus) {
      const idx = RANKS.indexOf(pairPlus[1] as RankChar)
      for (let i = 0; i <= idx; i++) {
        out[`${RANKS[i]}${RANKS[i]}`] = Math.max(out[`${RANKS[i]}${RANKS[i]}`], weight)
      }
      continue
    }

    // Pair dash e.g. "TT-66" or "66-TT"
    const pairDash = token.match(/^([AKQJT98765432])\1-([AKQJT98765432])\2$/)
    if (pairDash) {
      const i1 = RANKS.indexOf(pairDash[1] as RankChar)
      const i2 = RANKS.indexOf(pairDash[2] as RankChar)
      const lo = Math.min(i1, i2)
      const hi = Math.max(i1, i2)
      for (let i = lo; i <= hi; i++) {
        out[`${RANKS[i]}${RANKS[i]}`] = Math.max(out[`${RANKS[i]}${RANKS[i]}`], weight)
      }
      continue
    }

    // Non-pair plus e.g. "ATs+", "KJo+", "AQ+"
    const nonPairPlus = token.match(/^([AKQJT98765432])([AKQJT98765432])([so])?\+$/)
    if (nonPairPlus) {
      const hiIdx = RANKS.indexOf(nonPairPlus[1] as RankChar)
      const loIdx = RANKS.indexOf(nonPairPlus[2] as RankChar)
      const suffix = nonPairPlus[3]
      if (hiIdx < loIdx) {
        const suffixes = suffix ? [suffix] : ['s', 'o']
        for (const sf of suffixes) {
          for (let j = hiIdx + 1; j <= loIdx; j++) {
            const label = `${RANKS[hiIdx]}${RANKS[j]}${sf}`
            if (HAND_MAP[label]) out[label] = Math.max(out[label], weight)
          }
        }
      }
      continue
    }

    // Non-pair dash e.g. "AJs-A8s" or "KQo-KTo" or "98s-65s"
    const nonPairDash = token.match(
      /^([AKQJT98765432])([AKQJT98765432])([so])?-([AKQJT98765432])([AKQJT98765432])([so])?$/,
    )
    if (nonPairDash) {
      const r1a = RANKS.indexOf(nonPairDash[1] as RankChar)
      const r1b = RANKS.indexOf(nonPairDash[2] as RankChar)
      const s1 = nonPairDash[3]
      const r2a = RANKS.indexOf(nonPairDash[4] as RankChar)
      const r2b = RANKS.indexOf(nonPairDash[5] as RankChar)
      const s2 = nonPairDash[6]
      const sfList = s1 || s2 ? [s1 || s2] : ['s', 'o']

      if (r1a === r2a && r1a < Math.min(r1b, r2b)) {
        const lo = Math.min(r1b, r2b)
        const hi = Math.max(r1b, r2b)
        for (const sf of sfList) {
          for (let j = lo; j <= hi; j++) {
            const label = `${RANKS[r1a]}${RANKS[j]}${sf}`
            if (HAND_MAP[label]) out[label] = Math.max(out[label], weight)
          }
        }
      } else if (r1b - r1a === r2b - r2a && r1b > r1a) {
        // Connectors / gappers e.g. 98s-54s
        const gap = r1b - r1a
        const lo = Math.min(r1a, r2a)
        const hi = Math.max(r1a, r2a)
        for (const sf of sfList) {
          for (let i = lo; i <= hi; i++) {
            const label = `${RANKS[i]}${RANKS[i + gap]}${sf}`
            if (HAND_MAP[label]) out[label] = Math.max(out[label], weight)
          }
        }
      }
      continue
    }

    // Both suited and offsuit e.g. "AK"
    const both = token.match(/^([AKQJT98765432])([AKQJT98765432])$/)
    if (both && both[1] !== both[2]) {
      const i1 = RANKS.indexOf(both[1] as RankChar)
      const i2 = RANKS.indexOf(both[2] as RankChar)
      const hi = RANKS[Math.min(i1, i2)]
      const lo = RANKS[Math.max(i1, i2)]
      out[`${hi}${lo}s`] = Math.max(out[`${hi}${lo}s`], weight)
      out[`${hi}${lo}o`] = Math.max(out[`${hi}${lo}o`], weight)
    }
  }

  return out
}

/**
 * Exports a WeightedRange into compact readable poker notation.
 */
export function exportRangeString(range: WeightedRange, threshold = 0.05): string {
  const parts: string[] = []

  // Group full-weight (>=0.95) pairs
  const fullPairs: number[] = []
  const partialTokens: string[] = []

  for (let i = 0; i < 13; i++) {
    const label = `${RANKS[i]}${RANKS[i]}`
    const w = range[label] ?? 0
    if (w >= 0.95) fullPairs.push(i)
    else if (w >= threshold) partialTokens.push(`${label}:${w.toFixed(2)}`)
  }

  parts.push(...compressPairRuns(fullPairs))

  for (const suffix of ['s', 'o'] as const) {
    for (let hi = 0; hi < 12; hi++) {
      const fullCols: number[] = []
      for (let lo = hi + 1; lo < 13; lo++) {
        const label = `${RANKS[hi]}${RANKS[lo]}${suffix}`
        const w = range[label] ?? 0
        if (w >= 0.95) fullCols.push(lo)
        else if (w >= threshold) partialTokens.push(`${label}:${w.toFixed(2)}`)
      }
      parts.push(...compressKickers(hi, fullCols, suffix))
    }
  }

  parts.push(...partialTokens)
  return parts.join(', ')
}

function compressPairRuns(indices: number[]): string[] {
  if (indices.length === 0) return []
  const res: string[] = []
  let start = indices[0]
  let prev = indices[0]
  for (let k = 1; k <= indices.length; k++) {
    const cur = indices[k]
    if (cur === prev + 1) {
      prev = cur
      continue
    }
    if (start === 0 && prev > 0) {
      res.push(`${RANKS[prev]}${RANKS[prev]}+`)
    } else if (start === prev) {
      res.push(`${RANKS[start]}${RANKS[start]}`)
    } else {
      res.push(`${RANKS[start]}${RANKS[start]}-${RANKS[prev]}${RANKS[prev]}`)
    }
    start = cur
    prev = cur
  }
  return res
}

function compressKickers(hi: number, cols: number[], suffix: 's' | 'o'): string[] {
  if (cols.length === 0) return []
  const res: string[] = []
  let start = cols[0]
  let prev = cols[0]
  for (let k = 1; k <= cols.length; k++) {
    const cur = cols[k]
    if (cur === prev + 1) {
      prev = cur
      continue
    }
    if (start === hi + 1 && prev > start) {
      res.push(`${RANKS[hi]}${RANKS[prev]}${suffix}+`)
    } else if (start === prev) {
      res.push(`${RANKS[hi]}${RANKS[start]}${suffix}`)
    } else {
      res.push(`${RANKS[hi]}${RANKS[start]}${suffix}-${RANKS[hi]}${RANKS[prev]}${suffix}`)
    }
    start = cur
    prev = cur
  }
  return res
}

export const PRESET_RANGES: Record<string, { name: string; notation: string }> = {
  top5: { name: 'Top 5% 顶级强牌', notation: 'JJ+, AKs, AKo' },
  top12: { name: 'Top 12% 紧范围', notation: '88+, ATs+, KJs+, QJs, AJo+, KQo' },
  top22: {
    name: 'Top 22% CO 标准',
    notation: '55+, A2s+, K9s+, Q9s+, J9s+, T8s+, 98s, 87s, 76s, ATo+, KJo+, QJo',
  },
  top40: {
    name: 'Top 40% BTN 宽范围',
    notation:
      '22+, A2s+, K2s+, Q5s+, J7s+, T7s+, 97s+, 86s+, 75s+, 64s+, 54s, A5o+, K9o+, Q9o+, J9o+, T9o',
  },
  polarized3b: {
    name: '极化 3-Bet 范围',
    notation: 'QQ+, AKs, AKo, A5s-A4s, K5s:0.5, 76s:0.5, 65s:0.5',
  },
  bbDefend: {
    name: 'BB 面对 BTN 防守范围',
    notation:
      '22+, A2s+, K2s+, Q2s+, J4s+, T6s+, 96s+, 85s+, 75s+, 64s+, 53s+, 43s, A2o+, K7o+, Q8o+, J8o+, T8o+, 98o',
  },
}
