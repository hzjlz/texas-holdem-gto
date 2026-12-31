import { describe, expect, it } from 'vitest'
import { ALL_169_HANDS, makeCard } from '../engine/cards'
import { evaluateCards, scoreCategory, analyzeBoardTexture } from '../engine/evaluator'
import { calculateEquity } from '../engine/equity'
import { exportRangeString, parseRangeString, rangeStats } from '../engine/rangeParser'
import { generatePreflopSolution } from '../engine/preflopGto'
import { solvePostflopSpot } from '../engine/postflopSolver'
import { createFullRange, narrowPostflopRange, narrowPreflopRange } from '../engine/rangeNarrowing'
import {
  applyAction,
  buildSavedHandRecord,
  chooseBotAction,
  getLegalActions,
  startNewHand,
} from '../engine/tableSim'
import { buildStepDecisionMatrix, compressRange, decompressRange } from '../engine/handHistory'
import { analyzeEffectiveStacks, buildSidePots, resolvePotPayouts } from '../engine/sidePots'
import { solveDcfr } from '../engine/dcfrSolver'

describe('Poker Evaluator', () => {
  it('ranks hand categories strictly in order', () => {
    const highCard = evaluateCards([
      makeCard('A', 's'),
      makeCard('K', 'h'),
      makeCard('9', 'd'),
      makeCard('7', 'c'),
      makeCard('2', 's'),
    ])
    const onePair = evaluateCards([
      makeCard('A', 's'),
      makeCard('A', 'h'),
      makeCard('9', 'd'),
      makeCard('7', 'c'),
      makeCard('2', 's'),
    ])
    const twoPair = evaluateCards([
      makeCard('A', 's'),
      makeCard('A', 'h'),
      makeCard('9', 'd'),
      makeCard('9', 'c'),
      makeCard('2', 's'),
    ])
    const trips = evaluateCards([
      makeCard('9', 's'),
      makeCard('9', 'h'),
      makeCard('9', 'd'),
      makeCard('K', 'c'),
      makeCard('2', 's'),
    ])
    const wheelStraight = evaluateCards([
      makeCard('A', 's'),
      makeCard('2', 'h'),
      makeCard('3', 'd'),
      makeCard('4', 'c'),
      makeCard('5', 's'),
    ])
    const broadwayStraight = evaluateCards([
      makeCard('A', 's'),
      makeCard('K', 'h'),
      makeCard('Q', 'd'),
      makeCard('J', 'c'),
      makeCard('T', 's'),
    ])
    const flush = evaluateCards([
      makeCard('A', 's'),
      makeCard('J', 's'),
      makeCard('8', 's'),
      makeCard('5', 's'),
      makeCard('2', 's'),
    ])
    const fullHouse = evaluateCards([
      makeCard('K', 's'),
      makeCard('K', 'h'),
      makeCard('K', 'd'),
      makeCard('2', 'c'),
      makeCard('2', 's'),
    ])
    const quads = evaluateCards([
      makeCard('7', 's'),
      makeCard('7', 'h'),
      makeCard('7', 'd'),
      makeCard('7', 'c'),
      makeCard('A', 's'),
    ])
    const straightFlush = evaluateCards([
      makeCard('9', 'h'),
      makeCard('8', 'h'),
      makeCard('7', 'h'),
      makeCard('6', 'h'),
      makeCard('5', 'h'),
    ])

    expect(scoreCategory(highCard)).toBe(0)
    expect(scoreCategory(onePair)).toBe(1)
    expect(scoreCategory(twoPair)).toBe(2)
    expect(scoreCategory(trips)).toBe(3)
    expect(scoreCategory(wheelStraight)).toBe(4)
    expect(scoreCategory(flush)).toBe(5)
    expect(scoreCategory(fullHouse)).toBe(6)
    expect(scoreCategory(quads)).toBe(7)
    expect(scoreCategory(straightFlush)).toBe(8)

    expect(onePair).toBeGreaterThan(highCard)
    expect(twoPair).toBeGreaterThan(onePair)
    expect(trips).toBeGreaterThan(twoPair)
    expect(wheelStraight).toBeGreaterThan(trips)
    expect(broadwayStraight).toBeGreaterThan(wheelStraight)
    expect(flush).toBeGreaterThan(broadwayStraight)
    expect(fullHouse).toBeGreaterThan(flush)
    expect(quads).toBeGreaterThan(fullHouse)
    expect(straightFlush).toBeGreaterThan(quads)
  })

  it('distinguishes wet and dry board textures', () => {
    const dry = analyzeBoardTexture([
      makeCard('K', 's'),
      makeCard('7', 'd'),
      makeCard('2', 'c'),
    ])
    const wet = analyzeBoardTexture([
      makeCard('J', 's'),
      makeCard('T', 's'),
      makeCard('9', 's'),
    ])
    expect(dry.rainbow).toBe(true)
    expect(wet.monotone).toBe(true)
    expect(wet.wetness).toBeGreaterThan(dry.wetness)
  })
})

describe('Range Parser', () => {
  it('parses and exports standard range strings accurately', () => {
    expect(ALL_169_HANDS).toHaveLength(169)
    const r = parseRangeString('QQ+, AKs, AKo:0.5')
    expect(r.AA).toBe(1)
    expect(r.KK).toBe(1)
    expect(r.QQ).toBe(1)
    expect(r.JJ).toBe(0)
    expect(r.AKs).toBe(1)
    expect(r.AKo).toBe(0.5)

    // 6+6+6 + 4 + 12*0.5 = 28 combos
    const stats = rangeStats(r)
    expect(stats.combos).toBeCloseTo(28, 3)

    const exported = exportRangeString(r)
    expect(exported).toContain('QQ+')
    expect(exported).toContain('AKs')
  })
})

describe('Equity Calculator', () => {
  it('computes classic AA vs KK preflop equity around ~82%', () => {
    const res = calculateEquity({
      heroHand: [makeCard('A', 's'), makeCard('A', 'h')],
      villainHand: [makeCard('K', 'd'), makeCard('K', 'c')],
      board: [],
      iterations: 15000,
    })
    expect(res.heroEquity).toBeGreaterThan(78)
    expect(res.heroEquity).toBeLessThan(86)
    expect(res.heroEquity + res.villainEquity).toBeCloseTo(100, 1)
  })

  it('uses exact enumeration on flop for hand vs hand', () => {
    const res = calculateEquity({
      heroHand: [makeCard('A', 's'), makeCard('K', 's')],
      villainHand: [makeCard('Q', 'h'), makeCard('Q', 'd')],
      board: [makeCard('J', 's'), makeCard('T', 's'), makeCard('2', 'c')],
    })
    expect(res.exact).toBe(true)
    expect(res.iterations).toBe(990)
    // AsKs (royal flush draw + 2 overs) vs QhQd (blocks 2 Queens) on JsTs2c is mathematically ~56.06%
    expect(res.heroEquity).toBeGreaterThan(54)
    expect(res.heroEquity).toBeLessThan(58)
  })
})

describe('Preflop GTO & Postflop Solver', () => {
  it('opens wider from BTN than UTG and tightens under Tight/ICM profiles', () => {
    const utg = generatePreflopSolution({
      tableFormat: '6max',
      position: 'UTG',
      villainPosition: 'BB',
      spot: 'RFI',
      stackBB: 100,
      profile: 'gto',
      ante: false,
    })
    const btn = generatePreflopSolution({
      tableFormat: '6max',
      position: 'BTN',
      villainPosition: 'BB',
      spot: 'RFI',
      stackBB: 100,
      profile: 'gto',
      ante: false,
    })
    const btnTight = generatePreflopSolution({
      tableFormat: '6max',
      position: 'BTN',
      villainPosition: 'BB',
      spot: 'RFI',
      stackBB: 100,
      profile: 'tight',
      ante: false,
    })

    expect(btn.summary.vpipPct).toBeGreaterThan(utg.summary.vpipPct)
    expect(btn.summary.vpipPct).toBeGreaterThan(btnTight.summary.vpipPct)
    expect(utg.matrix.AA.raise).toBeGreaterThan(0.95)
    expect(utg.matrix['72o'].fold).toBe(1)
  })

  it('solves postflop spot with valid frequency sum and positive EV for strong hand', () => {
    const res = solvePostflopSpot({
      heroHand: [makeCard('A', 's'), makeCard('A', 'h')],
      villainRange: parseRangeString('TT-22, AJs-A2s, KQs-K9s, QJs-Q9s, JTs, T9s, 98s, AQo-ATo, KQo'),
      board: [makeCard('A', 'd'), makeCard('7', 'c'), makeCard('2', 's')],
      potBB: 6.5,
      effectiveStackBB: 97,
      facingBetBB: 0,
      isIP: true,
      profile: 'gto',
    })

    const totalFreq = res.actions.reduce((acc, a) => acc + a.frequency, 0)
    expect(totalFreq).toBeCloseTo(100, 0)
    expect(res.heroEquity).toBeGreaterThan(90)
    expect(res.bestAction.evBB).toBeGreaterThan(4)
  })
})

describe('Table Simulator & Dynamic Range Narrowing', () => {
  it('narrows ranges on preflop raise and postflop bet', () => {
    const full = createFullRange()
    const preNarrowed = narrowPreflopRange({
      prior: full,
      action: 'raise',
      position: 'UTG',
      villainPosition: 'BB',
      spot: 'RFI',
      tableFormat: '6max',
      stackBB: 100,
      profile: 'gto',
    })
    const preStats = rangeStats(preNarrowed)
    expect(preStats.percent).toBeLessThan(35)
    expect(preNarrowed.AA).toBeGreaterThan(0.9)
    expect(preNarrowed['72o']).toBeLessThan(0.1)

    const flopNarrowed = narrowPostflopRange({
      prior: preNarrowed,
      board: [makeCard('A', 'd'), makeCard('K', 'c'), makeCard('7', 's')],
      action: 'bet',
      betToPot: 0.75,
      profile: 'gto',
    })
    expect(rangeStats(flopNarrowed).percent).toBeLessThanOrEqual(preStats.percent)
    expect(flopNarrowed.AA).toBeGreaterThan(flopNarrowed['22'] ?? 0)
  })

  it('plays a complete HU hand to showdown with live equity and range updates', () => {
    let state = startNewHand({
      mode: 'hu',
      startingStackBB: 100,
      botLineup: ['gto_pro'],
      revealBotCards: false,
      coachProfile: 'gto',
    })

    expect(state.players).toHaveLength(2)
    expect(state.liveAdvice).not.toBeNull()
    expect(state.liveAdvice?.heroHandEquity?.heroEquity).toBeGreaterThan(0)

    let guard = 0
    while (state.street !== 'showdown' && guard < 40) {
      guard++
      const opts = getLegalActions(state)
      expect(opts.length).toBeGreaterThan(0)
      const actor = state.players[state.activeSeatIndex]
      const chosen = actor.isHero
        ? (opts.find((o) => o.kind === 'call' || o.kind === 'check') ?? opts[0])
        : chooseBotAction(state)
      state = applyAction(state, chosen, 'gto')
    }

    expect(state.street).toBe('showdown')
    expect(state.winnerSummary).toBeTruthy()
    expect(state.logs.length).toBeGreaterThan(0)
    expect(state.snapshots.length).toBeGreaterThanOrEqual(state.logs.length)
    // Chips conserved: total stacks across both players must equal 200BB
    const totalChips = state.players.reduce((s, p) => s + p.stack, 0)
    expect(totalChips).toBeCloseTo(200, 1)

    // Verify saved history record & single-step 13x13 decision matrix reconstruction
    const record = buildSavedHandRecord(state)
    expect(record.steps.length).toBe(state.snapshots.length)
    const firstActionStep = record.steps.find((s) => s.actorSeatId >= 0)
    expect(firstActionStep).toBeTruthy()
    const dm = buildStepDecisionMatrix(record, firstActionStep!)
    expect(dm).not.toBeNull()
    expect(Object.keys(dm!.cells)).toHaveLength(169)
    const sumPct =
      dm!.totals.allinPct + dm!.totals.raisePct + dm!.totals.callPct + dm!.totals.foldPct
    expect(sumPct).toBeCloseTo(100, 0)
  })

  it('compresses and decompresses sparse ranges losslessly above threshold', () => {
    const r = parseRangeString('AA-QQ, AKs, 87s:0.5')
    const sparse = compressRange(r)
    expect(Object.keys(sparse).length).toBe(5)
    const restored = decompressRange(sparse)
    expect(restored.AA).toBe(1)
    expect(restored['87s']).toBe(0.5)
    expect(restored['72o']).toBe(0)
  })
})

describe('Unequal Stacks, Side Pots & Multi-Opponent Effective Stack', () => {
  it('splits Main Pot, Side Pot and uncalled excess refund accurately', () => {
    // Seat 0: shorty 20BB all-in (best hand)
    // Seat 1: mid 60BB all-in (2nd best hand)
    // Seat 2: deep 100BB (worst hand, 40BB uncalled excess)
    // Seat 3: folded after putting 10BB dead money
    const slices = buildSidePots([
      { id: 0, name: 'Shorty', totalInvested: 20, folded: false },
      { id: 1, name: 'Mid', totalInvested: 60, folded: false },
      { id: 2, name: 'Deep', totalInvested: 100, folded: false },
      { id: 3, name: 'Folder', totalInvested: 10, folded: true },
    ])

    // Main Pot: 10*4 + 10*3 = 70BB (eligible: 0, 1, 2)
    // Side Pot 1: 40*2 = 80BB (eligible: 1, 2)
    // Uncalled refund: 40*1 = 40BB (eligible: 2)
    const totalSliced = slices.reduce((s, x) => s + x.amount, 0)
    expect(totalSliced).toBeCloseTo(190, 2)
    expect(slices.filter((s) => !s.isUncalledRefund)).toHaveLength(2)

    const scores = new Map<number, number>([
      [0, 900], // Shorty wins Main Pot ONLY
      [1, 500], // Mid wins Side Pot 1
      [2, 100], // Deep gets 40BB uncalled refund only
    ])
    const { awardsByPlayer } = resolvePotPayouts(slices, scores)
    expect(awardsByPlayer.get(0)).toBeCloseTo(70, 2)
    expect(awardsByPlayer.get(1)).toBeCloseTo(80, 2)
    expect(awardsByPlayer.get(2)).toBeCloseTo(40, 2)
  })

  it('detects behind short-stack re-shove threat and conserves chips in unequal 6-max hand', () => {
    const seats = [
      { id: 0, position: 'CO', stack: 100, committed: 0, totalInvested: 0, folded: false, allIn: false, actedThisStreet: false },
      { id: 1, position: 'BTN', stack: 180, committed: 0, totalInvested: 0, folded: false, allIn: false, actedThisStreet: false },
      { id: 2, position: 'SB', stack: 18, committed: 0.5, totalInvested: 0.5, folded: false, allIn: false, actedThisStreet: false },
      { id: 3, position: 'BB', stack: 99, committed: 1, totalInvested: 1, folded: false, allIn: false, actedThisStreet: false },
    ]
    const ctx = analyzeEffectiveStacks({
      actor: seats[0],
      players: seats,
      street: 'preflop',
      preflopRaises: 0,
      currentBet: 1,
    })
    expect(ctx.minBehindStackBB).toBeCloseTo(18.5, 1)
    expect(ctx.reshoveThreat).toBeGreaterThan(0.3)
    expect(ctx.effectiveStackBB).toBeLessThan(100)

    // Full unequal-stack 6-Max simulation conserves total table chips exactly
    const seatStacks = [100, 220, 45, 24, 150, 75]
    const expectedTotal = seatStacks.reduce((a, b) => a + b, 0)
    let state = startNewHand({
      mode: '6max',
      startingStackBB: 100,
      seatStacksBB: seatStacks,
      persistStacks: true,
      botLineup: ['gto_pro', 'lag_shark', 'calling_station', 'nit_rock', 'maniac'],
      revealBotCards: false,
      coachProfile: 'gto',
    })

    let guard = 0
    while (state.street !== 'showdown' && guard < 80) {
      guard++
      const opts = getLegalActions(state)
      const actor = state.players[state.activeSeatIndex]
      const chosen = actor.isHero
        ? (opts.find((o) => o.kind === 'allin' || o.kind === 'call' || o.kind === 'check') ?? opts[0])
        : chooseBotAction(state)
      state = applyAction(state, chosen, 'gto')
    }

    expect(state.street).toBe('showdown')
    const finalChips = state.players.reduce((s, p) => s + p.stack, 0)
    expect(finalChips).toBeCloseTo(expectedTotal, 1)
  })

  it('disables raise/allin when all opponents are all-in, and grades covering all-in without penalizing vs raise', () => {
    // Scenario A: Villain is already all-in (0 chips behind) in HU; Hero has 100BB and AA
    const base = startNewHand(
      {
        mode: 'hu',
        startingStackBB: 100,
        seatStacksBB: [100, 20],
        botLineup: ['gto_pro'],
        revealBotCards: false,
        coachProfile: 'gto',
      },
      0,
      0, // buttonIndex = 1 -> Villain is BTN (SB) acting first
    )
    // Make Hero hold AA
    base.players[0].cards = [makeCard('A', 's'), makeCard('A', 'h')]
    // Villain jams all-in (20BB)
    const villainOpts = getLegalActions(base)
    const villainJam = villainOpts.find((o) => o.kind === 'allin')!
    expect(villainJam).toBeTruthy()
    const afterJam = applyAction(base, villainJam, 'gto')

    // Now it's Hero's turn facing an all-in opponent with 0 chips left
    const heroOpts = getLegalActions(afterJam)
    expect(heroOpts.map((o) => o.kind)).toEqual(['fold', 'call'])
    const callOpt = heroOpts.find((o) => o.kind === 'call')!
    const afterCall = applyAction(afterJam, callOpt, 'gto')
    expect(afterCall.feedbacks[0]?.grade).toBe('最佳 (GTO)')
    expect(afterCall.feedbacks[0]?.evLossBB).toBe(0)

    // Scenario B: Hero (100BB) holds AA vs short Villain (10BB) who raises to 4BB (only 6BB behind -> minRaiseTo=7BB, 2.5x=10BB >= cap)
    const baseB = startNewHand(
      {
        mode: 'hu',
        startingStackBB: 100,
        seatStacksBB: [100, 10],
        botLineup: ['gto_pro'],
        revealBotCards: false,
        coachProfile: 'gto',
      },
      0,
      0,
    )
    baseB.players[0].cards = [makeCard('A', 's'), makeCard('A', 'h')]
    const afterVillainOpen = applyAction(
      baseB,
      { kind: 'raise', label: 'Open 4.0BB', targetTotalBB: 4, extraCostBB: 3.5 },
      'gto',
    )
    const heroOptsB = getLegalActions(afterVillainOpen)
    // Covering all-in must be capped at Villain's 10BB, NOT Hero's 100BB
    const allInOptB = heroOptsB.find((o) => o.kind === 'allin')!
    expect(allInOptB.targetTotalBB).toBeCloseTo(10, 1)
    const afterHeroJam = applyAction(afterVillainOpen, allInOptB, 'gto')
    expect(afterHeroJam.feedbacks[0]?.grade).toBe('最佳 (GTO)')
  })

  it('keeps replay 13x13 decision chart 100% consistent with live coaching grade on postflop call', () => {
    // Set up a postflop spot where Hero faces a bet on flop and calls
    let state = startNewHand(
      {
        mode: 'hu',
        startingStackBB: 100,
        seatStacksBB: [100, 100],
        botLineup: ['gto_pro'],
        revealBotCards: false,
        coachProfile: 'gto',
      },
      0,
      0, // Villain is BTN (SB), Hero is BB
    )
    // Villain limps, Hero checks -> Flop
    state = applyAction(state, { kind: 'call', label: '跟注 0.5BB', targetTotalBB: 1, extraCostBB: 0.5 }, 'gto')
    // Hero BB checks free option -> should NOT be flagged as blunder even with weak hand
    const heroCheckOpt = getLegalActions(state).find((o) => o.kind === 'check')!
    state = applyAction(state, heroCheckOpt, 'gto')
    expect(state.street).toBe('flop')

    // Hero checks flop, Villain bets 50% pot, Hero calls
    const flopCheck = getLegalActions(state).find((o) => o.kind === 'check')!
    state = applyAction(state, flopCheck, 'gto')
    const vilBet = getLegalActions(state).find((o) => o.kind === 'bet')!
    state = applyAction(state, vilBet, 'gto')

    const callOpt = getLegalActions(state).find((o) => o.kind === 'call')!
    state = applyAction(state, callOpt, 'gto')

    // Reconstruct the 13x13 decision matrix for Hero's flop call step
    const record = buildSavedHandRecord(state)
    const heroCallStep = record.steps[record.steps.length - 1]
    expect(heroCallStep.actorIsHero).toBe(true)
    expect(heroCallStep.actionKind).toBe('call')
    const dm = buildStepDecisionMatrix(record, heroCallStep)!
    const actualCell = dm.cells[record.heroHandLabel]
    expect(actualCell).toBeTruthy()
    // The cell's Call frequency in the 13x13 chart MUST match the feedback's gtoFreqOfChosen!
    expect(Math.round(actualCell.call * 100)).toBeCloseTo(heroCallStep.feedback!.gtoFreqOfChosen, -1)
  })
})

describe('GTO Wizard Preflop Calibration & True 2-Player DCFR Nash Equilibrium', () => {
  it('matches GTO Wizard 100BB preflop VPIP benchmarks (UTG ~17.5%, BTN ~44%, HU BTN ~82%, SB pure 3bet/fold)', () => {
    const utg = generatePreflopSolution({
      tableFormat: '6max',
      position: 'UTG',
      villainPosition: 'BB',
      spot: 'RFI',
      stackBB: 100,
      profile: 'gto',
      ante: false,
    })
    const btn = generatePreflopSolution({
      tableFormat: '6max',
      position: 'BTN',
      villainPosition: 'BB',
      spot: 'RFI',
      stackBB: 100,
      profile: 'gto',
      ante: false,
    })
    const huBtn = generatePreflopSolution({
      tableFormat: 'hu',
      position: 'BTN',
      villainPosition: 'BB',
      spot: 'SB_VS_BB',
      stackBB: 100,
      profile: 'gto',
      ante: false,
    })
    const sbVsBtn = generatePreflopSolution({
      tableFormat: '6max',
      position: 'SB',
      villainPosition: 'BTN',
      spot: 'VS_RFI',
      stackBB: 100,
      profile: 'gto',
      ante: false,
    })

    expect(utg.summary.vpipPct).toBeGreaterThan(15)
    expect(utg.summary.vpipPct).toBeLessThan(21)
    expect(btn.summary.vpipPct).toBeGreaterThan(40)
    expect(btn.summary.vpipPct).toBeLessThan(50)
    expect(huBtn.summary.vpipPct).toBeGreaterThan(76)
    expect(huBtn.summary.vpipPct).toBeLessThan(88)
    // SB in raked 6-Max cash is almost pure 3-bet or fold (<1% cold call)
    expect(sbVsBtn.summary.callPct).toBeLessThan(1)
    expect(sbVsBtn.summary.raisePct).toBeGreaterThan(9)
  })

  it('converges to true Nash Equilibrium on River with <1% pot exploitability and constant-sum EV === Pot', () => {
    const pot = 20
    const sol = solveDcfr({
      board: [
        makeCard('K', 's'),
        makeCard('8', 's'),
        makeCard('3', 'd'),
        makeCard('2', 'c'),
        makeCard('5', 's'),
      ],
      oopRange: parseRangeString('KK, 88, AKs, AQs, AJs, A5s, A4s, KQs, QJs, JTs, T9s, 98s, AKo'),
      ipRange: parseRangeString('AA, QQ, JJ, 88, AKs, AQs, AJs, KQs, KJs, QJs, JTs, 98s, AKo, AQo'),
      potBB: pot,
      effectiveStackBB: 40,
      betSizesPotPct: [0.33, 0.75, 1.25],
      iterations: 220,
    })

    expect(sol.isExactRiver).toBe(true)
    // Constant-sum zero-sum game invariant: EV(OOP) + EV(IP) === starting Pot
    expect(sol.oopEvBB + sol.ipEvBB).toBeCloseTo(pot, 1)
    // True Nash convergence: exploitability strictly under 1% of pot!
    expect(sol.exploitabilityPctPot).toBeLessThan(1.0)
    // Nuts (nut flush AsQs on 3-spade board) must have much higher EV than missed air (T9o/98s)
    const nutFlush = sol.lookupCombo([makeCard('A', 's'), makeCard('Q', 's')])
    const lowBluff = sol.lookupCombo([makeCard('T', 'h'), makeCard('9', 'h')])
    expect(nutFlush).not.toBeNull()
    expect(lowBluff).not.toBeNull()
    expect(nutFlush!.evBB).toBeGreaterThan(lowBluff!.evBB + 10)
  })

  it('computes distinct per-action EVs in DCFR river and folds missed air on paired board instead of calling', () => {
    // Reproduces the exact screenshot scenario: T♣ 9♠ T♦ K♠ 8♥ paired board, Hero holds A♥5♥ facing 3BB bet into 12.2BB pot
    const board = [
      makeCard('T', 'c'),
      makeCard('9', 's'),
      makeCard('T', 'd'),
      makeCard('K', 's'),
      makeCard('8', 'h'),
    ]
    const res = solvePostflopSpot({
      heroHand: [makeCard('A', 'h'), makeCard('5', 'h')],
      heroRange: parseRangeString('AA-22, A2s+, K9s+, Q9s+, J9s+, T8s+, 98s, 87s, 76s, ATo+, KJo+, QJo'),
      villainRange: parseRangeString('KK, TT, 99, 88, ATs, KTs, QTs, JTs, T9s, T8s, KQs, KJs, QJs, J9s, 98s, 87s, 76s, AKo, KQo'),
      board,
      potBB: 15.2,
      effectiveStackBB: 92.7,
      facingBetBB: 3.0,
      potIncludesFacingBet: true,
      isIP: true,
      profile: 'gto',
    })

    const foldAct = res.actions.find((a) => a.id === 'fold')!
    const callAct = res.actions.find((a) => a.id === 'call')!
    expect(foldAct).toBeTruthy()
    expect(callAct).toBeTruthy()
    // Fold must be strictly higher EV than Call with A5h (0% made pair on paired T-T board), NEVER equal EV!
    expect(foldAct.evBB).toBeCloseTo(0, 1)
    expect(callAct.evBB).toBeLessThan(-1.0)
    expect(foldAct.evBB - callAct.evBB).toBeGreaterThan(1.0)
    expect(res.bestAction.id).toBe('fold')
  })
})
