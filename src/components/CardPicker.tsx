import React from 'react'
import {
  CardId,
  RANKS,
  SUITS,
  SUIT_COLORS,
  SUIT_SYMBOLS,
  VALUE_TO_RANK,
  VALUE_TO_SUIT,
  makeCard,
} from '../engine/cards'
import { X } from 'lucide-react'

interface CardBadgeProps {
  card: CardId
  onRemove?: () => void
  size?: 'sm' | 'md' | 'lg'
}

export const CardBadge: React.FC<CardBadgeProps> = ({ card, onRemove, size = 'md' }) => {
  const rank = VALUE_TO_RANK[card >> 2]
  const suit = VALUE_TO_SUIT[card & 3]
  const sizeClass =
    size === 'sm'
      ? 'h-8 w-7 text-xs'
      : size === 'lg'
        ? 'h-14 w-11 text-base'
        : 'h-11 w-9 text-sm'

  return (
    <div
      className={`group relative inline-flex flex-col items-center justify-center rounded-lg border border-slate-700/80 bg-gradient-to-b from-slate-800 to-slate-900 font-bold shadow-md select-none ${sizeClass}`}
    >
      <span className={`leading-none ${SUIT_COLORS[suit]}`}>{rank}</span>
      <span className={`leading-none mt-0.5 ${SUIT_COLORS[suit]}`}>{SUIT_SYMBOLS[suit]}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="absolute -top-1.5 -right-1.5 hidden h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-white shadow group-hover:flex"
          title="移除此牌"
        >
          <X className="h-2.5 w-2.5" />
        </button>
      )}
    </div>
  )
}

interface CardPickerModalProps {
  open: boolean
  title: string
  usedCards: CardId[]
  selectedCards: CardId[]
  maxSelect: number
  onToggleCard: (card: CardId) => void
  onClose: () => void
}

export const CardPickerModal: React.FC<CardPickerModalProps> = ({
  open,
  title,
  usedCards,
  selectedCards,
  maxSelect,
  onToggleCard,
  onClose,
}) => {
  if (!open) return null

  const usedSet = new Set(usedCards)
  const selectedSet = new Set(selectedCards)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-700/80 bg-[#101722] p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-white">{title}</h3>
            <p className="text-xs text-slate-400">
              已选 {selectedCards.length} / {maxSelect} 张 · 再次点击可取消选择
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            完成
          </button>
        </div>

        <div className="space-y-2">
          {SUITS.map((suit) => (
            <div key={suit} className="grid grid-cols-13 gap-1.5">
              {RANKS.map((rank) => {
                const cid = makeCard(rank, suit)
                const isSelected = selectedSet.has(cid)
                const isBlocked = !isSelected && usedSet.has(cid)
                const disabled = isBlocked || (!isSelected && selectedCards.length >= maxSelect)
                return (
                  <button
                    key={cid}
                    type="button"
                    disabled={disabled}
                    onClick={() => onToggleCard(cid)}
                    className={`flex h-11 flex-col items-center justify-center rounded-md border text-xs font-bold transition ${
                      isSelected
                        ? 'border-emerald-400 bg-emerald-500/25 ring-1 ring-emerald-400'
                        : isBlocked
                          ? 'cursor-not-allowed border-slate-800 bg-slate-900/40 opacity-25'
                          : disabled
                            ? 'cursor-not-allowed border-slate-800 bg-slate-900/60 opacity-45'
                            : 'border-slate-700/70 bg-slate-800/80 hover:border-slate-500 hover:bg-slate-700/80'
                    }`}
                  >
                    <span className={SUIT_COLORS[suit]}>{rank}</span>
                    <span className={`text-[11px] leading-none ${SUIT_COLORS[suit]}`}>
                      {SUIT_SYMBOLS[suit]}
                    </span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
