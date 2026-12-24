import React, { useMemo } from 'react'
import { MATRIX_HANDS } from '../engine/cards'
import { WeightedRange, rangeStats } from '../engine/rangeParser'

interface MiniRangeHeatMapProps {
  title: string
  subtitle?: string
  range: WeightedRange
  accent: 'emerald' | 'rose'
  highlightHand?: string | null
}

export const MiniRangeHeatMap: React.FC<MiniRangeHeatMapProps> = ({
  title,
  subtitle,
  range,
  accent,
  highlightHand,
}) => {
  const stats = useMemo(() => rangeStats(range), [range])

  return (
    <div className="rounded-xl border border-slate-800 bg-[#0b111b] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
            <span
              className={`h-2 w-2 rounded-full ${
                accent === 'emerald' ? 'bg-emerald-400' : 'bg-rose-400'
              }`}
            />
            {title}
          </div>
          {subtitle && <div className="text-[10px] text-slate-400">{subtitle}</div>}
        </div>
        <div className="text-right font-mono">
          <div
            className={`text-sm font-black ${
              accent === 'emerald' ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {stats.percent.toFixed(1)}%
          </div>
          <div className="text-[10px] text-slate-400">{Math.round(stats.combos)} combos</div>
        </div>
      </div>

      <div className="grid grid-cols-13 gap-[2px]">
        {MATRIX_HANDS.flat().map((cell) => {
          const w = range[cell.label] ?? 0
          const isHL = highlightHand === cell.label
          const bgClass =
            w <= 0.02
              ? 'bg-slate-900/80 text-slate-600'
              : accent === 'emerald'
                ? 'bg-emerald-500 text-white'
                : 'bg-rose-500 text-white'

          return (
            <div
              key={cell.label}
              title={`${cell.label}: ${Math.round(w * 100)}% 权重`}
              style={w > 0.02 ? { opacity: 0.25 + w * 0.75 } : undefined}
              className={`flex aspect-square items-center justify-center rounded-[3px] text-[8px] font-bold leading-none select-none ${bgClass} ${
                isHL ? 'ring-2 ring-amber-300 opacity-100 z-10' : ''
              }`}
            >
              {cell.label}
            </div>
          )
        })}
      </div>
    </div>
  )
}
