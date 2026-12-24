import React, { useMemo, useState } from 'react'
import { HAND_MAP } from '../engine/cards'
import {
  PreflopConfig,
  PreflopSolution,
  STACK_DEPTHS,
  STRATEGY_PROFILES,
  SpotType,
  StrategyProfile,
  TABLE_POSITIONS,
  TableFormat,
} from '../engine/preflopGto'
import {
  PRESET_RANGES,
  WeightedRange,
  createEmptyRange,
  exportRangeString,
  parseRangeString,
  rangeStats,
} from '../engine/rangeParser'
import { RangeMatrix } from './RangeMatrix'
import {
  ArrowRightLeft,
  Copy,
  Check,
  Eraser,
  Layers,
  Sparkles,
  SlidersHorizontal,
} from 'lucide-react'

interface PreflopStudioProps {
  config: PreflopConfig
  solution: PreflopSolution
  onChangeConfig: (next: PreflopConfig) => void
  onSendRangeToEquity: (range: WeightedRange, target: 'hero' | 'villain', label: string) => void
}

const SPOTS: { id: SpotType; label: string; desc: string }[] = [
  { id: 'RFI', label: 'RFI 率先加注', desc: '无人入池率先开池' },
  { id: 'VS_RFI', label: 'vs RFI 防守/3-Bet', desc: '面对对手率先加注' },
  { id: 'VS_3BET', label: 'vs 3-Bet 应对', desc: '开池后遭遇再加注' },
  { id: 'VS_4BET', label: 'vs 4-Bet 应对', desc: '3-Bet 后遭遇 4-Bet' },
  { id: 'SB_VS_BB', label: 'SB vs BB 盲注战', desc: '小盲对大盲混合策略' },
]

export const PreflopStudio: React.FC<PreflopStudioProps> = ({
  config,
  solution,
  onChangeConfig,
  onSendRangeToEquity,
}) => {
  const [matrixMode, setMatrixMode] = useState<'gto' | 'editor'>('gto')
  const [selectedHand, setSelectedHand] = useState<string | null>('AKs')
  const [hoveredHand, setHoveredHand] = useState<string | null>(null)
  const [customRange, setCustomRange] = useState<WeightedRange>(() =>
    parseRangeString(PRESET_RANGES.top22.notation),
  )
  const [paintWeight, setPaintWeight] = useState<number>(1)
  const [rangeText, setRangeText] = useState<string>(PRESET_RANGES.top22.notation)
  const [copied, setCopied] = useState(false)

  const positions = TABLE_POSITIONS[config.tableFormat]
  const activeHand = hoveredHand ?? selectedHand ?? 'AKs'
  const activeCell = HAND_MAP[activeHand]
  const activeFreq = solution.matrix[activeHand]

  const customStats = useMemo(() => rangeStats(customRange), [customRange])

  const gtoPlayRange = useMemo(() => {
    const out = createEmptyRange()
    for (const [label, f] of Object.entries(solution.matrix)) {
      out[label] = Math.min(1, f.allin + f.raise + f.call)
    }
    return out
  }, [solution.matrix])

  const gtoRaiseRange = useMemo(() => {
    const out = createEmptyRange()
    for (const [label, f] of Object.entries(solution.matrix)) {
      out[label] = Math.min(1, f.allin + f.raise)
    }
    return out
  }, [solution.matrix])

  const handleFormatChange = (tableFormat: TableFormat) => {
    const posList = TABLE_POSITIONS[tableFormat]
    const nextPos = posList.includes(config.position) ? config.position : posList[0]
    const nextVil = posList.includes(config.villainPosition)
      ? config.villainPosition
      : posList[posList.length - 1]
    onChangeConfig({ ...config, tableFormat, position: nextPos, villainPosition: nextVil })
  }

  const handlePaint = (label: string, weight: number) => {
    setCustomRange((prev) => {
      const next = { ...prev, [label]: weight }
      setRangeText(exportRangeString(next))
      return next
    })
  }

  const handleImportText = () => {
    const parsed = parseRangeString(rangeText)
    setCustomRange(parsed)
    setRangeText(exportRangeString(parsed))
  }

  const handleCopyRange = (range: WeightedRange) => {
    const text = exportRangeString(range)
    navigator.clipboard?.writeText(text).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1400)
  }

  return (
    <div className="space-y-4">
      {/* Control Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-800/90 bg-[#0e141f] p-4 shadow-lg lg:grid-cols-12">
        {/* Table format & Ante */}
        <div className="space-y-1.5 lg:col-span-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            桌型 & 前注 (Format)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['6max', '9max', 'hu'] as TableFormat[]).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => handleFormatChange(fmt)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  config.tableFormat === fmt
                    ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/60'
                    : 'bg-slate-800/70 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                {fmt === '6max' ? '6-Max' : fmt === '9max' ? '9-Max' : 'Heads-Up'}
              </button>
            ))}
            <button
              type="button"
              onClick={() => onChangeConfig({ ...config, ante: !config.ante })}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                config.ante
                  ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/60'
                  : 'bg-slate-800/70 text-slate-400 hover:bg-slate-800'
              }`}
            >
              Ante {config.ante ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {/* Stack Depth */}
        <div className="space-y-1.5 lg:col-span-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            有效筹码深度 (Effective Stack)
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {STACK_DEPTHS.map((bb) => (
              <button
                key={bb}
                type="button"
                onClick={() => onChangeConfig({ ...config, stackBB: bb })}
                className={`rounded-lg py-1.5 text-xs font-bold transition ${
                  config.stackBB === bb
                    ? 'bg-sky-500/25 text-sky-300 ring-1 ring-sky-400/70'
                    : 'bg-slate-800/70 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                {bb}BB
              </button>
            ))}
          </div>
        </div>

        {/* Strategy Profile */}
        <div className="space-y-1.5 lg:col-span-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            策略类型 (Strategy Profile)
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {(Object.keys(STRATEGY_PROFILES) as StrategyProfile[]).map((key) => {
              const p = STRATEGY_PROFILES[key]
              const active = config.profile === key
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onChangeConfig({ ...config, profile: key })}
                  className={`truncate rounded-lg px-2 py-1.5 text-left text-xs font-medium transition ${
                    active
                      ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/70'
                      : 'bg-slate-800/70 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                  title={p.description}
                >
                  {p.name.split(' ')[0]}
                </button>
              )
            })}
          </div>
        </div>

        {/* Spot & Position Row */}
        <div className="space-y-1.5 border-t border-slate-800/80 pt-3 lg:col-span-7">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            行动场景 (Preflop Spot)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SPOTS.map((sp) => (
              <button
                key={sp.id}
                type="button"
                onClick={() =>
                  onChangeConfig({
                    ...config,
                    spot: sp.id,
                    position: sp.id === 'SB_VS_BB' ? 'SB' : config.position,
                  })
                }
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  config.spot === sp.id
                    ? 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-400/70'
                    : 'bg-slate-800/70 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                {sp.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5 border-t border-slate-800/80 pt-3 lg:col-span-5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Hero 位置 {config.spot !== 'RFI' && config.spot !== 'SB_VS_BB' ? '/ 对手位置' : ''}</span>
            <span className="text-emerald-400">{config.position}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {positions.map((pos) => (
              <button
                key={pos}
                type="button"
                onClick={() => onChangeConfig({ ...config, position: pos })}
                className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                  config.position === pos
                    ? 'bg-emerald-500 text-slate-950 shadow'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {pos}
              </button>
            ))}
            {config.spot !== 'RFI' && config.spot !== 'SB_VS_BB' && (
              <div className="ml-auto flex items-center gap-1.5 text-xs text-slate-400">
                <span>vs</span>
                <select
                  value={config.villainPosition}
                  onChange={(e) =>
                    onChangeConfig({ ...config, villainPosition: e.target.value as PreflopConfig['villainPosition'] })
                  }
                  className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-slate-200 focus:border-emerald-500 focus:outline-none"
                >
                  {positions.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Split: 13x13 Matrix + Right Inspector */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Matrix Column */}
        <div className="space-y-3 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 rounded-xl bg-slate-900/90 p-1 ring-1 ring-slate-800">
              <button
                type="button"
                onClick={() => setMatrixMode('gto')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  matrixMode === 'gto'
                    ? 'bg-slate-800 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                GTO 策略矩阵
              </button>
              <button
                type="button"
                onClick={() => setMatrixMode('editor')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  matrixMode === 'editor'
                    ? 'bg-slate-800 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
                自定义范围画板
              </button>
            </div>

            {matrixMode === 'gto' ? (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <span className="h-2.5 w-2.5 rounded-sm bg-fuchsia-500" />
                  {solution.actionLabels.allin} ({solution.summary.allinPct.toFixed(1)}%)
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
                  {solution.actionLabels.raise} ({solution.summary.raisePct.toFixed(1)}%)
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                  {solution.actionLabels.call} ({solution.summary.callPct.toFixed(1)}%)
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <span>笔刷权重:</span>
                {[1, 0.75, 0.5, 0.25].map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setPaintWeight(w)}
                    className={`rounded px-2 py-0.5 font-mono font-bold ${
                      paintWeight === w
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {Math.round(w * 100)}%
                  </button>
                ))}
              </div>
            )}
          </div>

          <RangeMatrix
            mode={matrixMode}
            gtoMatrix={solution.matrix}
            customRange={customRange}
            paintWeight={paintWeight}
            selectedHand={selectedHand}
            onSelectHand={setSelectedHand}
            onHoverHand={setHoveredHand}
            onPaintHand={handlePaint}
          />
        </div>

        {/* Right Details Column */}
        <div className="space-y-4 xl:col-span-5">
          {/* Active Hand Breakdown */}
          <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-lg">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-xs font-medium text-slate-400">当前手牌策略详情</div>
                <div className="mt-1 flex items-baseline gap-2.5">
                  <span className="text-3xl font-black tracking-tight text-white">{activeHand}</span>
                  <span className="rounded-md bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-300">
                    {activeCell.kind === 'pair'
                      ? '口袋对 · 6 Combos'
                      : activeCell.kind === 'suited'
                        ? '同花 · 4 Combos'
                        : '杂色 · 12 Combos'}
                  </span>
                </div>
              </div>
              {activeFreq && (
                <div className="text-right">
                  <div className="text-[11px] text-slate-400">估算 EV</div>
                  <div
                    className={`font-mono text-lg font-bold ${
                      activeFreq.ev >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {activeFreq.ev >= 0 ? '+' : ''}
                    {activeFreq.ev.toFixed(2)} BB
                  </div>
                </div>
              )}
            </div>

            {activeFreq && (
              <div className="mt-4 space-y-2.5">
                {[
                  {
                    label: solution.actionLabels.allin,
                    val: activeFreq.allin * 100,
                    bar: 'bg-fuchsia-500',
                    text: 'text-fuchsia-300',
                  },
                  {
                    label: solution.actionLabels.raise,
                    val: activeFreq.raise * 100,
                    bar: 'bg-rose-500',
                    text: 'text-rose-300',
                  },
                  {
                    label: solution.actionLabels.call,
                    val: activeFreq.call * 100,
                    bar: 'bg-emerald-500',
                    text: 'text-emerald-300',
                  },
                  {
                    label: solution.actionLabels.fold,
                    val: activeFreq.fold * 100,
                    bar: 'bg-slate-600',
                    text: 'text-slate-400',
                  },
                ].map((row) => (
                  <div key={row.label} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className={`font-medium ${row.text}`}>{row.label}</span>
                      <span className="font-mono font-bold text-slate-200">{row.val.toFixed(0)}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${row.bar}`}
                        style={{ width: `${row.val}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Range Summary & Sizing */}
          <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-lg">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
                <Layers className="h-4 w-4 text-emerald-400" />
                整体范围分布与建议尺度
              </h3>
              <span className="rounded-full bg-indigo-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-300">
                {STRATEGY_PROFILES[config.profile].tag}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-slate-900/90 p-2.5 text-center ring-1 ring-slate-800">
                <div className="text-[11px] text-slate-400">总入池率 VPIP</div>
                <div className="mt-0.5 font-mono text-lg font-extrabold text-emerald-400">
                  {solution.summary.vpipPct.toFixed(1)}%
                </div>
              </div>
              <div className="rounded-xl bg-slate-900/90 p-2.5 text-center ring-1 ring-slate-800">
                <div className="text-[11px] text-slate-400">加注/全下率</div>
                <div className="mt-0.5 font-mono text-lg font-extrabold text-rose-400">
                  {(solution.summary.raisePct + solution.summary.allinPct).toFixed(1)}%
                </div>
              </div>
              <div className="rounded-xl bg-slate-900/90 p-2.5 text-center ring-1 ring-slate-800">
                <div className="text-[11px] text-slate-400">有效组合数</div>
                <div className="mt-0.5 font-mono text-lg font-extrabold text-sky-300">
                  {Math.round(solution.summary.totalPlayCombos)}
                </div>
              </div>
            </div>

            <div className="mt-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              <span className="font-semibold text-amber-300">推荐下注尺度：</span>
              {solution.summary.recommendedSizing}
            </div>

            <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-slate-300">
              {solution.summary.strategyNotes.map((note, idx) => (
                <li key={idx} className="flex gap-2">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                  <span>{note}</span>
                </li>
              ))}
            </ul>

            {/* Quick actions to send GTO range to Equity Calculator */}
            <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-800 pt-3">
              <button
                type="button"
                onClick={() =>
                  onSendRangeToEquity(
                    matrixMode === 'gto' ? gtoPlayRange : customRange,
                    'hero',
                    `${config.position} ${config.spot} (${config.stackBB}BB)`,
                  )
                }
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600/90 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                导入到胜率 Hero 范围
              </button>
              <button
                type="button"
                onClick={() =>
                  onSendRangeToEquity(
                    matrixMode === 'gto' ? gtoRaiseRange : customRange,
                    'villain',
                    `${config.position} Raise (${config.stackBB}BB)`,
                  )
                }
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 ring-1 ring-slate-700 transition hover:bg-slate-700"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                导入到对手范围
              </button>
              <button
                type="button"
                onClick={() => handleCopyRange(matrixMode === 'gto' ? gtoPlayRange : customRange)}
                className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-300 ring-1 ring-slate-700 hover:bg-slate-700"
                title="复制当前范围文本"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          {/* Custom Range String Import / Export when in editor mode */}
          {matrixMode === 'editor' && (
            <div className="rounded-2xl border border-sky-500/30 bg-[#0e141f] p-4 shadow-lg">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  范围文本导入/导出 · {customStats.percent.toFixed(1)}% ({Math.round(customStats.combos)} combos)
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    const empty = createEmptyRange()
                    setCustomRange(empty)
                    setRangeText('')
                  }}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-400"
                >
                  <Eraser className="h-3 w-3" /> 清空
                </button>
              </div>
              <textarea
                value={rangeText}
                onChange={(e) => setRangeText(e.target.value)}
                rows={3}
                placeholder="例如: AA-TT, AKs-ATs, KQs, AJo+, 87s:0.5"
                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-2.5 font-mono text-xs text-slate-200 focus:border-sky-400 focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleImportText}
                  className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400"
                >
                  解析并应用范围
                </button>
                {Object.entries(PRESET_RANGES).slice(0, 4).map(([k, preset]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      const r = parseRangeString(preset.notation)
                      setCustomRange(r)
                      setRangeText(preset.notation)
                    }}
                    className="rounded-lg bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
                  >
                    {preset.name.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
