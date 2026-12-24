import React, { useState } from 'react'
import { MATRIX_HANDS } from '../engine/cards'
import { ActionFrequencies } from '../engine/preflopGto'
import { WeightedRange } from '../engine/rangeParser'

interface StrategyMatrixProps {
  mode: 'gto' | 'editor'
  gtoMatrix?: Record<string, ActionFrequencies>
  customRange?: WeightedRange
  paintWeight?: number
  selectedHand: string | null
  onSelectHand: (label: string) => void
  onHoverHand: (label: string | null) => void
  onPaintHand?: (label: string, weight: number) => void
}

export const RangeMatrix: React.FC<StrategyMatrixProps> = ({
  mode,
  gtoMatrix,
  customRange,
  paintWeight = 1,
  selectedHand,
  onSelectHand,
  onHoverHand,
  onPaintHand,
}) => {
  const [dragging, setDragging] = useState(false)
  const [dragTargetWeight, setDragTargetWeight] = useState<number>(1)

  const handleMouseDown = (label: string) => {
    onSelectHand(label)
    if (mode === 'editor' && onPaintHand && customRange) {
      const cur = customRange[label] ?? 0
      const next = cur >= paintWeight - 0.01 ? 0 : paintWeight
      setDragTargetWeight(next)
      setDragging(true)
      onPaintHand(label, next)
    }
  }

  const handleMouseEnter = (label: string) => {
    onHoverHand(label)
    if (dragging && mode === 'editor' && onPaintHand) {
      onPaintHand(label, dragTargetWeight)
    }
  }

  return (
    <div
      className="select-none rounded-xl border border-slate-800 bg-[#0d131d] p-2 shadow-inner"
      onMouseUp={() => setDragging(false)}
      onMouseLeave={() => {
        setDragging(false)
        onHoverHand(null)
      }}
    >
      <div className="grid grid-cols-13 gap-[3px]">
        {MATRIX_HANDS.flat().map((cell) => {
          const isSelected = selectedHand === cell.label
          const kindRing =
            cell.kind === 'pair'
              ? 'border-amber-500/25'
              : cell.kind === 'suited'
                ? 'border-slate-700/60'
                : 'border-slate-800/80'

          if (mode === 'gto' && gtoMatrix) {
            const f = gtoMatrix[cell.label]
            const allinPct = (f?.allin ?? 0) * 100
            const raisePct = (f?.raise ?? 0) * 100
            const callPct = (f?.call ?? 0) * 100
            const activePct = allinPct + raisePct + callPct

            return (
              <button
                key={cell.label}
                type="button"
                onMouseDown={() => handleMouseDown(cell.label)}
                onMouseEnter={() => handleMouseEnter(cell.label)}
                className={`relative aspect-square overflow-hidden rounded-[5px] border bg-[#131b27] text-center transition-transform hover:z-10 hover:scale-[1.06] ${
                  isSelected ? 'ring-2 ring-white border-white z-10' : kindRing
                }`}
              >
                {/* Stacked horizontal mixed-frequency bar */}
                <div className="absolute inset-0 flex h-full w-full">
                  {allinPct > 0 && (
                    <div
                      style={{ width: `${allinPct}%` }}
                      className="h-full bg-gradient-to-b from-purple-500 to-fuchsia-600"
                    />
                  )}
                  {raisePct > 0 && (
                    <div
                      style={{ width: `${raisePct}%` }}
                      className="h-full bg-gradient-to-b from-rose-500 to-red-600"
                    />
                  )}
                  {callPct > 0 && (
                    <div
                      style={{ width: `${callPct}%` }}
                      className="h-full bg-gradient-to-b from-emerald-500 to-teal-600"
                    />
                  )}
                </div>

                {/* Subtle top vignette for crisp text readability */}
                <div className="relative z-[1] flex h-full w-full flex-col items-center justify-center bg-black/15">
                  <span
                    className={`text-[10px] sm:text-[11px] font-bold leading-none drop-shadow ${
                      activePct > 18 ? 'text-white' : 'text-slate-400'
                    }`}
                  >
                    {cell.label}
                  </span>
                  {activePct > 0 && activePct < 99 && (
                    <span className="mt-0.5 hidden text-[8px] font-medium text-white/85 sm:block">
                      {Math.round(activePct)}%
                    </span>
                  )}
                </div>
              </button>
            )
          }

          // Range editor mode
          const w = customRange?.[cell.label] ?? 0
          const wPct = Math.round(w * 100)
          return (
            <button
              key={cell.label}
              type="button"
              onMouseDown={() => handleMouseDown(cell.label)}
              onMouseEnter={() => handleMouseEnter(cell.label)}
              className={`relative aspect-square overflow-hidden rounded-[5px] border bg-[#131b27] text-center transition-transform hover:z-10 hover:scale-[1.06] ${
                isSelected ? 'ring-2 ring-amber-300 border-amber-300 z-10' : kindRing
              }`}
            >
              {w > 0 && (
                <div
                  style={{ height: `${wPct}%` }}
                  className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-sky-600 to-cyan-400/90 transition-all"
                />
              )}
              <div className="relative z-[1] flex h-full w-full flex-col items-center justify-center">
                <span
                  className={`text-[10px] sm:text-[11px] font-bold leading-none drop-shadow ${
                    w > 0.25 ? 'text-white' : 'text-slate-400'
                  }`}
                >
                  {cell.label}
                </span>
                {w > 0 && w < 0.99 && (
                  <span className="mt-0.5 hidden text-[8px] font-medium text-white/90 sm:block">
                    {wPct}%
                  </span>
                )}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
