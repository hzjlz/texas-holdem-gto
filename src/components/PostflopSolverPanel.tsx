import React, { useMemo, useState } from 'react'
import { CardId, makeCard } from '../engine/cards'
import { solvePostflopSpot } from '../engine/postflopSolver'
import { STRATEGY_PROFILES, StrategyProfile } from '../engine/preflopGto'
import { PRESET_RANGES, parseRangeString } from '../engine/rangeParser'
import { CardBadge, CardPickerModal } from './CardPicker'
import { BrainCircuit, Plus, ShieldCheck, Target, TrendingUp } from 'lucide-react'

interface PostflopSolverPanelProps {
  defaultProfile: StrategyProfile
  defaultStackBB: number
}

export const PostflopSolverPanel: React.FC<PostflopSolverPanelProps> = ({
  defaultProfile,
  defaultStackBB,
}) => {
  const [heroCards, setHeroCards] = useState<CardId[]>([makeCard('A', 's'), makeCard('Q', 's')])
  const [board, setBoard] = useState<CardId[]>([
    makeCard('Q', 'h'),
    makeCard('8', 's'),
    makeCard('3', 's'),
  ])
  const [villainPreset, setVillainPreset] = useState<string>('bbDefend')
  const [villainRangeStr, setVillainRangeStr] = useState<string>(PRESET_RANGES.bbDefend.notation)
  const [potBB, setPotBB] = useState<number>(6.5)
  const [effectiveStackBB, setEffectiveStackBB] = useState<number>(Math.max(15, defaultStackBB - 3))
  const [facingBetBB, setFacingBetBB] = useState<number>(0)
  const [isIP, setIsIP] = useState<boolean>(true)
  const [profile, setProfile] = useState<StrategyProfile>(defaultProfile)
  const [pickerTarget, setPickerTarget] = useState<'hero' | 'board' | null>(null)

  const villainRange = useMemo(() => parseRangeString(villainRangeStr), [villainRangeStr])

  const solution = useMemo(() => {
    if (heroCards.length !== 2 || board.length < 3) return null
    return solvePostflopSpot({
      heroHand: [heroCards[0], heroCards[1]],
      villainRange,
      board,
      potBB,
      effectiveStackBB,
      facingBetBB,
      isIP,
      profile,
    })
  }, [heroCards, villainRange, board, potBB, effectiveStackBB, facingBetBB, isIP, profile])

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

  return (
    <div className="space-y-4">
      {/* Parameters Panel */}
      <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-lg lg:grid-cols-12">
        {/* Hero Cards & Board */}
        <div className="space-y-3 lg:col-span-5">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-400">
              <span>Hero 手牌</span>
              <button
                type="button"
                onClick={() => setPickerTarget('hero')}
                className="text-emerald-400 hover:underline"
              >
                修改手牌
              </button>
            </div>
            <div className="flex items-center gap-2">
              {heroCards.map((c) => (
                <CardBadge
                  key={c}
                  card={c}
                  onRemove={() => setHeroCards((prev) => prev.filter((x) => x !== c))}
                />
              ))}
              {heroCards.length < 2 && (
                <button
                  type="button"
                  onClick={() => setPickerTarget('hero')}
                  className="flex h-11 w-9 items-center justify-center rounded-lg border border-dashed border-slate-600 text-slate-400"
                >
                  <Plus className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-400">
              <span>公共牌 (Flop / Turn / River)</span>
              <button
                type="button"
                onClick={() => setPickerTarget('board')}
                className="text-amber-300 hover:underline"
              >
                修改公牌
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {board.map((c) => (
                <CardBadge
                  key={c}
                  card={c}
                  onRemove={() => setBoard((prev) => prev.filter((x) => x !== c))}
                />
              ))}
              {board.length < 5 && (
                <button
                  type="button"
                  onClick={() => setPickerTarget('board')}
                  className="flex h-11 w-9 items-center justify-center rounded-lg border border-dashed border-slate-600 text-slate-400"
                >
                  <Plus className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Pot, Stack, Facing Bet, Position */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:col-span-7">
          <label className="space-y-1">
            <span className="text-[11px] font-semibold text-slate-400">当前底池 (Pot BB)</span>
            <input
              type="number"
              min={1}
              step={0.5}
              value={potBB}
              onChange={(e) => setPotBB(Math.max(1, Number(e.target.value)))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white focus:border-emerald-400 focus:outline-none"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] font-semibold text-slate-400">有效后手筹码 (BB)</span>
            <input
              type="number"
              min={1}
              step={5}
              value={effectiveStackBB}
              onChange={(e) => setEffectiveStackBB(Math.max(1, Number(e.target.value)))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white focus:border-emerald-400 focus:outline-none"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] font-semibold text-slate-400">面对下注 (0=先行动)</span>
            <input
              type="number"
              min={0}
              step={0.5}
              value={facingBetBB}
              onChange={(e) => setFacingBetBB(Math.max(0, Number(e.target.value)))}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white focus:border-emerald-400 focus:outline-none"
            />
          </label>

          <div className="space-y-1">
            <span className="text-[11px] font-semibold text-slate-400">位置优势</span>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setIsIP(true)}
                className={`rounded-lg py-2 text-xs font-bold ${
                  isIP ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                }`}
              >
                IP 有位
              </button>
              <button
                type="button"
                onClick={() => setIsIP(false)}
                className={`rounded-lg py-2 text-xs font-bold ${
                  !isIP ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                }`}
              >
                OOP 无位
              </button>
            </div>
          </div>

          {/* Strategy & Villain Range */}
          <label className="col-span-2 space-y-1">
            <span className="text-[11px] font-semibold text-slate-400">策略模型 (Solver Profile)</span>
            <select
              value={profile}
              onChange={(e) => setProfile(e.target.value as StrategyProfile)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-200 focus:border-indigo-400 focus:outline-none"
            >
              {(Object.keys(STRATEGY_PROFILES) as StrategyProfile[]).map((k) => (
                <option key={k} value={k}>
                  {STRATEGY_PROFILES[k].name}
                </option>
              ))}
            </select>
          </label>

          <label className="col-span-2 space-y-1">
            <span className="text-[11px] font-semibold text-slate-400">对手预设范围</span>
            <select
              value={villainPreset}
              onChange={(e) => {
                setVillainPreset(e.target.value)
                setVillainRangeStr(PRESET_RANGES[e.target.value].notation)
              }}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-200 focus:border-rose-400 focus:outline-none"
            >
              {Object.entries(PRESET_RANGES).map(([k, p]) => (
                <option key={k} value={k}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Solver Results */}
      {!solution ? (
        <div className="rounded-2xl border border-dashed border-slate-700 bg-[#0e141f] p-10 text-center text-sm text-slate-400">
          请选择完整的 2 张 Hero 手牌与至少 3 张公共牌以启动翻后 CFR 求解器。
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Action Frequencies & EV Table */}
          <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-5 shadow-xl xl:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                <BrainCircuit className="h-4 w-4 text-indigo-400" />
                翻后 GTO 近似求解策略 (CFR Regret-Matching · {solution.cfrIterations} 轮迭代)
              </h3>
              <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
                {solution.heroHandStrengthBucket}
              </span>
            </div>

            <div className="mt-4 rounded-xl border border-indigo-500/25 bg-indigo-500/10 p-3.5 text-xs leading-relaxed text-indigo-100">
              {solution.strategicSummary}
            </div>

            <div className="mt-4 space-y-3">
              {solution.actions.map((act) => (
                <div
                  key={act.id}
                  className={`rounded-xl border p-3.5 transition ${
                    act.recommended
                      ? 'border-emerald-500/50 bg-emerald-500/5'
                      : 'border-slate-800 bg-slate-900/50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-white">{act.label}</span>
                      {act.recommended && (
                        <span className="rounded bg-emerald-500 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-950">
                          推荐主线
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-4 font-mono text-xs">
                      <span className="text-slate-400">
                        频率 <strong className="text-white">{act.frequency.toFixed(1)}%</strong>
                      </span>
                      <span
                        className={`font-bold ${
                          act.evBB >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        EV {act.evBB >= 0 ? '+' : ''}
                        {act.evBB.toFixed(2)} BB
                      </span>
                    </div>
                  </div>

                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        act.id.includes('fold')
                          ? 'bg-slate-500'
                          : act.id.includes('check') || act.id.includes('call')
                            ? 'bg-emerald-500'
                            : act.id.includes('allin') || act.id.includes('125')
                              ? 'bg-fuchsia-500'
                              : 'bg-rose-500'
                      }`}
                      style={{ width: `${act.frequency}%` }}
                    />
                  </div>

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span>{act.reasoning}</span>
                    {act.sizeBB > 0 && (
                      <span className="shrink-0 font-mono text-slate-300">
                        MDF {act.mdfPct.toFixed(0)}% · Alpha {act.alphaPct.toFixed(0)}% · 预估弃牌率{' '}
                        {act.foldEquityPct.toFixed(0)}%
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Mathematical Metrics Sidebar */}
          <div className="space-y-4 xl:col-span-4">
            <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-lg">
              <h4 className="flex items-center gap-1.5 text-sm font-bold text-white">
                <Target className="h-4 w-4 text-amber-400" />
                核心博弈论指标
              </h4>
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-slate-900 p-3 ring-1 ring-slate-800">
                  <div className="text-[11px] text-slate-400">对范围胜率</div>
                  <div className="mt-1 font-mono text-xl font-black text-emerald-400">
                    {solution.heroEquity.toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-xl bg-slate-900 p-3 ring-1 ring-slate-800">
                  <div className="text-[11px] text-slate-400">筹码底池比 SPR</div>
                  <div className="mt-1 font-mono text-xl font-black text-sky-400">
                    {solution.spr.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-900 p-3 ring-1 ring-slate-800">
                  <div className="text-[11px] text-slate-400">最小防守频率 MDF</div>
                  <div className="mt-1 font-mono text-xl font-black text-amber-300">
                    {solution.mdfPct.toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-xl bg-slate-900 p-3 ring-1 ring-slate-800">
                  <div className="text-[11px] text-slate-400">
                    {facingBetBB > 0 ? '底池赔率阈值' : 'Alpha 诈唬底线'}
                  </div>
                  <div className="mt-1 font-mono text-xl font-black text-rose-400">
                    {(facingBetBB > 0 ? solution.potOddsPct : solution.bestAction.alphaPct).toFixed(1)}%
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-lg">
              <h4 className="flex items-center gap-1.5 text-sm font-bold text-white">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                SPR 与牌面策略指南
              </h4>
              <div className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-300">
                <div className="rounded-lg bg-slate-900/90 p-2.5">
                  <div className="font-semibold text-sky-300">
                    <TrendingUp className="mr-1 inline h-3.5 w-3.5" />
                    SPR = {solution.spr.toFixed(2)}（
                    {solution.spr <= 3 ? '低 SPR 承诺区间' : solution.spr <= 8 ? '中 SPR 标准区间' : '高 SPR 深筹码区间'}
                    ）
                  </div>
                  <p className="mt-1 text-slate-400">
                    {solution.spr <= 3
                      ? '顶对好踢脚即具备全下承诺度，优先直接保护与套池，减少慢打。'
                      : solution.spr <= 8
                        ? '标准三街价值与半诈唬规划，强顶对以上通常打满两条街，两对+倾向打光。'
                        : '高 SPR 下单对容易面临反向隐含赔率，优先用两对/暗三/同花顺听牌建大池。'}
                  </p>
                </div>

                <div className="rounded-lg bg-slate-900/90 p-2.5">
                  <div className="font-semibold text-amber-300">
                    牌面质地：{solution.boardTexture.wetnessLabel}
                  </div>
                  <p className="mt-1 text-slate-400">{solution.boardTexture.summary}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <CardPickerModal
        open={pickerTarget !== null}
        title={pickerTarget === 'hero' ? '选择 Hero 手牌 (2张)' : '选择公共牌 (3~5张)'}
        usedCards={[...heroCards, ...board]}
        selectedCards={pickerTarget === 'hero' ? heroCards : board}
        maxSelect={pickerTarget === 'hero' ? 2 : 5}
        onToggleCard={toggleCard}
        onClose={() => setPickerTarget(null)}
      />
    </div>
  )
}
