import React, { useEffect, useMemo, useState } from 'react'
import { CardId, normalizeComboLabel } from '../engine/cards'
import {
  HandStepSnapshot,
  SavedHandRecord,
  buildStepDecisionMatrix,
  decompressRange,
} from '../engine/handHistory'
import { STRATEGY_PROFILES, StrategyProfile } from '../engine/preflopGto'
import { rangeStats } from '../engine/rangeParser'
import { CardBadge } from './CardPicker'
import { DecisionRangeGrid } from './DecisionRangeGrid'
import { MiniRangeHeatMap } from './MiniRangeHeatMap'
import {
  Award,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  EyeOff,
  History,
  SkipBack,
  SkipForward,
  Swords,
  Trash2,
  TrendingUp,
} from 'lucide-react'

interface HandReplayStudioProps {
  history: SavedHandRecord[]
  selectedHandId: string | null
  onSelectHandId: (id: string | null) => void
  onDeleteHand: (id: string) => void
  onClearHistory: () => void
  onBackToTable: () => void
}

const SEAT_POS_HU = [
  'bottom-2 left-1/2 -translate-x-1/2',
  'top-2 left-1/2 -translate-x-1/2',
]

const SEAT_POS_6MAX = [
  'bottom-2 left-1/2 -translate-x-1/2',
  'bottom-10 left-2',
  'top-10 left-2',
  'top-2 left-1/2 -translate-x-1/2',
  'top-10 right-2',
  'bottom-10 right-2',
]

export const HandReplayStudio: React.FC<HandReplayStudioProps> = ({
  history,
  selectedHandId,
  onSelectHandId,
  onDeleteHand,
  onClearHistory,
  onBackToTable,
}) => {
  const activeRecord: SavedHandRecord | null = useMemo(() => {
    if (history.length === 0) return null
    if (selectedHandId) {
      const found = history.find((h) => h.id === selectedHandId)
      if (found) return found
    }
    return history[0]
  }, [history, selectedHandId])

  const [stepIdx, setStepIdx] = useState<number>(0)
  const [showAllCards, setShowAllCards] = useState<boolean>(true)
  const [matrixProfile, setMatrixProfile] = useState<StrategyProfile | 'actor'>('actor')
  const [rangeTab, setRangeTab] = useState<'decision' | 'beforeAfter'>('decision')

  // Reset step index when switching hand
  useEffect(() => {
    setStepIdx(0)
  }, [activeRecord?.id])

  // Keyboard arrow stepping (Left / Right)
  useEffect(() => {
    if (!activeRecord) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
      if (e.key === 'ArrowLeft') {
        setStepIdx((i) => Math.max(0, i - 1))
      } else if (e.key === 'ArrowRight') {
        setStepIdx((i) => Math.min(activeRecord.steps.length - 1, i + 1))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeRecord])

  const step: HandStepSnapshot | null = activeRecord
    ? (activeRecord.steps[Math.min(stepIdx, Math.max(0, activeRecord.steps.length - 1))] ?? null)
    : null

  const decisionMatrix = useMemo(() => {
    if (!activeRecord || !step) return null
    return buildStepDecisionMatrix(
      activeRecord,
      step,
      matrixProfile === 'actor' ? undefined : matrixProfile,
    )
  }, [activeRecord, step, matrixProfile])

  const actorBeforeSeat = useMemo(
    () => step?.seatsBefore.find((s) => s.id === step.actorSeatId) ?? null,
    [step],
  )
  const actorAfterSeat = useMemo(
    () => step?.seatsAfter.find((s) => s.id === step.actorSeatId) ?? null,
    [step],
  )

  const actualActorHandLabel = useMemo(() => {
    if (!actorBeforeSeat) return null
    if (!showAllCards && !actorBeforeSeat.isHero) return null
    return normalizeComboLabel(actorBeforeSeat.cards[0], actorBeforeSeat.cards[1])
  }, [actorBeforeSeat, showAllCards])

  // Equity progression across steps for SVG mini-chart
  const equitySeries = useMemo(() => {
    if (!activeRecord) return []
    return activeRecord.steps
      .map((s, idx) => ({
        idx,
        street: s.street,
        eq: s.heroHandEquityPct,
        rangeEq: s.rangeVsRangeEquityPct,
      }))
      .filter((p) => p.eq !== null)
  }, [activeRecord])

  const handleExportJson = () => {
    if (!activeRecord) return
    const blob = new Blob([JSON.stringify(activeRecord, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `gto-hand-${activeRecord.handNumber}-${activeRecord.heroHandLabel}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!activeRecord || !step) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-700 bg-[#0e141f] p-12 text-center shadow-xl">
        <History className="mx-auto h-10 w-10 text-slate-500" />
        <h2 className="mt-3 text-base font-bold text-white">暂无已保存的历史对局</h2>
        <p className="mt-1 text-xs text-slate-400">
          前往「实战模拟对战」打完任意一手牌（自动保存）或点击「保存当前对局」，即可在此进行逐帧单步复盘与 13×13 决策范围图分析。
        </p>
        <button
          type="button"
          onClick={onBackToTable}
          className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
        >
          <Swords className="h-4 w-4" /> 前往实战模拟对战
        </button>
      </div>
    )
  }

  const totalSteps = activeRecord.steps.length
  const seatPositions = activeRecord.mode === 'hu' ? SEAT_POS_HU : SEAT_POS_6MAX
  const displaySeats = step.seatsAfter

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      {/* Left Sidebar: Saved Hand History List */}
      <div className="flex flex-col rounded-2xl border border-slate-800 bg-[#0e141f] p-3.5 shadow-lg xl:col-span-3">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-1.5 text-sm font-bold text-white">
            <History className="h-4 w-4 text-emerald-400" />
            历史对局 ({history.length})
          </div>
          {history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="text-[11px] text-slate-400 hover:text-rose-400"
              title="清空所有已保存对局"
            >
              清空
            </button>
          )}
        </div>

        <div className="mt-2.5 max-h-[680px] space-y-2 overflow-y-auto pr-1">
          {history.map((h) => {
            const active = h.id === activeRecord.id
            const timeStr = new Date(h.savedAt).toLocaleTimeString('zh-CN', {
              hour: '2-digit',
              minute: '2-digit',
            })
            return (
              <div
                key={h.id}
                onClick={() => onSelectHandId(h.id)}
                className={`group cursor-pointer rounded-xl border p-2.5 transition ${
                  active
                    ? 'border-emerald-400/70 bg-emerald-500/10 ring-1 ring-emerald-400/40'
                    : 'border-slate-800 bg-slate-900/60 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs font-black text-white">
                      #{h.handNumber} {h.heroHandLabel}
                    </span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">
                      {h.heroPosition}
                    </span>
                    <span className="text-[10px] uppercase text-slate-500">{h.mode}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span
                      className={`font-mono text-xs font-bold ${
                        h.heroDeltaBB >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {h.heroDeltaBB >= 0 ? '+' : ''}
                      {h.heroDeltaBB.toFixed(1)}BB
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onDeleteHand(h.id)
                      }}
                      className="hidden rounded p-0.5 text-slate-500 hover:text-rose-400 group-hover:inline-flex"
                      title="删除此对局"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
                  <span className="truncate">{h.opponentsSummary}</span>
                  <span className="shrink-0 font-mono">
                    {h.steps.length} 步 · Pot {h.finalPotBB.toFixed(1)}
                  </span>
                </div>

                <div className="mt-1 flex items-center justify-between text-[10px]">
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <Clock className="h-2.5 w-2.5" /> {timeStr} · {h.startingStackBB}BB
                  </span>
                  <span
                    className={`font-mono ${
                      h.totalEvLossBB <= 0.3
                        ? 'text-emerald-400'
                        : h.totalEvLossBB <= 1.2
                          ? 'text-amber-300'
                          : 'text-rose-400'
                    }`}
                  >
                    EV损耗 -{h.totalEvLossBB.toFixed(2)}BB
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Center & Right Main Replay Workspace */}
      <div className="space-y-4 xl:col-span-9">
        {/* Replay Header & Stepper Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#0e141f] p-3.5 shadow-lg">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-black text-white">
                第 #{activeRecord.handNumber} 手复盘 · Hero {activeRecord.heroHandLabel} ({activeRecord.heroPosition})
              </span>
              <span
                className={`rounded-md px-2 py-0.5 font-mono text-xs font-bold ${
                  activeRecord.heroDeltaBB >= 0
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                {activeRecord.heroDeltaBB >= 0 ? '+' : ''}
                {activeRecord.heroDeltaBB.toFixed(1)} BB
              </span>
              <span className="rounded-md bg-amber-500/15 px-2 py-0.5 font-mono text-xs text-amber-300">
                总 EV 损耗 -{activeRecord.totalEvLossBB.toFixed(2)} BB
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              {activeRecord.winnerSummary} · 支持键盘 ← / → 单步切换
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAllCards((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              {showAllCards ? <Eye className="h-3.5 w-3.5 text-amber-300" /> : <EyeOff className="h-3.5 w-3.5" />}
              {showAllCards ? '全明牌复盘' : '仅看 Hero'}
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" /> 导出 JSON
            </button>
          </div>
        </div>

        {/* Interactive Step Timeline Bar */}
        <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-3.5 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={stepIdx <= 0}
                onClick={() => setStepIdx(0)}
                className="rounded-lg bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-35"
                title="第一步"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={stepIdx <= 0}
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-35"
              >
                <ChevronLeft className="h-4 w-4" /> 上一步
              </button>
              <button
                type="button"
                disabled={stepIdx >= totalSteps - 1}
                onClick={() => setStepIdx((i) => Math.min(totalSteps - 1, i + 1))}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 disabled:opacity-35"
              >
                下一步 <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={stepIdx >= totalSteps - 1}
                onClick={() => setStepIdx(totalSteps - 1)}
                className="rounded-lg bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-35"
                title="最后一步"
              >
                <SkipForward className="h-4 w-4" />
              </button>
            </div>

            <div className="font-mono text-xs text-slate-300">
              步骤 <strong className="text-emerald-400">{stepIdx + 1}</strong> / {totalSteps} ·{' '}
              <span className="uppercase text-amber-300">{step.street}</span> ·{' '}
              <strong className="text-white">{step.actorName}</strong> →{' '}
              <span className="text-sky-300">{step.actionLabel}</span>
            </div>
          </div>

          {/* Clickable Step Nodes */}
          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
            {activeRecord.steps.map((s, idx) => {
              const isCur = idx === stepIdx
              const gradeDot =
                s.feedback?.grade === '最佳 (GTO)'
                  ? 'bg-emerald-400'
                  : s.feedback?.grade === '可行混合'
                    ? 'bg-sky-400'
                    : s.feedback?.grade === '偏离 (Inaccuracy)'
                      ? 'bg-amber-400'
                      : s.feedback?.grade === '严重失误 (Blunder)'
                        ? 'bg-rose-500'
                        : null
              return (
                <button
                  key={s.stepIndex}
                  type="button"
                  onClick={() => setStepIdx(idx)}
                  className={`relative shrink-0 rounded-lg border px-2.5 py-1.5 text-left transition ${
                    isCur
                      ? 'border-emerald-400 bg-emerald-500/20 text-white'
                      : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase">
                    <span className="text-slate-500">#{idx + 1}</span>
                    <span className="text-amber-300/90">{s.street.slice(0, 3)}</span>
                    {gradeDot && <span className={`h-2 w-2 rounded-full ${gradeDot}`} />}
                  </div>
                  <div className="mt-0.5 text-[11px] font-semibold">
                    {s.actorSeatId < 0 ? '摊牌' : `${s.actorPosition} ${s.actionKind ?? ''}`}
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        {/* Lower Split: Replay Table + Step Evaluation | Single-Step 13x13 Decision Range Matrix */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Left: Frozen Table State + Feedback + Equity Trend */}
          <div className="space-y-4 lg:col-span-5">
            {/* Compact Replay Table */}
            <div className="relative h-[320px] w-full overflow-hidden rounded-2xl border border-slate-800 bg-[#0a1019] p-3 shadow-xl">
              <div className="absolute inset-6 rounded-[110px] border-[6px] border-[#1c2636] bg-[radial-gradient(ellipse_at_center,#14533c_0%,#0c382a_58%,#08231b_100%)]" />

              {/* Center Pot & Board */}
              <div className="absolute left-1/2 top-1/2 z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center">
                <div className="mb-1 rounded-full border border-amber-400/30 bg-black/60 px-3 py-0.5 font-mono text-[11px] font-bold text-amber-200">
                  {step.potBeforeBB.toFixed(1)} → {step.potAfterBB.toFixed(1)} BB
                </div>
                {step.potSlices && step.potSlices.filter((s) => !s.isUncalledRefund).length > 1 && (
                  <div className="mb-1 flex flex-wrap justify-center gap-1">
                    {step.potSlices
                      .filter((s) => !s.isUncalledRefund)
                      .map((sl) => (
                        <span
                          key={sl.name}
                          className="rounded-full bg-sky-500/20 px-2 py-0.5 font-mono text-[9px] font-bold text-sky-200"
                        >
                          {sl.name.split(' ')[0]} {sl.amount.toFixed(1)}
                        </span>
                      ))}
                  </div>
                )}
                <div className="flex items-center gap-1">
                  {step.board.length > 0 ? (
                    step.board.map((cid: CardId) => <CardBadge key={cid} card={cid} size="sm" />)
                  ) : (
                    <span className="rounded bg-black/40 px-2.5 py-1 text-[10px] text-emerald-200/60">
                      Preflop 翻前
                    </span>
                  )}
                </div>
              </div>

              {/* Seats */}
              {displaySeats.map((seat, i) => {
                const isActor = seat.id === step.actorSeatId
                const rPct = rangeStats(decompressRange(seat.range)).percent
                return (
                  <div
                    key={seat.id}
                    className={`absolute z-20 w-[138px] rounded-xl border p-2 backdrop-blur ${
                      seatPositions[i]
                    } ${
                      seat.folded
                        ? 'border-slate-800 bg-slate-950/60 opacity-40'
                        : isActor
                          ? 'border-amber-400 bg-slate-900/95 ring-2 ring-amber-400/50'
                          : 'border-slate-700/80 bg-slate-900/85'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="truncate font-bold text-white">
                        {seat.avatar} {seat.name}
                      </span>
                      <span className="rounded bg-slate-800 px-1 font-bold text-slate-300">
                        {seat.position}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between">
                      <div className="flex gap-0.5">
                        {showAllCards || seat.isHero ? (
                          <>
                            <CardBadge card={seat.cards[0]} size="sm" />
                            <CardBadge card={seat.cards[1]} size="sm" />
                          </>
                        ) : (
                          <span className="rounded bg-indigo-950 px-2 py-1 text-[10px] text-indigo-300">
                            ?? ??
                          </span>
                        )}
                      </div>
                      <div className="text-right font-mono text-[10px]">
                        <div className="font-bold text-emerald-300">{seat.stack.toFixed(1)}BB</div>
                        {!seat.folded && <div className="text-slate-400">{rPct.toFixed(0)}%</div>}
                      </div>
                    </div>
                    {seat.lastActionText && (
                      <div className="mt-1 truncate text-[10px] font-semibold text-sky-300">
                        {seat.lastActionText}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            {/* Step Quantitative Context & Coaching */}
            <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-lg">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold text-white">
                  <Award className="h-4 w-4 text-amber-400" />
                  单步决策详情与 GTO 评分
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  SPR {step.spr.toFixed(1)} · MDF {step.mdfPct.toFixed(0)}%
                </span>
              </div>

              {step.effectiveStackDesc && (
                <div className="mt-2.5 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-medium text-sky-200">
                  {step.effectiveStackDesc}
                </div>
              )}

              <div className="mt-3 grid grid-cols-3 gap-2 text-center font-mono">
                <div className="rounded-xl bg-slate-900 p-2 ring-1 ring-slate-800">
                  <div className="text-[10px] text-slate-400">Hero 手牌胜率</div>
                  <div className="text-sm font-black text-emerald-400">
                    {step.heroHandEquityPct !== null ? `${step.heroHandEquityPct.toFixed(1)}%` : '--'}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-900 p-2 ring-1 ring-slate-800">
                  <div className="text-[10px] text-slate-400">范围优势 Eq</div>
                  <div className="text-sm font-black text-sky-300">
                    {step.rangeVsRangeEquityPct !== null
                      ? `${step.rangeVsRangeEquityPct.toFixed(1)}%`
                      : '--'}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-900 p-2 ring-1 ring-slate-800">
                  <div className="text-[10px] text-slate-400">底池赔率</div>
                  <div className="text-sm font-black text-amber-300">
                    {step.potOddsPct > 0 ? `${step.potOddsPct.toFixed(1)}%` : '先手'}
                  </div>
                </div>
              </div>

              {step.feedback ? (
                <div className="mt-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">实战动作：{step.feedback.chosenLabel}</span>
                    <span className="rounded bg-indigo-500/30 px-2 py-0.5 text-[10px] font-bold text-indigo-100">
                      {step.feedback.grade}
                    </span>
                  </div>
                  <div className="mt-1 text-slate-300">
                    GTO 主线：<strong className="text-emerald-300">{step.feedback.gtoBestLabel}</strong> ·
                    选中频率 {step.feedback.gtoFreqOfChosen}% · EV 损耗{' '}
                    <strong className="text-amber-300">-{step.feedback.evLossBB.toFixed(2)}BB</strong>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                    {step.feedback.explanation}
                  </p>
                </div>
              ) : (
                <div className="mt-3 rounded-xl bg-slate-900/70 p-3 text-xs text-slate-400">
                  {step.actorSeatId < 0
                    ? step.actionLabel
                    : `该步由 ${step.actorName} (${step.actorPosition}) 执行「${step.actionLabel}」，右侧展示了其执行决策前完整的 13×13 理论策略范围图与动作前后范围收缩对比。`}
                </div>
              )}
            </div>

            {/* Equity Progression SVG Chart */}
            {equitySeries.length >= 2 && (
              <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-lg">
                <div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
                    整手牌 Hero 胜率走势图
                  </span>
                  <span className="text-[10px] text-slate-500">点击节点可跳转</span>
                </div>
                <svg viewBox="0 0 320 90" className="h-24 w-full overflow-visible">
                  <line x1="0" y1="45" x2="320" y2="45" stroke="#1e293b" strokeDasharray="3 3" />
                  <polyline
                    fill="none"
                    stroke="#34d399"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={equitySeries
                      .map((p, i) => {
                        const x = (i / Math.max(1, equitySeries.length - 1)) * 300 + 10
                        const y = 80 - ((p.eq ?? 50) / 100) * 70
                        return `${x},${y}`
                      })
                      .join(' ')}
                  />
                  {equitySeries.map((p, i) => {
                    const x = (i / Math.max(1, equitySeries.length - 1)) * 300 + 10
                    const y = 80 - ((p.eq ?? 50) / 100) * 70
                    const isCur = p.idx === stepIdx
                    return (
                      <g
                        key={p.idx}
                        onClick={() => setStepIdx(p.idx)}
                        className="cursor-pointer"
                      >
                        <circle
                          cx={x}
                          cy={y}
                          r={isCur ? 5.5 : 3.5}
                          fill={isCur ? '#fbbf24' : '#34d399'}
                          stroke="#090d13"
                          strokeWidth="1.5"
                        />
                      </g>
                    )
                  })}
                </svg>
              </div>
            )}
          </div>

          {/* Right: Full 13x13 Single-Step Decision Range Chart + Before/After Comparison */}
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-xl lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex rounded-xl bg-slate-900 p-1 ring-1 ring-slate-800">
                <button
                  type="button"
                  onClick={() => setRangeTab('decision')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    rangeTab === 'decision'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  单步决策策略范围图 (13×13)
                </button>
                <button
                  type="button"
                  onClick={() => setRangeTab('beforeAfter')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    rangeTab === 'beforeAfter'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  行动前 vs 行动后范围收缩
                </button>
              </div>

              {rangeTab === 'decision' && decisionMatrix && (
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <span>对比模型:</span>
                  <select
                    value={matrixProfile}
                    onChange={(e) => setMatrixProfile(e.target.value as StrategyProfile | 'actor')}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-indigo-300 focus:outline-none"
                  >
                    <option value="actor">按行动者模型</option>
                    {(Object.keys(STRATEGY_PROFILES) as StrategyProfile[]).map((k) => (
                      <option key={k} value={k}>
                        {STRATEGY_PROFILES[k].name.split(' ')[0]}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {rangeTab === 'decision' ? (
              decisionMatrix ? (
                <DecisionRangeGrid
                  matrix={decisionMatrix}
                  actualHandLabel={actualActorHandLabel}
                  actorName={step.actorName}
                  actorPosition={step.actorPosition}
                />
              ) : (
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-xs text-slate-400">
                  当前为摊牌结算帧，请点击时间轴上的任意行动步骤查看该步的 13×13 完整决策策略范围图。
                </div>
              )
            ) : actorBeforeSeat && actorAfterSeat ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <MiniRangeHeatMap
                  title={`行动前范围 · ${actorBeforeSeat.name}`}
                  subtitle={`${actorBeforeSeat.position} 决策前到达范围`}
                  range={decompressRange(actorBeforeSeat.range)}
                  accent="emerald"
                  highlightHand={actualActorHandLabel}
                />
                <MiniRangeHeatMap
                  title={`行动后范围 · ${step.actionLabel}`}
                  subtitle={`经贝叶斯更新后的剩余范围`}
                  range={decompressRange(actorAfterSeat.range)}
                  accent="rose"
                  highlightHand={actualActorHandLabel}
                />
              </div>
            ) : (
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center text-xs text-slate-400">
                当前步为摊牌结算帧，无单人范围收缩变化。
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
