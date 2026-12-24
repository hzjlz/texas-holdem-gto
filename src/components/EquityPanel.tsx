import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CardId, Combo, makeCard } from '../engine/cards'
import { EquityResult, calculateEquity } from '../engine/equity'
import { HAND_CATEGORY_SHORT, analyzeBoardTexture } from '../engine/evaluator'
import {
  PRESET_RANGES,
  WeightedRange,
  exportRangeString,
  parseRangeString,
  rangeStats,
} from '../engine/rangeParser'
import { CardBadge, CardPickerModal } from './CardPicker'
import { Cpu, Flame, Plus, RefreshCw, Shuffle, Sparkles, Trash2 } from 'lucide-react'

interface EquityPanelProps {
  externalHeroRange?: { range: WeightedRange; label: string; nonce: number } | null
  externalVillainRange?: { range: WeightedRange; label: string; nonce: number } | null
}

type SideMode = 'hand' | 'range'

export const EquityPanel: React.FC<EquityPanelProps> = ({
  externalHeroRange,
  externalVillainRange,
}) => {
  const [heroMode, setHeroMode] = useState<SideMode>('hand')
  const [villainMode, setVillainMode] = useState<SideMode>('range')

  const [heroCards, setHeroCards] = useState<CardId[]>([makeCard('A', 's'), makeCard('K', 's')])
  const [villainCards, setVillainCards] = useState<CardId[]>([makeCard('Q', 'h'), makeCard('Q', 'd')])
  const [board, setBoard] = useState<CardId[]>([
    makeCard('J', 's'),
    makeCard('T', 's'),
    makeCard('4', 'c'),
  ])

  const [heroRangeStr, setHeroRangeStr] = useState<string>(PRESET_RANGES.top12.notation)
  const [villainRangeStr, setVillainRangeStr] = useState<string>(PRESET_RANGES.top22.notation)
  const [heroRangeLabel, setHeroRangeLabel] = useState<string>('自定义范围')
  const [villainRangeLabel, setVillainRangeLabel] = useState<string>('CO 22% 标准范围')

  const [iterations, setIterations] = useState<number>(20000)
  const [loading, setLoading] = useState<boolean>(false)
  const [result, setResult] = useState<EquityResult | null>(null)
  const [pickerTarget, setPickerTarget] = useState<'hero' | 'villain' | 'board' | null>(null)

  const workerRef = useRef<Worker | null>(null)
  const reqIdRef = useRef<number>(0)

  // Sync incoming GTO ranges from PreflopStudio
  useEffect(() => {
    if (externalHeroRange) {
      setHeroMode('range')
      setHeroRangeStr(exportRangeString(externalHeroRange.range))
      setHeroRangeLabel(externalHeroRange.label)
    }
  }, [externalHeroRange])

  useEffect(() => {
    if (externalVillainRange) {
      setVillainMode('range')
      setVillainRangeStr(exportRangeString(externalVillainRange.range))
      setVillainRangeLabel(externalVillainRange.label)
    }
  }, [externalVillainRange])

  // Initialize Web Worker for smooth non-blocking equity calculations
  useEffect(() => {
    try {
      const worker = new Worker(new URL('../engine/equityWorker.ts', import.meta.url), {
        type: 'module',
      })
      worker.onmessage = (ev: MessageEvent<{ id: number; result: EquityResult }>) => {
        if (ev.data.id === reqIdRef.current) {
          setResult(ev.data.result)
          setLoading(false)
        }
      }
      workerRef.current = worker
      return () => {
        worker.terminate()
        workerRef.current = null
      }
    } catch {
      workerRef.current = null
    }
  }, [])

  const heroRange = useMemo(() => parseRangeString(heroRangeStr), [heroRangeStr])
  const villainRange = useMemo(() => parseRangeString(villainRangeStr), [villainRangeStr])
  const heroRangeMeta = useMemo(() => rangeStats(heroRange), [heroRange])
  const villainRangeMeta = useMemo(() => rangeStats(villainRange), [villainRange])
  const texture = useMemo(() => analyzeBoardTexture(board), [board])

  const runEquity = () => {
    const heroHand: Combo | null =
      heroMode === 'hand' && heroCards.length === 2 ? [heroCards[0], heroCards[1]] : null
    const villainHand: Combo | null =
      villainMode === 'hand' && villainCards.length === 2
        ? [villainCards[0], villainCards[1]]
        : null

    if (heroMode === 'hand' && !heroHand) return
    if (villainMode === 'hand' && !villainHand) return

    const payload = {
      heroHand,
      heroRange: heroMode === 'range' ? heroRange : null,
      villainHand,
      villainRange: villainMode === 'range' ? villainRange : null,
      board,
      iterations,
    }

    const nextId = ++reqIdRef.current
    setLoading(true)

    if (workerRef.current) {
      workerRef.current.postMessage({ id: nextId, payload })
    } else {
      const res = calculateEquity(payload)
      setResult(res)
      setLoading(false)
    }
  }

  useEffect(() => {
    const timer = setTimeout(runEquity, 120)
    return () => clearTimeout(timer)
  }, [heroMode, villainMode, heroCards, villainCards, heroRangeStr, villainRangeStr, board, iterations])

  const usedCards = useMemo(() => {
    const all: CardId[] = [...board]
    if (heroMode === 'hand') all.push(...heroCards)
    if (villainMode === 'hand') all.push(...villainCards)
    return all
  }, [board, heroCards, villainCards, heroMode, villainMode])

  const togglePickerCard = (cid: CardId) => {
    if (pickerTarget === 'hero') {
      setHeroCards((prev) =>
        prev.includes(cid) ? prev.filter((x) => x !== cid) : prev.length < 2 ? [...prev, cid] : prev,
      )
    } else if (pickerTarget === 'villain') {
      setVillainCards((prev) =>
        prev.includes(cid) ? prev.filter((x) => x !== cid) : prev.length < 2 ? [...prev, cid] : prev,
      )
    } else if (pickerTarget === 'board') {
      setBoard((prev) =>
        prev.includes(cid) ? prev.filter((x) => x !== cid) : prev.length < 5 ? [...prev, cid] : prev,
      )
    }
  }

  const dealRandomBoard = (count: number) => {
    const dead = new Set<CardId>([
      ...(heroMode === 'hand' ? heroCards : []),
      ...(villainMode === 'hand' ? villainCards : []),
    ])
    const deck: CardId[] = []
    for (let c = 0; c < 52; c++) {
      if (!dead.has(c)) deck.push(c)
    }
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[deck[i], deck[j]] = [deck[j], deck[i]]
    }
    setBoard(deck.slice(0, count))
  }

  return (
    <div className="space-y-4">
      {/* Top Hero vs Villain Setup */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Hero Box */}
        <div className="rounded-2xl border border-emerald-500/30 bg-[#0e141f] p-4 shadow-lg lg:col-span-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-emerald-400">HERO（己方）</span>
            <div className="flex rounded-lg bg-slate-900 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setHeroMode('hand')}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  heroMode === 'hand' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
                }`}
              >
                具体手牌
              </button>
              <button
                type="button"
                onClick={() => setHeroMode('range')}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  heroMode === 'range' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400'
                }`}
              >
                手牌范围
              </button>
            </div>
          </div>

          {heroMode === 'hand' ? (
            <div className="mt-4 flex items-center gap-2.5">
              {heroCards.map((c) => (
                <CardBadge
                  key={c}
                  card={c}
                  size="lg"
                  onRemove={() => setHeroCards((prev) => prev.filter((x) => x !== c))}
                />
              ))}
              {heroCards.length < 2 && (
                <button
                  type="button"
                  onClick={() => setPickerTarget('hero')}
                  className="flex h-14 w-11 items-center justify-center rounded-lg border border-dashed border-slate-600 text-slate-400 hover:border-emerald-400 hover:text-emerald-300"
                >
                  <Plus className="h-5 w-5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setPickerTarget('hero')}
                className="ml-auto rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                选择手牌
              </button>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>{heroRangeLabel}</span>
                <span className="font-mono text-emerald-300">
                  {heroRangeMeta.percent.toFixed(1)}% ({Math.round(heroRangeMeta.combos)} combos)
                </span>
              </div>
              <textarea
                value={heroRangeStr}
                onChange={(e) => {
                  setHeroRangeStr(e.target.value)
                  setHeroRangeLabel('自定义范围')
                }}
                rows={2}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 font-mono text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
              />
              <div className="flex flex-wrap gap-1">
                {Object.entries(PRESET_RANGES).slice(0, 4).map(([k, p]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setHeroRangeStr(p.notation)
                      setHeroRangeLabel(p.name)
                    }}
                    className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
                  >
                    {p.name.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Community Board Box */}
        <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-lg lg:col-span-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-amber-300">公共牌 (Board · {board.length}/5)</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => dealRandomBoard(3)}
                className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700"
                title="随机发翻牌"
              >
                <Shuffle className="h-3 w-3" /> Flop
              </button>
              <button
                type="button"
                onClick={() => dealRandomBoard(5)}
                className="rounded-md bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700"
              >
                Runout
              </button>
              {board.length > 0 && (
                <button
                  type="button"
                  onClick={() => setBoard([])}
                  className="rounded-md bg-slate-800 p-1 text-slate-400 hover:text-rose-400"
                  title="清空公共牌"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {board.map((c) => (
              <CardBadge
                key={c}
                card={c}
                size="lg"
                onRemove={() => setBoard((prev) => prev.filter((x) => x !== c))}
              />
            ))}
            {board.length < 5 && (
              <button
                type="button"
                onClick={() => setPickerTarget('board')}
                className="flex h-14 w-11 items-center justify-center rounded-lg border border-dashed border-slate-600 text-slate-400 hover:border-amber-400 hover:text-amber-300"
              >
                <Plus className="h-5 w-5" />
              </button>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between rounded-lg bg-slate-900/90 px-2.5 py-1.5 text-[11px]">
            <span className="text-slate-400">
              质地: <strong className="text-amber-300">{texture.wetnessLabel}</strong>
            </span>
            <span className="text-slate-400">湿润度 {texture.wetness}/100</span>
          </div>
        </div>

        {/* Villain Box */}
        <div className="rounded-2xl border border-rose-500/30 bg-[#0e141f] p-4 shadow-lg lg:col-span-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-rose-400">VILLAIN（对手）</span>
            <div className="flex rounded-lg bg-slate-900 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setVillainMode('hand')}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  villainMode === 'hand' ? 'bg-rose-500 text-white' : 'text-slate-400'
                }`}
              >
                具体手牌
              </button>
              <button
                type="button"
                onClick={() => setVillainMode('range')}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  villainMode === 'range' ? 'bg-rose-500 text-white' : 'text-slate-400'
                }`}
              >
                手牌范围
              </button>
            </div>
          </div>

          {villainMode === 'hand' ? (
            <div className="mt-4 flex items-center gap-2.5">
              {villainCards.map((c) => (
                <CardBadge
                  key={c}
                  card={c}
                  size="lg"
                  onRemove={() => setVillainCards((prev) => prev.filter((x) => x !== c))}
                />
              ))}
              {villainCards.length < 2 && (
                <button
                  type="button"
                  onClick={() => setPickerTarget('villain')}
                  className="flex h-14 w-11 items-center justify-center rounded-lg border border-dashed border-slate-600 text-slate-400 hover:border-rose-400 hover:text-rose-300"
                >
                  <Plus className="h-5 w-5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setPickerTarget('villain')}
                className="ml-auto rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                选择手牌
              </button>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>{villainRangeLabel}</span>
                <span className="font-mono text-rose-300">
                  {villainRangeMeta.percent.toFixed(1)}% ({Math.round(villainRangeMeta.combos)} combos)
                </span>
              </div>
              <textarea
                value={villainRangeStr}
                onChange={(e) => {
                  setVillainRangeStr(e.target.value)
                  setVillainRangeLabel('自定义范围')
                }}
                rows={2}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 font-mono text-xs text-slate-200 focus:border-rose-400 focus:outline-none"
              />
              <div className="flex flex-wrap gap-1">
                {Object.entries(PRESET_RANGES).slice(1, 5).map(([k, p]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setVillainRangeStr(p.notation)
                      setVillainRangeLabel(p.name)
                    }}
                    className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
                  >
                    {p.name.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Equity Output Banner */}
      <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-5 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Cpu className={`h-4 w-4 ${loading ? 'animate-spin text-amber-400' : 'text-emerald-400'}`} />
            <h3 className="text-sm font-bold text-white">实时胜率与范围优势预测 (Web Worker)</h3>
            {result && (
              <span className="rounded-full bg-slate-800 px-2.5 py-0.5 font-mono text-[11px] text-slate-300">
                {result.exact ? '精确枚举' : '蒙特卡洛'} · {result.iterations.toLocaleString()} 次 ·{' '}
                {result.elapsedMs.toFixed(0)}ms
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={iterations}
              onChange={(e) => setIterations(Number(e.target.value))}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
            >
              <option value={10000}>10,000 次采样 (极速)</option>
              <option value={20000}>20,000 次采样 (标准)</option>
              <option value={50000}>50,000 次采样 (高精度)</option>
            </select>
            <button
              type="button"
              onClick={runEquity}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              重新计算
            </button>
          </div>
        </div>

        {result && (
          <div className="mt-5 space-y-5">
            {/* Dual Equity Bar */}
            <div>
              <div className="mb-2 flex items-end justify-between">
                <div>
                  <div className="text-xs text-slate-400">HERO 胜率 (Equity)</div>
                  <div className="font-mono text-3xl font-black text-emerald-400">
                    {result.heroEquity.toFixed(2)}%
                  </div>
                  <div className="text-[11px] text-slate-400">
                    净胜 {result.heroWin.toFixed(1)}% · 平局 {result.tie.toFixed(1)}%
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-[11px] text-slate-400">坚果优势 (≥顺子)</div>
                  <div className="mt-0.5 flex items-center gap-2 font-mono text-xs font-bold">
                    <span className="text-emerald-300">{result.heroNutShare.toFixed(1)}%</span>
                    <span className="text-slate-600">vs</span>
                    <span className="text-rose-300">{result.villainNutShare.toFixed(1)}%</span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-400">VILLAIN 胜率 (Equity)</div>
                  <div className="font-mono text-3xl font-black text-rose-400">
                    {result.villainEquity.toFixed(2)}%
                  </div>
                  <div className="text-[11px] text-slate-400">
                    净胜 {result.villainWin.toFixed(1)}% · 平局 {result.tie.toFixed(1)}%
                  </div>
                </div>
              </div>

              <div className="flex h-4 w-full overflow-hidden rounded-full bg-slate-800 p-0.5">
                <div
                  className="h-full rounded-l-full bg-gradient-to-r from-emerald-600 to-teal-400 transition-all duration-500"
                  style={{ width: `${result.heroEquity}%` }}
                />
                <div
                  className="h-full rounded-r-full bg-gradient-to-l from-rose-600 to-red-400 transition-all duration-500"
                  style={{ width: `${result.villainEquity}%` }}
                />
              </div>
            </div>

            {/* Hand Category Distribution */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-4 lg:col-span-8">
                <div className="mb-3 flex items-center justify-between text-xs font-semibold text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                    河牌成牌牌型分布对比 (Runout Hand Distribution)
                  </span>
                  <div className="flex items-center gap-3 text-[11px]">
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <span className="h-2 w-2 rounded-full bg-emerald-400" /> Hero
                    </span>
                    <span className="inline-flex items-center gap-1 text-rose-300">
                      <span className="h-2 w-2 rounded-full bg-rose-400" /> Villain
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  {HAND_CATEGORY_SHORT.map((name, catIdx) => {
                    const hPct = result.heroCategoryDist[catIdx] ?? 0
                    const vPct = result.villainCategoryDist[catIdx] ?? 0
                    return (
                      <div key={name} className="grid grid-cols-12 items-center gap-2 text-xs">
                        <span className="col-span-2 text-slate-300">{name}</span>
                        <div className="col-span-8 space-y-1">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                              className="h-full rounded-full bg-emerald-400/90 transition-all duration-300"
                              style={{ width: `${Math.min(100, hPct)}%` }}
                            />
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                              className="h-full rounded-full bg-rose-400/90 transition-all duration-300"
                              style={{ width: `${Math.min(100, vPct)}%` }}
                            />
                          </div>
                        </div>
                        <div className="col-span-2 text-right font-mono text-[11px]">
                          <span className="text-emerald-300">{hPct.toFixed(1)}%</span>
                          <span className="mx-0.5 text-slate-600">/</span>
                          <span className="text-rose-300">{vPct.toFixed(1)}%</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Board Texture Insights */}
              <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-4 lg:col-span-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                  <Flame className="h-3.5 w-3.5" />
                  牌面质地与范围评估
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-300">{texture.summary}</p>
                <div className="mt-3 space-y-2 text-xs">
                  <div className="flex justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                    <span className="text-slate-400">当前街次</span>
                    <span className="font-mono font-semibold uppercase text-slate-200">
                      {texture.street}
                    </span>
                  </div>
                  <div className="flex justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                    <span className="text-slate-400">连张顺听指数</span>
                    <span className="font-mono font-semibold text-amber-300">
                      {texture.connectedness}/100
                    </span>
                  </div>
                  <div className="flex justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                    <span className="text-slate-400">范围优势归属</span>
                    <span
                      className={`font-semibold ${
                        result.heroEquity > 52
                          ? 'text-emerald-400'
                          : result.heroEquity < 48
                            ? 'text-rose-400'
                            : 'text-slate-300'
                      }`}
                    >
                      {result.heroEquity > 52
                        ? 'Hero 占优'
                        : result.heroEquity < 48
                          ? 'Villain 占优'
                          : '基本均衡'}
                    </span>
                  </div>
                  <div className="flex justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                    <span className="text-slate-400">同花听牌可能</span>
                    <span className="font-semibold text-slate-200">
                      {texture.monotone ? '单花色成花面' : texture.twoTone ? '存在双花听牌' : '彩虹安全面'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <CardPickerModal
        open={pickerTarget !== null}
        title={
          pickerTarget === 'hero'
            ? '选择 Hero 手牌 (2张)'
            : pickerTarget === 'villain'
              ? '选择 Villain 手牌 (2张)'
              : '选择公共牌 (3~5张)'
        }
        usedCards={usedCards}
        selectedCards={
          pickerTarget === 'hero'
            ? heroCards
            : pickerTarget === 'villain'
              ? villainCards
              : board
        }
        maxSelect={pickerTarget === 'board' ? 5 : 2}
        onToggleCard={togglePickerCard}
        onClose={() => setPickerTarget(null)}
      />
    </div>
  )
}
