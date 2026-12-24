import { CardId, Combo, cardsToMask, expandHandLabelToCombos } from './cards'
import { evaluateCards, scoreCategory } from './evaluator'
import { WeightedRange } from './rangeParser'

export interface WeightedCombo {
  combo: Combo
  weight: number
  mask: bigint
}

export interface EquityInput {
  heroHand?: Combo | null
  heroRange?: WeightedRange | null
  villainHand?: Combo | null
  villainRange?: WeightedRange | null
  board: CardId[]
  iterations?: number
}

export interface EquityResult {
  heroEquity: number // 0..100
  villainEquity: number // 0..100
  heroWin: number // 0..100
  villainWin: number // 0..100
  tie: number // 0..100
  iterations: number
  exact: boolean
  elapsedMs: number
  heroCategoryDist: number[] // 9 percentages (0..100)
  villainCategoryDist: number[] // 9 percentages (0..100)
  heroNutShare: number // % of hero outcomes >= Straight (cat >= 4)
  villainNutShare: number // % of villain outcomes >= Straight
}

function buildWeightedCombos(
  hand: Combo | null | undefined,
  range: WeightedRange | null | undefined,
  deadMask: bigint,
): WeightedCombo[] {
  if (hand) {
    const m = cardsToMask(hand)
    if ((m & deadMask) !== 0n) return []
    return [{ combo: hand, weight: 1, mask: m }]
  }
  if (!range) return []
  const list: WeightedCombo[] = []
  for (const [label, weight] of Object.entries(range)) {
    if (weight <= 0.001) continue
    const combos = expandHandLabelToCombos(label, deadMask)
    for (const combo of combos) {
      list.push({ combo, weight, mask: cardsToMask(combo) })
    }
  }
  return list
}

function makeSampler(combos: WeightedCombo[]) {
  const n = combos.length
  const prefix = new Float64Array(n)
  let total = 0
  for (let i = 0; i < n; i++) {
    total += combos[i].weight
    prefix[i] = total
  }
  return {
    total,
    sample(rand: () => number): WeightedCombo {
      const r = rand() * total
      let lo = 0
      let hi = n - 1
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (prefix[mid] < r) lo = mid + 1
        else hi = mid
      }
      return combos[lo]
    },
  }
}

// Fast xorshift32 PRNG for deterministic/high-throughput Monte Carlo
function createRng(seed = 0x9e3779b9) {
  let state = seed | 0
  if (state === 0) state = 0x12345678
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return ((state >>> 0) & 0x7fffffff) / 0x80000000
  }
}

export function calculateEquity(input: EquityInput): EquityResult {
  const t0 = performance.now()
  const board = input.board.slice(0, 5)
  const boardMask = cardsToMask(board)

  const heroCombos = buildWeightedCombos(input.heroHand, input.heroRange, boardMask)
  const villainCombos = buildWeightedCombos(input.villainHand, input.villainRange, boardMask)

  const emptyResult = (): EquityResult => ({
    heroEquity: 50,
    villainEquity: 50,
    heroWin: 0,
    villainWin: 0,
    tie: 0,
    iterations: 0,
    exact: false,
    elapsedMs: performance.now() - t0,
    heroCategoryDist: new Array(9).fill(0),
    villainCategoryDist: new Array(9).fill(0),
    heroNutShare: 0,
    villainNutShare: 0,
  })

  if (heroCombos.length === 0 || villainCombos.length === 0) {
    return emptyResult()
  }

  const remainingBoard = 5 - board.length
  const heroCatCounts = new Float64Array(9)
  const villainCatCounts = new Float64Array(9)

  // Exact enumeration when both are single hands and board has >= 3 cards (Flop: 990, Turn: 44, River: 1)
  if (heroCombos.length === 1 && villainCombos.length === 1 && remainingBoard <= 2) {
    const h = heroCombos[0]
    const v = villainCombos[0]
    if ((h.mask & v.mask) !== 0n) return emptyResult()

    const dead = boardMask | h.mask | v.mask
    const deck: CardId[] = []
    for (let c = 0; c < 52; c++) {
      if ((dead & (1n << BigInt(c))) === 0n) deck.push(c)
    }

    let hWins = 0
    let vWins = 0
    let ties = 0
    let count = 0
    const h7: CardId[] = [h.combo[0], h.combo[1], ...board, 0, 0].slice(0, 7)
    const v7: CardId[] = [v.combo[0], v.combo[1], ...board, 0, 0].slice(0, 7)

    const evalPair = () => {
      const hs = evaluateCards(h7)
      const vs = evaluateCards(v7)
      heroCatCounts[scoreCategory(hs)]++
      villainCatCounts[scoreCategory(vs)]++
      if (hs > vs) hWins++
      else if (vs > hs) vWins++
      else ties++
      count++
    }

    if (remainingBoard === 0) {
      evalPair()
    } else if (remainingBoard === 1) {
      for (let i = 0; i < deck.length; i++) {
        h7[6] = deck[i]
        v7[6] = deck[i]
        evalPair()
      }
    } else {
      for (let i = 0; i < deck.length; i++) {
        h7[5] = deck[i]
        v7[5] = deck[i]
        for (let j = i + 1; j < deck.length; j++) {
          h7[6] = deck[j]
          v7[6] = deck[j]
          evalPair()
        }
      }
    }

    return finalizeEquity(
      hWins,
      vWins,
      ties,
      count,
      true,
      heroCatCounts,
      villainCatCounts,
      performance.now() - t0,
    )
  }

  // Exact enumeration on river for small range x range
  if (remainingBoard === 0 && heroCombos.length * villainCombos.length <= 25000) {
    let hWins = 0
    let vWins = 0
    let ties = 0
    let totalWeight = 0
    let count = 0

    // Pre-evaluate every combo once on the fixed 5-card board
    const hScores = new Int32Array(heroCombos.length)
    const vScores = new Int32Array(villainCombos.length)
    for (let i = 0; i < heroCombos.length; i++) {
      const c = heroCombos[i].combo
      hScores[i] = evaluateCards([c[0], c[1], board[0], board[1], board[2], board[3], board[4]])
    }
    for (let j = 0; j < villainCombos.length; j++) {
      const c = villainCombos[j].combo
      vScores[j] = evaluateCards([c[0], c[1], board[0], board[1], board[2], board[3], board[4]])
    }

    for (let i = 0; i < heroCombos.length; i++) {
      const hm = heroCombos[i].mask
      const hw = heroCombos[i].weight
      const hs = hScores[i]
      const hCat = scoreCategory(hs)
      for (let j = 0; j < villainCombos.length; j++) {
        if ((hm & villainCombos[j].mask) !== 0n) continue
        const w = hw * villainCombos[j].weight
        const vs = vScores[j]
        heroCatCounts[hCat] += w
        villainCatCounts[scoreCategory(vs)] += w
        if (hs > vs) hWins += w
        else if (vs > hs) vWins += w
        else ties += w
        totalWeight += w
        count++
      }
    }

    if (totalWeight <= 0) return emptyResult()
    return finalizeEquity(
      hWins,
      vWins,
      ties,
      totalWeight,
      true,
      heroCatCounts,
      villainCatCounts,
      performance.now() - t0,
      count,
    )
  }

  // High-speed Monte Carlo sampling
  const iterations = input.iterations ?? 20000
  const rand = createRng((Date.now() ^ (board.length * 2654435761)) >>> 0)
  const heroSampler = makeSampler(heroCombos)
  const villainSampler = makeSampler(villainCombos)

  const baseDeck: CardId[] = []
  for (let c = 0; c < 52; c++) {
    if ((boardMask & (1n << BigInt(c))) === 0n) baseDeck.push(c)
  }

  let hWins = 0
  let vWins = 0
  let ties = 0
  let completed = 0
  let attempts = 0
  const maxAttempts = iterations * 5

  const h7: CardId[] = [0, 0, ...board, 0, 0, 0, 0, 0].slice(0, 7)
  const v7: CardId[] = [0, 0, ...board, 0, 0, 0, 0, 0].slice(0, 7)
  const drawn = new Int8Array(5)

  while (completed < iterations && attempts < maxAttempts) {
    attempts++
    const h = heroSampler.sample(rand)
    const v = villainSampler.sample(rand)
    if ((h.mask & v.mask) !== 0n) continue

    h7[0] = h.combo[0]
    h7[1] = h.combo[1]
    v7[0] = v.combo[0]
    v7[1] = v.combo[1]

    if (remainingBoard > 0) {
      let usedMask = h.mask | v.mask
      let dIdx = 0
      while (dIdx < remainingBoard) {
        const pick = baseDeck[(rand() * baseDeck.length) | 0]
        const bit = 1n << BigInt(pick)
        if ((usedMask & bit) !== 0n) continue
        usedMask |= bit
        drawn[dIdx] = pick
        h7[2 + board.length + dIdx] = pick
        v7[2 + board.length + dIdx] = pick
        dIdx++
      }
    }

    const hs = evaluateCards(h7)
    const vs = evaluateCards(v7)
    heroCatCounts[scoreCategory(hs)]++
    villainCatCounts[scoreCategory(vs)]++

    if (hs > vs) hWins++
    else if (vs > hs) vWins++
    else ties++
    completed++
  }

  if (completed === 0) return emptyResult()

  return finalizeEquity(
    hWins,
    vWins,
    ties,
    completed,
    false,
    heroCatCounts,
    villainCatCounts,
    performance.now() - t0,
  )
}

function finalizeEquity(
  hWins: number,
  vWins: number,
  ties: number,
  total: number,
  exact: boolean,
  heroCatCounts: Float64Array,
  villainCatCounts: Float64Array,
  elapsedMs: number,
  reportedIterations?: number,
): EquityResult {
  const heroWin = (hWins / total) * 100
  const villainWin = (vWins / total) * 100
  const tie = (ties / total) * 100
  const heroEquity = heroWin + tie / 2
  const villainEquity = villainWin + tie / 2

  const heroCategoryDist = Array.from(heroCatCounts, (x) => (x / total) * 100)
  const villainCategoryDist = Array.from(villainCatCounts, (x) => (x / total) * 100)

  let heroNutShare = 0
  let villainNutShare = 0
  for (let cat = 4; cat < 9; cat++) {
    heroNutShare += heroCategoryDist[cat]
    villainNutShare += villainCategoryDist[cat]
  }

  return {
    heroEquity,
    villainEquity,
    heroWin,
    villainWin,
    tie,
    iterations: reportedIterations ?? Math.round(total),
    exact,
    elapsedMs,
    heroCategoryDist,
    villainCategoryDist,
    heroNutShare,
    villainNutShare,
  }
}
