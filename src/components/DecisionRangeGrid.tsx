import React, { useState } from 'react'
import { HAND_MAP, MATRIX_HANDS } from '../engine/cards'
import { DecisionRangeMatrix } from '../engine/rangeNarrowing'

interface DecisionRangeGridProps {
  matrix: DecisionRangeMatrix
  actualHandLabel?: string | null
  actorName: string
  actorPosition: string
}

export const DecisionRangeGrid: React.FC<DecisionRangeGridProps> = ({
  matrix,
  actualHandLabel,
  actorName,
  actorPosition,
}) => {
  const [hovered, setHovered] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(actualHandLabel ?? 'AKs')

  const focusHand = hovered ?? selected ?? actualHandLabel ?? 'AKs'
  const focusCell = matrix.cells[focusHand]
  const focusMeta = HAND_MAP[focusHand]

  return (
    <div className="space-y-3">
      {/* Legend & Aggregate Frequencies */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-white">
            {actorName} ({actorPosition}) 单步 13×13 决策策略范围图
          </div>
          <div className="font-mono text-[11px] text-sky-300">
            到达范围 {matrix.totals.reachingPct.toFixed(1)}% ({Math.round(matrix.totals.reachingCombos)} combos)
          </div>
        </div>

        {/* Aggregate strategy bar */}
        <div className="mt-2.5 flex h-3 w-full overflow-hidden rounded-full bg-slate-800">
          {matrix.totals.allinPct > 0.5 && (
            <div
              style={{ width: `${matrix.totals.allinPct}%` }}
              className="h-full bg-fuchsia-500"
              title={`${matrix.actionLabels.allin}: ${matrix.totals.allinPct.toFixed(1)}%`}
            />
          )}
          {matrix.totals.raisePct > 0.5 && (
            <div
              style={{ width: `${matrix.totals.raisePct}%` }}
              className="h-full bg-rose-500"
              title={`${matrix.actionLabels.raise}: ${matrix.totals.raisePct.toFixed(1)}%`}
            />
          )}
          {matrix.totals.callPct > 0.5 && (
            <div
              style={{ width: `${matrix.totals.callPct}%` }}
              className="h-full bg-emerald-500"
              title={`${matrix.actionLabels.call}: ${matrix.totals.callPct.toFixed(1)}%`}
            />
          )}
          {matrix.totals.foldPct > 0.5 && (
            <div
              style={{ width: `${matrix.totals.foldPct}%` }}
              className="h-full bg-slate-600"
              title={`${matrix.actionLabels.fold}: ${matrix.totals.foldPct.toFixed(1)}%`}
            />
          )}
        </div>

        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-fuchsia-300">
            <span className="h-2.5 w-2.5 rounded-sm bg-fuchsia-500" />
            {matrix.actionLabels.allin} {matrix.totals.allinPct.toFixed(1)}%
          </span>
          <span className="inline-flex items-center gap-1.5 text-rose-300">
            <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
            {matrix.actionLabels.raise} {matrix.totals.raisePct.toFixed(1)}%
          </span>
          <span className="inline-flex items-center gap-1.5 text-emerald-300">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
            {matrix.actionLabels.call} {matrix.totals.callPct.toFixed(1)}%
          </span>
          {matrix.facingBet && (
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <span className="h-2.5 w-2.5 rounded-sm bg-slate-600" />
              {matrix.actionLabels.fold} {matrix.totals.foldPct.toFixed(1)}%
            </span>
          )}
        </div>
      </div>

      {/* 13x13 GTO Wizard-style Weighted Strategy Grid */}
      <div
        className="select-none rounded-xl border border-slate-800 bg-[#0b111b] p-2 shadow-inner"
        onMouseLeave={() => setHovered(null)}
      >
        <div className="grid grid-cols-13 gap-[3px]">
          {MATRIX_HANDS.flat().map((cell) => {
            const st = matrix.cells[cell.label]
            const w = st?.weight ?? 0
            const inRange = w > 0.02
            const isActual = actualHandLabel === cell.label
            const isFocus = focusHand === cell.label

            const allinW = (st?.allin ?? 0) * 100
            const raiseW = (st?.raise ?? 0) * 100
            const callW = (st?.call ?? 0) * 100
            const foldW = (st?.fold ?? 0) * 100

            return (
              <button
                key={cell.label}
                type="button"
                onClick={() => setSelected(cell.label)}
                onMouseEnter={() => setHovered(cell.label)}
                className={`relative aspect-square overflow-hidden rounded-[4px] border bg-[#101723] transition-transform hover:z-20 hover:scale-110 ${
                  isActual
                    ? 'z-10 border-amber-300 ring-2 ring-amber-300'
                    : isFocus
                      ? 'z-10 border-white ring-1 ring-white'
                      : inRange
                        ? 'border-slate-700/80'
                        : 'border-slate-900 opacity-35'
                }`}
              >
                {/* Height scaled by reaching range weight, width split by action frequencies */}
                {inRange && (
                  <div
                    style={{ height: `${Math.max(18, Math.round(w * 100))}%` }}
                    className="absolute bottom-0 left-0 right-0 flex w-full"
                  >
                    {allinW > 0 && (
                      <div style={{ width: `${allinW}%` }} className="h-full bg-fuchsia-500" />
                    )}
                    {raiseW > 0 && (
                      <div style={{ width: `${raiseW}%` }} className="h-full bg-rose-500" />
                    )}
                    {callW > 0 && (
                      <div style={{ width: `${callW}%` }} className="h-full bg-emerald-500" />
                    )}
                    {foldW > 0 && (
                      <div style={{ width: `${foldW}%` }} className="h-full bg-slate-600/85" />
                    )}
                  </div>
                )}

                <div className="relative z-[1] flex h-full w-full flex-col items-center justify-center bg-black/15">
                  <span
                    className={`text-[9px] sm:text-[10px] font-bold leading-none drop-shadow ${
                      isActual ? 'text-amber-200' : inRange ? 'text-white' : 'text-slate-600'
                    }`}
                  >
                    {cell.label}
                  </span>
                  {isActual && (
                    <span className="mt-0.5 h-1 w-1 rounded-full bg-amber-300 shadow" />
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* Hovered / Selected Cell Breakdown */}
      {focusCell && focusMeta && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-mono text-base font-black text-white">{focusHand}</span>
              {actualHandLabel === focusHand && (
                <span className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                  本手实际底牌
                </span>
              )}
              <span className="text-slate-400">
                到达权重 <strong className="font-mono text-sky-300">{Math.round(focusCell.weight * 100)}%</strong>（
                {(focusMeta.combos * focusCell.weight).toFixed(1)} / {focusMeta.combos} combos）
              </span>
            </div>
            <span
              className={`font-mono font-bold ${
                focusCell.ev >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              节点 EV {focusCell.ev >= 0 ? '+' : ''}
              {focusCell.ev.toFixed(2)} BB
            </span>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-lg bg-slate-950/80 px-2.5 py-1.5">
              <div className="text-[10px] text-fuchsia-300">{matrix.actionLabels.allin}</div>
              <div className="font-mono text-sm font-bold text-white">
                {Math.round(focusCell.allin * 100)}%
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/80 px-2.5 py-1.5">
              <div className="text-[10px] text-rose-300">{matrix.actionLabels.raise}</div>
              <div className="font-mono text-sm font-bold text-white">
                {Math.round(focusCell.raise * 100)}%
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/80 px-2.5 py-1.5">
              <div className="text-[10px] text-emerald-300">{matrix.actionLabels.call}</div>
              <div className="font-mono text-sm font-bold text-white">
                {Math.round(focusCell.call * 100)}%
              </div>
            </div>
            <div className="rounded-lg bg-slate-950/80 px-2.5 py-1.5">
              <div className="text-[10px] text-slate-400">{matrix.actionLabels.fold}</div>
              <div className="font-mono text-sm font-bold text-white">
                {Math.round(focusCell.fold * 100)}%
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
