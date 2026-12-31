import React, { useMemo, useState } from 'react'
import { CardId, MATRIX_HANDS, makeCard } from '../engine/cards'
import { solveDcfr } from '../engine/dcfrSolver'
import { solvePostflopSpot } from '../engine/postflopSolver'
import { STRATEGY_PROFILES, StrategyProfile } from '../engine/preflopGto'
import { PRESET_RANGES, parseRangeString } from '../engine/rangeParser'
import { CardBadge, CardPickerModal } from './CardPicker'
import { BrainCircuit, CheckCircle2, Grid3X3, Plus, ShieldCheck, Sparkles, Target } from 'lucide-react'

interface PostflopSolverPanelProps {
  defaultProfile: StrategyProfile
  defaultStackBB: number
}

const ACTION_COLORS = [
  'bg-emerald-500', // Check / Call
  'bg-sky-500', // Small Bet
  'bg-rose-500', // Medium/Big Bet / Raise
  'bg-fuchsia-500', // Overbet / All-in
  'bg-amber-500',
]

function actionColorForKind(kind: string, idx: number): string {
  if (kind === 'fold') return 'bg-slate-600'
  if (kind === 'check' || kind === 'call') return 'bg-emerald-500'
  if (kind === 'allin') return 'bg-fuchsia-500'
  if (kind === 'raise') return 'bg-rose-500'
  return ACTION_COLORS[idx % ACTION_COLORS.length]
}

export const PostflopSolverPanel: React.FC<PostflopSolverPanelProps> = ({
  defaultProfile,
  defaultStackBB,
}) => {
  const [solverMode, setSolverMode] = useState<'nash' | 'single'>('nash')

  // True 2-Player DCFR Nash Solver state (default: classic River Flush/Blocker spot!)
  const [board, setBoard] = useState<CardId[]>([
    makeCard('K', 's'),
    makeCard('8', 's'),
    makeCard('3', 'd'),
    makeCard('2', 'c'),
    makeCard('5', 's'),
  ])
  const [oopRangeStr, setOopRangeStr] = useState<string>(
    'KK, 88, 33, AKs, AQs, AJs, ATs, A5s, A4s, KQs, KJs, QJs, JTs, T9s, 98s, AKo, KQo',
  )
  const [ipRangeStr, setIpRangeStr] = useState<string>(
    'AA-JJ, 88, AKs, AQs, AJs, ATs, A5s, KQs, KJs, KTs, QJs, JTs, 98s, AKo, AQo, KQo',
  )
  const [potBB, setPotBB] = useState<number>(18)
  const [effectiveStackBB, setEffectiveStackBB] = useState<number>(Math.min(60, defaultStackBB))
  const [facingBetBB, setFacingBetBB] = useState<number>(0)
  const [actingPlayer, setActingPlayer] = useState<0 | 1>(0)
  const [dcfrIters, setDcfrIters] = useState<number>(220)
  const [selectedCell, setSelectedCell] = useState<string>('A5s')

  // Single-hand quick advisor state
  const [heroCards, setHeroCards] = useState<CardId[]>([makeCard('A', 's'), makeCard('5', 'h')])
  const [isIP, setIsIP] = useState<boolean>(false)
  const [profile, setProfile] = useState<StrategyProfile>(defaultProfile)
  const [pickerTarget, setPickerTarget] = useState<'hero' | 'board' | null>(null)

  const oopRange = useMemo(() => parseRangeString(oopRangeStr), [oopRangeStr])
  const ipRange = useMemo(() => parseRangeString(ipRangeStr), [ipRangeStr])

  const dcfrSolution = useMemo(() => {
    if (solverMode !== 'nash' || board.length < 3) return null
    return solveDcfr({
      board,
      oopRange,
      ipRange,
      potBB,
      effectiveStackBB,
      facingBetBB,
      actingPlayer,
      betSizesPotPct: [0.33, 0.75, 1.25],
      iterations: dcfrIters,
      maxCombosPerSide: board.length === 5 ? 400 : 180,
    })
  }, [solverMode, board, oopRange, ipRange, potBB, effectiveStackBB, facingBetBB, actingPlayer, dcfrIters])

  const singleSolution = useMemo(() => {
    if (solverMode !== 'single' || heroCards.length !== 2 || board.length < 3) return null
    return solvePostflopSpot({
      heroHand: [heroCards[0], heroCards[1]],
      heroRange: isIP ? ipRange : oopRange,
      villainRange: isIP ? oopRange : ipRange,
      board,
      potBB,
      effectiveStackBB,
      facingBetBB,
      isIP,
      profile,
    })
  }, [solverMode, heroCards, ipRange, oopRange, board, potBB, effectiveStackBB, facingBetBB, isIP, profile])

  const toggleCard = (cid: CardId) => {
    if (pickerTarget === 'hero') {
      setHeroCards((prev) =>
        prev.includes(cid) ? prev.filter((x) => x !== cid) : prev.length < 2 ? [...prev, cid] : prev,
      )
    } else if (pickerTarget === 'board') {
      setBoard((prev) =>
        prev.includes(cid) ? prev.filter((x) => x !== cid) : prev.length < 5 ? [...prev, cid] : prev,
      )
    }
  }

  const selectedCellCombos = useMemo(() => {
    if (!dcfrSolution) return []
    return dcfrSolution.comboStrategies.filter((c) => c.label === selectedCell)
  }, [dcfrSolution, selectedCell])

  return (
    <div className="space-y-4">
      {/* Mode Switch Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-lg">
        <div className="flex items-center gap-2">
          <div className="flex rounded-xl bg-slate-900 p-1 ring-1 ring-slate-800">
            <button
              type="button"
              onClick={() => setSolverMode('nash')}
              className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                solverMode === 'nash'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Grid3X3 className="h-3.5 w-3.5" /> 真·双人零和 DCFR 纳什均衡求解器
            </button>
            <button
              type="button"
              onClick={() => setSolverMode('single')}
              className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                solverMode === 'single'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <BrainCircuit className="h-3.5 w-3.5" /> 单手牌快速 EV 评估
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400">公共牌 ({board.length}/5):</span>
          <div className="flex items-center gap-1">
            {board.map((c) => (
              <CardBadge
                key={c}
                card={c}
                size="sm"
                onRemove={() => setBoard((prev) => prev.filter((x) => x !== c))}
              />
            ))}
            {board.length < 5 && (
              <button
                type="button"
                onClick={() => setPickerTarget('board')}
                className="flex h-8 w-7 items-center justify-center rounded-md border border-dashed border-slate-600 text-slate-400 hover:border-amber-400"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setPickerTarget('board')}
            className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-amber-300 hover:bg-slate-700"
          >
            修改公牌
          </button>
        </div>
      </div>

      {/* Shared Parameter Grid */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-lg lg:grid-cols-12">
        <div className="space-y-1 lg:col-span-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-400">
            <span>OOP 范围 (先行动方)</span>
            <button
              type="button"
              onClick={() => setOopRangeStr(PRESET_RANGES.top12.notation)}
              className="text-[10px] text-slate-400 hover:text-white"
            >
              套用 Top12%
            </button>
          </div>
          <textarea
            value={oopRangeStr}
            onChange={(e) => setOopRangeStr(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 font-mono text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
          />
        </div>

        <div className="space-y-1 lg:col-span-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-rose-400">
            <span>IP 范围 (后位方)</span>
            <button
              type="button"
              onClick={() => setIpRangeStr(PRESET_RANGES.top22.notation)}
              className="text-[10px] text-slate-400 hover:text-white"
            >
              套用 CO22%
            </button>
          </div>
          <textarea
            value={ipRangeStr}
            onChange={(e) => setIpRangeStr(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 font-mono text-xs text-slate-200 focus:border-rose-400 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:col-span-4">
          <label className="space-y-1">
            <span className="text-[10px] font-semibold text-slate-400">底池 Pot (BB)</span>
            <input
              type="number"
              min={1}
              value={potBB}
              onChange={(e) => setPotBB(Math.max(1, Number(e.target.value)))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-semibold text-slate-400">有效筹码 (BB)</span>
            <input
              type="number"
              min={1}
              value={effectiveStackBB}
              onChange={(e) => setEffectiveStackBB(Math.max(1, Number(e.target.value)))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-semibold text-slate-400">面对下注 (0=先手)</span>
            <input
              type="number"
              min={0}
              value={facingBetBB}
              onChange={(e) => setFacingBetBB(Math.max(0, Number(e.target.value)))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white"
            />
          </label>
          {solverMode === 'nash' ? (
            <label className="space-y-1">
              <span className="text-[10px] font-semibold text-slate-400">DCFR 迭代</span>
              <select
                value={dcfrIters}
                onChange={(e) => setDcfrIters(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs text-emerald-300"
              >
                <option value={120}>120 轮 (极速)</option>
                <option value={220}>220 轮 (标准)</option>
                <option value={400}>400 轮 (高精度)</option>
              </select>
            </label>
          ) : (
            <label className="space-y-1">
              <span className="text-[10px] font-semibold text-slate-400">策略模型</span>
              <select
                value={profile}
                onChange={(e) => setProfile(e.target.value as StrategyProfile)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-indigo-300"
              >
                {(Object.keys(STRATEGY_PROFILES) as StrategyProfile[]).map((k) => (
                  <option key={k} value={k}>
                    {STRATEGY_PROFILES[k].name.split(' ')[0]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      {/* MODE 1: TRUE 2-PLAYER ZERO-SUM DCFR NASH EQUILIBRIUM SOLVER */}
      {solverMode === 'nash' && dcfrSolution && (
        <div className="space-y-4">
          {/* Convergence Proof Banner */}
          <div className="grid grid-cols-2 gap-3 rounded-2xl border border-emerald-500/35 bg-[#0e141f] p-4 shadow-xl sm:grid-cols-5">
            <div>
              <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {dcfrSolution.isExactRiver ? '精确河牌纳什解' : '分层抽样双人 DCFR'}
              </div>
              <div className="mt-1 font-mono text-lg font-black text-white">
                {dcfrSolution.exploitabilityPctPot.toFixed(2)}% Pot
              </div>
              <div className="text-[10px] text-slate-400">可剥削度 (Nash Distance)</div>
            </div>

            <div>
              <div className="text-[11px] text-slate-400">OOP 均衡 EV</div>
              <div className="mt-1 font-mono text-lg font-black text-emerald-300">
                {dcfrSolution.oopEvBB.toFixed(2)} BB
              </div>
              <div className="text-[10px] text-slate-500">{dcfrSolution.oopComboCount} 精确组合</div>
            </div>

            <div>
              <div className="text-[11px] text-slate-400">IP 均衡 EV</div>
              <div className="mt-1 font-mono text-lg font-black text-rose-300">
                {dcfrSolution.ipEvBB.toFixed(2)} BB
              </div>
              <div className="text-[10px] text-slate-500">{dcfrSolution.ipComboCount} 精确组合</div>
            </div>

            <div>
              <div className="text-[11px] text-slate-400">零和守恒检验</div>
              <div className="mt-1 font-mono text-lg font-black text-sky-300">
                {(dcfrSolution.oopEvBB + dcfrSolution.ipEvBB).toFixed(2)} BB
              </div>
              <div className="text-[10px] text-slate-500">EV(OOP)+EV(IP) === Pot</div>
            </div>

            <div className="flex flex-col justify-between">
              <div className="text-[11px] text-slate-400">求解耗时</div>
              <div className="font-mono text-lg font-black text-amber-300">
                {dcfrSolution.elapsedMs.toFixed(0)} ms
              </div>
              {facingBetBB > 0 && (
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setActingPlayer(0)}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      actingPlayer === 0 ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    OOP应对
                  </button>
                  <button
                    type="button"
                    onClick={() => setActingPlayer(1)}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      actingPlayer === 1 ? 'bg-rose-500 text-white' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    IP应对
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Aggregate Root Strategy Bar */}
          <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-lg">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-white">
                {dcfrSolution.rootPlayer === 0 ? 'OOP' : 'IP'} 根节点均衡策略分布（精确 52 张牌花色阻断）
              </span>
              <div className="flex flex-wrap gap-3">
                {dcfrSolution.rootActions.map((act, idx) => (
                  <span key={act.id} className="inline-flex items-center gap-1.5 text-slate-200">
                    <span className={`h-2.5 w-2.5 rounded-sm ${actionColorForKind(act.kind, idx)}`} />
                    {act.label}:{' '}
                    <strong className="font-mono">{dcfrSolution.aggregateFreqs[idx]?.toFixed(1)}%</strong>
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-2.5 flex h-3.5 w-full overflow-hidden rounded-full bg-slate-800">
              {dcfrSolution.rootActions.map((act, idx) => {
                const w = dcfrSolution.aggregateFreqs[idx] ?? 0
                if (w <= 0.2) return null
                return (
                  <div
                    key={act.id}
                    style={{ width: `${w}%` }}
                    className={`h-full ${actionColorForKind(act.kind, idx)}`}
                    title={`${act.label}: ${w.toFixed(1)}%`}
                  />
                )
              })}
            </div>
          </div>

          {/* 13x13 Strategy Matrix + Suit-Specific Blocker Combo Inspector */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            {/* 13x13 Matrix */}
            <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-xl xl:col-span-7">
              <div className="mb-2.5 flex items-center justify-between text-xs">
                <span className="font-bold text-white">
                  13×13 均衡策略矩阵（点击任意格查看不同花色阻断的精确组合策略）
                </span>
                <span className="text-slate-400">当前选中: <strong className="text-amber-300">{selectedCell}</strong></span>
              </div>
              <div className="grid grid-cols-13 gap-[3px] rounded-xl border border-slate-800 bg-[#0b111b] p-2">
                {MATRIX_HANDS.flat().map((cell) => {
                  const st = dcfrSolution.matrix169[cell.label]
                  const inRange = Boolean(st && st.weight > 0.01)
                  const isSel = selectedCell === cell.label
                  return (
                    <button
                      key={cell.label}
                      type="button"
                      onClick={() => setSelectedCell(cell.label)}
                      className={`relative aspect-square overflow-hidden rounded-[4px] border bg-[#101723] transition hover:z-10 hover:scale-105 ${
                        isSel
                          ? 'z-10 border-amber-300 ring-2 ring-amber-300'
                          : inRange
                            ? 'border-slate-700/80'
                            : 'border-slate-900 opacity-30'
                      }`}
                    >
                      {inRange && st && (
                        <div className="absolute inset-0 flex h-full w-full">
                          {dcfrSolution.rootActions.map((act, idx) => {
                            const pct = (st.probs[idx] ?? 0) * 100
                            if (pct <= 0.5) return null
                            return (
                              <div
                                key={act.id}
                                style={{ width: `${pct}%` }}
                                className={`h-full ${actionColorForKind(act.kind, idx)}`}
                              />
                            )
                          })}
                        </div>
                      )}
                      <div className="relative z-[1] flex h-full w-full items-center justify-center bg-black/15">
                        <span
                          className={`text-[9px] sm:text-[10px] font-bold drop-shadow ${
                            inRange ? 'text-white' : 'text-slate-600'
                          }`}
                        >
                          {cell.label}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Suit-Specific Blocker Combo Breakdown */}
            <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-xl xl:col-span-5">
              <div className="flex items-center justify-between">
                <h4 className="flex items-center gap-1.5 text-sm font-bold text-white">
                  <Sparkles className="h-4 w-4 text-amber-400" />
                  花色阻断组合拆解 · {selectedCell}
                </h4>
                <span className="text-[11px] text-slate-400">
                  {selectedCellCombos.length} 个具体组合
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                真正纳什均衡会自动区分不同花色（如单花面带 <code className="text-amber-300">♠</code> 阻断坚果同花 vs 无阻断花色）并给出截然不同的诈唬/价值频率。
              </p>

              <div className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-1">
                {selectedCellCombos.length === 0 ? (
                  <div className="rounded-xl bg-slate-900/70 p-6 text-center text-xs text-slate-500">
                    {selectedCell} 不在当前行动方范围内（或被公共牌死牌完全阻断）。请点击左侧高亮的起手牌格子查看。
                  </div>
                ) : (
                  selectedCellCombos.map((row) => (
                    <div
                      key={row.comboStr}
                      className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-sm font-black text-white">
                          {row.comboStr}
                        </span>
                        <span className="font-mono text-xs font-bold text-emerald-300">
                          EV {row.evBB >= 0 ? '+' : ''}
                          {row.evBB.toFixed(2)} BB
                        </span>
                      </div>
                      <div className="mt-1.5 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                        {dcfrSolution.rootActions.map((act, idx) => {
                          const p = (row.probs[idx] ?? 0) * 100
                          if (p <= 0.5) return null
                          return (
                            <div
                              key={act.id}
                              style={{ width: `${p}%` }}
                              className={`h-full ${actionColorForKind(act.kind, idx)}`}
                              title={`${act.label}: ${p.toFixed(1)}%`}
                            />
                          )
                        })}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-2 text-[10px] text-slate-300">
                        {dcfrSolution.rootActions.map((act, idx) => {
                          const p = (row.probs[idx] ?? 0) * 100
                          if (p < 1) return null
                          return (
                            <span key={act.id} className="font-mono">
                              {act.label.split(' ')[0]} <strong>{p.toFixed(0)}%</strong>
                            </span>
                          )
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODE 2: SINGLE-HAND QUICK ADVISOR */}
      {solverMode === 'single' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-800 bg-[#0e141f] p-4">
            <span className="text-xs font-bold text-slate-300">Hero 手牌:</span>
            {heroCards.map((c) => (
              <CardBadge
                key={c}
                card={c}
                onRemove={() => setHeroCards((prev) => prev.filter((x) => x !== c))}
              />
            ))}
            <button
              type="button"
              onClick={() => setPickerTarget('hero')}
              className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-slate-700"
            >
              修改手牌
            </button>
            <div className="ml-auto flex gap-1">
              <button
                type="button"
                onClick={() => setIsIP(false)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                  !isIP ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                }`}
              >
                OOP 无位
              </button>
              <button
                type="button"
                onClick={() => setIsIP(true)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                  isIP ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                }`}
              >
                IP 有位
              </button>
            </div>
          </div>

          {singleSolution && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
              <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-5 shadow-xl xl:col-span-8">
                <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-3.5 text-xs leading-relaxed text-indigo-100">
                  {singleSolution.strategicSummary}
                </div>
                <div className="mt-4 space-y-3">
                  {singleSolution.actions.map((act) => (
                    <div
                      key={act.id}
                      className={`rounded-xl border p-3.5 ${
                        act.recommended
                          ? 'border-emerald-500/50 bg-emerald-500/5'
                          : 'border-slate-800 bg-slate-900/50'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-white">{act.label}</span>
                        <span className="font-mono text-slate-200">
                          频率 <strong>{act.frequency.toFixed(1)}%</strong> · EV{' '}
                          <strong className={act.evBB >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                            {act.evBB >= 0 ? '+' : ''}
                            {act.evBB.toFixed(2)} BB
                          </strong>
                        </span>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${act.frequency}%` }}
                        />
                      </div>
                      <div className="mt-1.5 text-[11px] text-slate-400">{act.reasoning}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-lg xl:col-span-4">
                <h4 className="flex items-center gap-1.5 text-sm font-bold text-white">
                  <Target className="h-4 w-4 text-amber-400" />
                  核心博弈指标
                </h4>
                <div className="mt-3 grid grid-cols-2 gap-2 text-center font-mono">
                  <div className="rounded-xl bg-slate-900 p-3">
                    <div className="text-[10px] text-slate-400">手牌胜率</div>
                    <div className="text-lg font-black text-emerald-400">
                      {singleSolution.heroEquity.toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-900 p-3">
                    <div className="text-[10px] text-slate-400">SPR</div>
                    <div className="text-lg font-black text-sky-400">{singleSolution.spr.toFixed(2)}</div>
                  </div>
                  <div className="rounded-xl bg-slate-900 p-3">
                    <div className="text-[10px] text-slate-400">MDF</div>
                    <div className="text-lg font-black text-amber-300">
                      {singleSolution.mdfPct.toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-900 p-3">
                    <div className="text-[10px] text-slate-400">可剥削度</div>
                    <div className="text-lg font-black text-indigo-300">
                      {singleSolution.exploitabilityPctPot !== undefined
                        ? `${singleSolution.exploitabilityPctPot.toFixed(2)}%`
                        : 'QRE'}
                    </div>
                  </div>
                </div>
                <div className="mt-3 rounded-lg bg-slate-900/80 p-2.5 text-xs text-slate-400">
                  <ShieldCheck className="mr-1 inline h-3.5 w-3.5 text-emerald-400" />
                  {singleSolution.boardTexture.summary}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <CardPickerModal
        open={pickerTarget !== null}
        title={pickerTarget === 'hero' ? '选择 Hero 手牌 (2张)' : '选择公共牌 (3~5张)'}
        usedCards={solverMode === 'single' ? [...heroCards, ...board] : board}
        selectedCards={pickerTarget === 'hero' ? heroCards : board}
        maxSelect={pickerTarget === 'hero' ? 2 : 5}
        onToggleCard={toggleCard}
        onClose={() => setPickerTarget(null)}
      />
    </div>
  )
}
