import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CardId, normalizeComboLabel } from '../engine/cards'
import { SavedHandRecord } from '../engine/handHistory'
import {
  BOT_PERSONAS,
  BotPersonaId,
  GameState,
  LegalActionOption,
  PlayerSeat,
  SimSettings,
  applyAction,
  buildSavedHandRecord,
  chooseBotAction,
  getLegalActions,
  getPrimaryVillain,
  startNewHand,
} from '../engine/tableSim'
import { STRATEGY_PROFILES, StrategyProfile } from '../engine/preflopGto'
import { STACK_PRESETS } from '../engine/sidePots'
import { rangeStats } from '../engine/rangeParser'
import { CardBadge } from './CardPicker'
import { MiniRangeHeatMap } from './MiniRangeHeatMap'
import {
  Award,
  Bot,
  Coins,
  Dices,
  Eye,
  EyeOff,
  Flame,
  History,
  Play,
  RotateCcw,
  Settings2,
  ShieldAlert,
  Sliders,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react'

interface TableSimulatorProps {
  onSaveHand: (record: SavedHandRecord) => void
  onOpenReplay: (handId: string) => void
}

const SETTINGS_STORAGE_KEY = 'gto_lab_table_settings_v2'

const DEFAULT_SETTINGS: SimSettings = {
  mode: '6max',
  startingStackBB: 100,
  seatStacksBB: [100, 220, 45, 24, 150, 75],
  persistStacks: true,
  botLineup: ['gto_pro', 'lag_shark', 'calling_station', 'nit_rock', 'maniac'],
  revealBotCards: false,
  coachProfile: 'gto',
}

function loadSavedSettings(): SimSettings {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return DEFAULT_SETTINGS
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (!raw) return DEFAULT_SETTINGS
    const parsed = JSON.parse(raw) as Partial<SimSettings>
    const validBotIds = new Set<string>(Object.keys(BOT_PERSONAS))
    const botLineup = Array.isArray(parsed.botLineup)
      ? parsed.botLineup.map((id) => (validBotIds.has(id) ? (id as BotPersonaId) : 'gto_pro'))
      : DEFAULT_SETTINGS.botLineup
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      botLineup: botLineup.length >= 5 ? botLineup : DEFAULT_SETTINGS.botLineup,
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

const QUICK_STACK_CHIPS = [20, 40, 60, 100, 150, 200] as const

const ALL_BOT_IDS = Object.keys(BOT_PERSONAS) as BotPersonaId[]

const SEAT_POSITIONS_6MAX = [
  'bottom-3 left-1/2 -translate-x-1/2', // Seat 0: Hero (bottom center)
  'bottom-14 left-3', // Seat 1: bottom-left
  'top-14 left-3', // Seat 2: top-left
  'top-3 left-1/2 -translate-x-1/2', // Seat 3: top-center
  'top-14 right-3', // Seat 4: top-right
  'bottom-14 right-3', // Seat 5: bottom-right
]

const SEAT_POSITIONS_HU = [
  'bottom-3 left-1/2 -translate-x-1/2', // Hero
  'top-3 left-1/2 -translate-x-1/2', // Villain
]

const CardBack: React.FC<{ size?: 'sm' | 'md' }> = ({ size = 'sm' }) => (
  <div
    className={`inline-flex items-center justify-center rounded-lg border border-indigo-400/40 bg-gradient-to-br from-indigo-950 via-slate-900 to-slate-950 shadow-md ${
      size === 'sm' ? 'h-8 w-7' : 'h-11 w-9'
    }`}
  >
    <div className="h-4/5 w-4/5 rounded border border-indigo-400/30 bg-[radial-gradient(#4f46e5_1px,transparent_1px)] [background-size:4px_4px] opacity-60" />
  </div>
)

export const TableSimulator: React.FC<TableSimulatorProps> = ({
  onSaveHand,
  onOpenReplay,
}) => {
  const [settings, setSettings] = useState<SimSettings>(() => loadSavedSettings())
  const [game, setGame] = useState<GameState>(() => startNewHand(loadSavedSettings()))
  const [inspectedSeatId, setInspectedSeatId] = useState<number | null>(null)
  const [botThinking, setBotThinking] = useState<boolean>(false)
  const [showAdviceOverlay, setShowAdviceOverlay] = useState<boolean>(true)
  const [showSeatEditor, setShowSeatEditor] = useState<boolean>(false)
  const [focusedEditSeat, setFocusedEditSeat] = useState<number | null>(null)
  const [presetId, setPresetId] = useState<string>('mixed_cash')
  const [draftStacks, setDraftStacks] = useState<number[]>(
    () => settings.seatStacksBB ?? [100, 220, 45, 24, 150, 75],
  )
  const [draftBots, setDraftBots] = useState<BotPersonaId[]>(() => settings.botLineup)
  const savedHandIdsRef = useRef<Set<string>>(new Set())

  // Persist user's table settings to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings))
    } catch {
      // ignore
    }
  }, [settings])

  // Automatically archive every finished hand into local history for single-step replay
  useEffect(() => {
    if (game.street === 'showdown' && game.snapshots.length > 0 && !savedHandIdsRef.current.has(game.handId)) {
      savedHandIdsRef.current.add(game.handId)
      onSaveHand(buildSavedHandRecord(game))
    }
  }, [game, onSaveHand])

  const activePlayer = game.activeSeatIndex >= 0 ? game.players[game.activeSeatIndex] : null
  const isHeroTurn = Boolean(activePlayer?.isHero && game.street !== 'showdown')
  const legalActions = useMemo(() => (isHeroTurn ? getLegalActions(game) : []), [game, isHeroTurn])

  // Auto-run bot turns with a short natural delay so player can watch ranges narrow step by step
  useEffect(() => {
    if (game.street === 'showdown' || game.activeSeatIndex < 0) {
      setBotThinking(false)
      return
    }
    const actor = game.players[game.activeSeatIndex]
    if (!actor || actor.isHero) {
      setBotThinking(false)
      return
    }
    setBotThinking(true)
    const timer = setTimeout(() => {
      const botChoice = chooseBotAction(game)
      setGame((cur) => applyAction(cur, botChoice, settings.coachProfile))
    }, 620)
    return () => clearTimeout(timer)
  }, [game, settings.coachProfile])

  const handleHeroAction = (opt: LegalActionOption) => {
    if (!isHeroTurn) return
    setGame((cur) => applyAction(cur, opt, settings.coachProfile))
  }

  const handleNextHand = () => {
    setGame((cur) => {
      const carry = settings.persistStacks ? cur.players.map((p) => p.stack) : undefined
      return startNewHand(settings, cur.handNumber, cur.buttonIndex, cur.heroNetBB, carry)
    })
  }

  const handleApplySettings = (next: SimSettings) => {
    setSettings(next)
    if (next.seatStacksBB) setDraftStacks([...next.seatStacksBB])
    setDraftBots([...next.botLineup])
    setInspectedSeatId(null)
    setGame(startNewHand(next, 0, -1, 0))
  }

  const handleSelectStackPreset = (id: string) => {
    setPresetId(id)
    const preset = STACK_PRESETS.find((p) => p.id === id)
    if (!preset) return
    const nextStacks = settings.mode === 'hu' ? [...preset.stacksHU] : [...preset.stacks6Max]
    handleApplySettings({
      ...settings,
      startingStackBB: nextStacks[0],
      seatStacksBB: nextStacks,
    })
  }

  const handleSwitchMode = (mode: 'hu' | '6max') => {
    const preset = STACK_PRESETS.find((p) => p.id === presetId) ?? STACK_PRESETS[1]
    const nextStacks = mode === 'hu' ? [...preset.stacksHU] : [...preset.stacks6Max]
    handleApplySettings({
      ...settings,
      mode,
      startingStackBB: nextStacks[0],
      seatStacksBB: nextStacks,
    })
  }

  const handleOpenSeatEditor = (seatIdx?: number) => {
    const seatCount = settings.mode === 'hu' ? 2 : 6
    const curStacks = Array.from(
      { length: seatCount },
      (_, i) => settings.seatStacksBB?.[i] ?? settings.startingStackBB,
    )
    setDraftStacks(curStacks)
    setDraftBots([...settings.botLineup])
    setFocusedEditSeat(seatIdx ?? null)
    setShowSeatEditor(true)
  }

  const handleUpdateDraftStack = (seatIdx: number, stackBB: number) => {
    const clamped = Math.max(5, Math.min(500, Math.round(stackBB)))
    setDraftStacks((prev) => {
      const next = [...prev]
      next[seatIdx] = clamped
      return next
    })
  }

  const handleUpdateDraftBot = (seatIdx: number, botId: BotPersonaId) => {
    if (seatIdx === 0) return
    setDraftBots((prev) => {
      const next = [...prev]
      next[seatIdx - 1] = botId
      return next
    })
  }

  const handleSetAllDraftStacks = (stackBB: number) => {
    const seatCount = settings.mode === 'hu' ? 2 : 6
    setDraftStacks(Array.from({ length: seatCount }, () => stackBB))
  }

  const handleSetAllDraftBots = (botId: BotPersonaId) => {
    setDraftBots(Array.from({ length: 5 }, () => botId))
  }

  const handleRandomizeDraftTable = () => {
    const seatCount = settings.mode === 'hu' ? 2 : 6
    const pool = [18, 25, 35, 50, 75, 100, 125, 160, 200, 250]
    setDraftStacks(
      Array.from({ length: seatCount }, () => pool[Math.floor(Math.random() * pool.length)]),
    )
    setDraftBots(
      Array.from({ length: 5 }, () => ALL_BOT_IDS[Math.floor(Math.random() * ALL_BOT_IDS.length)]),
    )
  }

  const handleCommitDraftSeats = () => {
    setPresetId('custom')
    handleApplySettings({
      ...settings,
      startingStackBB: draftStacks[0] ?? settings.startingStackBB,
      seatStacksBB: [...draftStacks],
      botLineup: [...draftBots],
    })
    setShowSeatEditor(false)
    setFocusedEditSeat(null)
  }

  const primaryVillain = useMemo(() => getPrimaryVillain(game), [game])
  const inspectedVillain: PlayerSeat | null = useMemo(() => {
    if (inspectedSeatId !== null) {
      const found = game.players.find((p) => p.id === inspectedSeatId && !p.isHero)
      if (found) return found
    }
    return primaryVillain ?? game.players[1] ?? null
  }, [game.players, inspectedSeatId, primaryVillain])

  const hero = game.players[0]
  const heroHandLabel = normalizeComboLabel(hero.cards[0], hero.cards[1])
  const advice = game.liveAdvice
  const seatPositions = game.mode === 'hu' ? SEAT_POSITIONS_HU : SEAT_POSITIONS_6MAX

  const totalEvLoss = useMemo(
    () => game.feedbacks.reduce((s, f) => s + f.evLossBB, 0),
    [game.feedbacks],
  )

  return (
    <div className="space-y-4">
      {/* Top Match Config Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-800 bg-[#0e141f] p-3.5 shadow-lg lg:grid-cols-12">
        <div className="flex flex-wrap items-center gap-2 lg:col-span-6">
          <div className="flex rounded-xl bg-slate-900 p-1 ring-1 ring-slate-800">
            <button
              type="button"
              onClick={() => handleSwitchMode('hu')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                settings.mode === 'hu'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Bot className="h-3.5 w-3.5" /> 1v1 单挑
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode('6max')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                settings.mode === '6max'
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Users className="h-3.5 w-3.5" /> 6-Max 混合桌
            </button>
          </div>

          <select
            value={presetId}
            onChange={(e) => handleSelectStackPreset(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-sky-300 focus:outline-none"
            title="选择牌桌筹码深度结构"
          >
            {STACK_PRESETS.map((pr) => (
              <option key={pr.id} value={pr.id}>
                筹码：{pr.name}
              </option>
            ))}
            {presetId === 'custom' && <option value="custom">筹码：自定义各座位深度</option>}
          </select>

          <button
            type="button"
            onClick={() => (showSeatEditor ? setShowSeatEditor(false) : handleOpenSeatEditor())}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              showSeatEditor
                ? 'bg-sky-500 text-slate-950 font-bold'
                : 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/50 hover:bg-sky-500/30'
            }`}
            title="自定义每个陪玩电脑的策略类型与筹码深度"
          >
            <Sliders className="h-3.5 w-3.5" /> 自定义对手 & 筹码
          </button>

          <button
            type="button"
            onClick={() =>
              setSettings((s) => ({ ...s, persistStacks: !(s.persistStacks ?? true) }))
            }
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              settings.persistStacks
                ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                : 'bg-slate-800 text-slate-400 hover:text-slate-200'
            }`}
            title="开启后下一手保留真实剩余筹码（破产自动补码）；关闭则每手恢复初始筹码"
          >
            <Coins className="h-3.5 w-3.5" />
            {settings.persistStacks ? '真实筹码延续 ON' : '每手重置筹码'}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 lg:col-span-6">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <span>教练基准:</span>
            <select
              value={settings.coachProfile}
              onChange={(e) =>
                setSettings((s) => ({ ...s, coachProfile: e.target.value as StrategyProfile }))
              }
              className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs font-semibold text-indigo-300 focus:outline-none"
            >
              {(Object.keys(STRATEGY_PROFILES) as StrategyProfile[]).map((k) => (
                <option key={k} value={k}>
                  {STRATEGY_PROFILES[k].name.split(' ')[0]}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setSettings((s) => ({ ...s, revealBotCards: !s.revealBotCards }))}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              settings.revealBotCards
                ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/50'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {settings.revealBotCards ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {settings.revealBotCards ? '上帝视角 ON' : '隐藏对手牌'}
          </button>

          <button
            type="button"
            onClick={() => setShowAdviceOverlay((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
              showAdviceOverlay
                ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/50'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            实时 GTO 提示 {showAdviceOverlay ? 'ON' : 'OFF'}
          </button>

          <div className="rounded-lg bg-slate-900 px-3 py-1.5 font-mono text-xs ring-1 ring-slate-800">
            第 <strong className="text-white">#{game.handNumber}</strong> 手 · 累计盈亏{' '}
            <strong className={game.heroNetBB >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
              {game.heroNetBB >= 0 ? '+' : ''}
              {game.heroNetBB.toFixed(1)} BB
            </strong>
          </div>
        </div>
      </div>

      {/* Collapsible Per-Seat Stack & Bot Persona Editor (Batch Draft + Instant Apply) */}
      {showSeatEditor && (
        <div className="rounded-2xl border border-sky-500/40 bg-[#0e141f] p-4 shadow-xl">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <div className="text-sm font-bold text-sky-300">
                自定义陪玩电脑类型（7 种策略风格）& 各座位筹码深度（5BB ~ 500BB）
              </div>
              <div className="text-[11px] text-slate-400">
                可自由组合不同电脑对手与深浅筹码，调整完后点击「应用并开局」生效（配置会自动保存）。
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleRandomizeDraftTable}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-amber-300 hover:bg-slate-700"
              >
                <Dices className="h-3.5 w-3.5" /> 随机深浅桌
              </button>
              <button
                type="button"
                onClick={handleCommitDraftSeats}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-1.5 text-xs font-extrabold text-slate-950 shadow hover:bg-emerald-400"
              >
                <Play className="h-3.5 w-3.5 fill-current" /> 应用并开局
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSeatEditor(false)
                  setFocusedEditSeat(null)
                }}
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
              >
                取消
              </button>
            </div>
          </div>

          {/* Batch quick-fill bar */}
          <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px]">
            <span className="text-slate-400">全桌统一筹码:</span>
            {QUICK_STACK_CHIPS.map((bb) => (
              <button
                key={bb}
                type="button"
                onClick={() => handleSetAllDraftStacks(bb)}
                className="rounded bg-slate-800 px-2 py-0.5 font-mono font-semibold text-sky-300 hover:bg-slate-700"
              >
                {bb}BB
              </button>
            ))}
            <span className="ml-2 text-slate-400">全桌统一对手:</span>
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) handleSetAllDraftBots(e.target.value as BotPersonaId)
                e.target.value = ''
              }}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-amber-200 focus:outline-none"
            >
              <option value="" disabled>
                一键切换全部电脑...
              </option>
              {ALL_BOT_IDS.map((bid) => (
                <option key={bid} value={bid}>
                  {BOT_PERSONAS[bid].avatar} 全部设为 {BOT_PERSONAS[bid].name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {game.players.map((p, idx) => {
              const cfgStack = draftStacks[idx] ?? settings.startingStackBB
              const botId = draftBots[idx - 1] ?? 'gto_pro'
              const persona = BOT_PERSONAS[botId]
              const isFocused = focusedEditSeat === idx
              return (
                <div
                  key={p.id}
                  className={`flex flex-col gap-2 rounded-xl border p-3 transition ${
                    isFocused
                      ? 'border-amber-400 bg-amber-500/10 ring-1 ring-amber-400/50'
                      : 'border-slate-800 bg-slate-900/80'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-white">
                      {p.isHero ? `🧑 You (Hero · ${p.position})` : `${persona.avatar} 座位 ${idx} (${p.position})`}
                    </span>
                    <span className="font-mono font-bold text-sky-300">{cfgStack} BB</span>
                  </div>

                  {/* Stack slider + exact numeric input */}
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={10}
                      max={300}
                      step={5}
                      value={Math.min(300, cfgStack)}
                      onChange={(e) => handleUpdateDraftStack(idx, Number(e.target.value))}
                      className="flex-1 accent-sky-400"
                    />
                    <input
                      type="number"
                      min={5}
                      max={500}
                      value={cfgStack}
                      onChange={(e) => handleUpdateDraftStack(idx, Number(e.target.value) || 5)}
                      className="w-16 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-white focus:border-sky-400 focus:outline-none"
                    />
                  </div>

                  {/* Per-seat quick stack presets */}
                  <div className="flex flex-wrap gap-1">
                    {QUICK_STACK_CHIPS.map((bb) => (
                      <button
                        key={bb}
                        type="button"
                        onClick={() => handleUpdateDraftStack(idx, bb)}
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold transition ${
                          cfgStack === bb
                            ? 'bg-sky-500 text-slate-950'
                            : 'bg-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        {bb}
                      </button>
                    ))}
                  </div>

                  {!p.isHero ? (
                    <div className="space-y-1">
                      <select
                        value={botId}
                        onChange={(e) => handleUpdateDraftBot(idx, e.target.value as BotPersonaId)}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs font-semibold text-amber-200 focus:border-amber-400 focus:outline-none"
                      >
                        {ALL_BOT_IDS.map((bid) => (
                          <option key={bid} value={bid}>
                            {BOT_PERSONAS[bid].avatar} {BOT_PERSONAS[bid].name} · {BOT_PERSONAS[bid].subtitle}
                          </option>
                        ))}
                      </select>
                      <div className="text-[10px] leading-snug text-slate-400">
                        {persona.styleNote}
                      </div>
                    </div>
                  ) : (
                    <div className="text-[10px] text-emerald-400/80">
                      你的本局起始筹码（开启「真实筹码延续」后将跨手累计）
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Main Arena Split: Left Poker Table + Action Controls | Right Live Range & Equity HUD */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left: Visual Table + Hero Controls + Action Log */}
        <div className="space-y-4 xl:col-span-7">
          {/* Felt Poker Table */}
          <div className="relative h-[430px] w-full overflow-hidden rounded-3xl border border-slate-800 bg-[#0a1019] p-4 shadow-2xl sm:h-[460px]">
            {/* Oval Felt */}
            <div className="absolute inset-8 rounded-[160px] border-[8px] border-[#1c2636] bg-[radial-gradient(ellipse_at_center,#14533c_0%,#0c382a_58%,#08231b_100%)] shadow-[inset_0_0_50px_rgba(0,0,0,0.65)]" />
            <div className="pointer-events-none absolute inset-12 rounded-[140px] border border-emerald-300/15" />

            {/* Center Pot & Community Board */}
            <div className="absolute left-1/2 top-1/2 z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center">
              <div className="mb-1.5 flex items-center gap-2 rounded-full border border-amber-400/30 bg-black/55 px-4 py-1 backdrop-blur">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                  {game.street}
                </span>
                <span className="text-slate-600">|</span>
                <span className="font-mono text-sm font-black text-white">
                  总底池 {game.pot.toFixed(1)} BB
                </span>
              </div>

              {/* Main Pot & Side Pots breakdown whenever unequal-stack side pots exist */}
              {game.potSlices.filter((s) => !s.isUncalledRefund).length > 1 && (
                <div className="mb-1.5 flex flex-wrap justify-center gap-1">
                  {game.potSlices
                    .filter((s) => !s.isUncalledRefund)
                    .map((slice) => (
                      <span
                        key={slice.name}
                        className="rounded-full border border-sky-400/40 bg-slate-950/80 px-2.5 py-0.5 font-mono text-[10px] font-bold text-sky-200"
                        title={`参赛座位: ${slice.eligibleIds.map((id) => game.players[id]?.position).join(', ')}`}
                      >
                        {slice.name.split(' ')[0]} {slice.amount.toFixed(1)}BB ({slice.eligibleIds.length}人)
                      </span>
                    ))}
                </div>
              )}

              <div className="flex min-h-[56px] items-center gap-1.5">
                {game.board.length > 0 ? (
                  game.board.map((cid: CardId) => <CardBadge key={cid} card={cid} size="md" />)
                ) : (
                  <div className="rounded-lg border border-dashed border-emerald-300/20 px-4 py-2.5 text-xs text-emerald-100/50">
                    Preflop 翻前阶段 · 等待发翻牌
                  </div>
                )}
              </div>

              {game.winnerSummary && (
                <div className="mt-3 max-w-xs rounded-xl border border-amber-400/40 bg-slate-950/90 px-3.5 py-2 text-center text-xs font-semibold text-amber-200 shadow-xl">
                  <Trophy className="mr-1 inline h-3.5 w-3.5 text-amber-400" />
                  {game.winnerSummary}
                </div>
              )}
            </div>

            {/* Player Seats */}
            {game.players.map((p, idx) => {
              const isActive = game.activeSeatIndex === idx && game.street !== 'showdown'
              const isWinner = game.winners.includes(p.id)
              const showCards = p.isHero || game.street === 'showdown' || settings.revealBotCards
              const rPct = rangeStats(p.range).percent
              const isInspected = !p.isHero && inspectedVillain?.id === p.id

              return (
                <div
                  key={p.id}
                  onClick={() => !p.isHero && setInspectedSeatId(p.id)}
                  className={`absolute z-20 w-[164px] rounded-2xl border p-2.5 backdrop-blur-md transition sm:w-[180px] ${
                    seatPositions[idx]
                  } ${
                    !p.isHero ? 'cursor-pointer' : ''
                  } ${
                    p.folded
                      ? 'border-slate-800 bg-slate-950/60 opacity-45'
                      : isWinner
                        ? 'border-amber-400 bg-amber-950/60 ring-2 ring-amber-400/60'
                        : isActive
                          ? 'border-emerald-400 bg-slate-900/95 ring-2 ring-emerald-400/50 shadow-lg shadow-emerald-500/15'
                          : isInspected
                            ? 'border-rose-400/70 bg-slate-900/90'
                            : 'border-slate-700/80 bg-slate-900/85 hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="text-sm">{p.isHero ? '🧑' : p.persona?.avatar}</span>
                      <span className="truncate text-xs font-bold text-white">{p.name}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          handleOpenSeatEditor(idx)
                        }}
                        className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-sky-300"
                        title={p.isHero ? '修改你的初始筹码深度' : '修改该电脑的类型与筹码深度'}
                      >
                        <Settings2 className="h-3 w-3" />
                      </button>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                          p.position === 'BTN'
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {p.position}
                      </span>
                    </div>
                  </div>

                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      {showCards ? (
                        <>
                          <CardBadge card={p.cards[0]} size="sm" />
                          <CardBadge card={p.cards[1]} size="sm" />
                        </>
                      ) : (
                        <>
                          <CardBack size="sm" />
                          <CardBack size="sm" />
                        </>
                      )}
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-xs font-bold text-emerald-300">{p.stack.toFixed(1)}BB</div>
                      {!p.folded && (
                        <div className="text-[10px] text-slate-400">范围 {rPct.toFixed(0)}%</div>
                      )}
                    </div>
                  </div>

                  {p.lastActionText && (
                    <div className="mt-1.5 flex items-center justify-between text-[10px]">
                      <span className="rounded bg-slate-800/90 px-1.5 py-0.5 font-semibold text-sky-300">
                        {p.lastActionText}
                      </span>
                      {p.persona && (
                        <span className="truncate text-slate-400">{p.persona.subtitle}</span>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* Hero Action Control Dock */}
          <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-lg">
            {game.street === 'showdown' ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-white">本手牌已结束</div>
                  <div className="text-xs text-slate-400">
                    本手共 {game.feedbacks.length} 次 Hero 决策 · 累计 EV 损耗{' '}
                    <span className="font-mono font-bold text-amber-300">
                      -{totalEvLoss.toFixed(2)} BB
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!savedHandIdsRef.current.has(game.handId) && game.snapshots.length > 0) {
                        savedHandIdsRef.current.add(game.handId)
                        onSaveHand(buildSavedHandRecord(game))
                      }
                      onOpenReplay(game.handId)
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-indigo-500/20 hover:bg-indigo-400"
                  >
                    <History className="h-4 w-4" /> 单步复盘本手 (含13×13范围图)
                  </button>
                  <button
                    type="button"
                    onClick={handleNextHand}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400"
                  >
                    <Play className="h-4 w-4 fill-current" /> 下一手牌
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplySettings(settings)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3.5 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-700"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> 重置筹码
                  </button>
                </div>
              </div>
            ) : isHeroTurn ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-emerald-400">
                    轮到你行动（{hero.position} · 手牌 {heroHandLabel}）
                  </div>
                  {advice && (
                    <div className="flex items-center gap-3 font-mono text-[11px] text-slate-400">
                      <span>SPR {advice.spr.toFixed(1)}</span>
                      {advice.potOddsPct > 0 && (
                        <>
                          <span>底池赔率 {advice.potOddsPct.toFixed(1)}%</span>
                          <span>MDF {advice.mdfPct.toFixed(0)}%</span>
                        </>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {legalActions.map((opt) => {
                    const color =
                      opt.kind === 'fold'
                        ? 'bg-slate-800 text-slate-300 hover:bg-slate-700 border-slate-700'
                        : opt.kind === 'check' || opt.kind === 'call'
                          ? 'bg-emerald-600/90 text-white hover:bg-emerald-500 border-emerald-500/60'
                          : opt.kind === 'allin'
                            ? 'bg-fuchsia-600/90 text-white hover:bg-fuchsia-500 border-fuchsia-400/60'
                            : 'bg-rose-600/90 text-white hover:bg-rose-500 border-rose-400/60'
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => handleHeroAction(opt)}
                        className={`rounded-xl border px-4 py-2.5 text-xs font-bold shadow transition active:scale-95 ${color}`}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between py-2 text-xs text-slate-400">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 animate-ping rounded-full bg-amber-400" />
                  {botThinking && activePlayer
                    ? `${activePlayer.name} (${activePlayer.position}) 正在依据「${activePlayer.persona?.subtitle}」策略思考并决策...`
                    : '等待发牌...'}
                </span>
                <button
                  type="button"
                  onClick={handleNextHand}
                  className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
                >
                  跳过本手
                </button>
              </div>
            )}
          </div>

          {/* Step-by-Step Action Log & GTO Decision Grades */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-3.5">
              <div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-300">
                <span>实时行动与范围缩减日志</span>
                <span className="font-mono text-[11px] text-slate-500">{game.logs.length} 步</span>
              </div>
              <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
                {game.logs.length === 0 ? (
                  <div className="py-4 text-center text-slate-500">等待首个行动...</div>
                ) : (
                  game.logs.map((log) => (
                    <div
                      key={log.step}
                      className="flex items-start justify-between gap-2 rounded-lg bg-slate-900/70 px-2.5 py-1.5"
                    >
                      <div>
                        <span className="mr-1.5 rounded bg-slate-800 px-1 py-0.5 font-mono text-[10px] uppercase text-slate-400">
                          {log.street.slice(0, 3)}
                        </span>
                        <span className={log.isHero ? 'font-bold text-emerald-300' : 'font-semibold text-slate-200'}>
                          {log.actorName}
                        </span>
                        <span className="mx-1 text-amber-300">
                          {log.action.toUpperCase()}
                          {log.amountBB > 0 ? ` ${log.amountBB.toFixed(1)}BB` : ''}
                        </span>
                        <div className="mt-0.5 text-[10px] text-slate-400">{log.note}</div>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-slate-400">
                        Pot {log.potAfterBB.toFixed(1)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-3.5">
              <div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Award className="h-3.5 w-3.5 text-amber-400" />
                  Hero 决策 GTO 教练复盘
                </span>
                <span className="font-mono text-[11px] text-amber-300">
                  EV 损耗 -{totalEvLoss.toFixed(2)}BB
                </span>
              </div>
              <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1 text-xs">
                {game.feedbacks.length === 0 ? (
                  <div className="py-4 text-center text-slate-500">完成你的第一次决策后显示实时评分</div>
                ) : (
                  game.feedbacks.map((fb) => {
                    const badge =
                      fb.grade === '最佳 (GTO)'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : fb.grade === '可行混合'
                          ? 'bg-sky-500/20 text-sky-300'
                          : fb.grade === '偏离 (Inaccuracy)'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-rose-500/20 text-rose-300'
                    return (
                      <div key={fb.step} className="rounded-lg bg-slate-900/70 px-2.5 py-2">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-white">{fb.chosenLabel}</span>
                          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${badge}`}>
                            {fb.grade}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          GTO 主线: <strong className="text-slate-200">{fb.gtoBestLabel}</strong> · 选中频率{' '}
                          {fb.gtoFreqOfChosen}% · -{fb.evLossBB.toFixed(2)}BB
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Dynamic Live Equity & Range Narrowing HUD */}
        <div className="space-y-4 xl:col-span-5">
          {/* Real-time Equity Card */}
          <div className="rounded-2xl border border-slate-800 bg-[#0e141f] p-4 shadow-lg">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
                <Flame className="h-4 w-4 text-emerald-400" />
                每步动态权益求解 (Live Equity)
              </h3>
              {inspectedVillain && (
                <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[11px] text-slate-300">
                  vs {inspectedVillain.name} ({inspectedVillain.position})
                </span>
              )}
            </div>

            {advice?.heroHandEquity ? (
              <div className="mt-3 space-y-3">
                {/* Multi-stack Effective Depth Banner */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/25 bg-sky-500/10 px-3 py-2 text-[11px]">
                  <span className="font-semibold text-sky-200">
                    {advice.stackContext.description}
                  </span>
                  {advice.stackContext.reshoveThreat >= 0.25 && (
                    <span className="rounded bg-amber-500/25 px-1.5 py-0.5 font-bold text-amber-300">
                      防短码再推 {Math.round(advice.stackContext.reshoveThreat * 100)}%
                    </span>
                  )}
                </div>

                {/* Hero Hand vs Villain Range */}
                <div className="rounded-xl bg-slate-900/80 p-3 ring-1 ring-slate-800">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="text-slate-400">
                      Hero 手牌 (<strong className="text-white">{heroHandLabel}</strong>) vs 对手实时范围
                    </span>
                    <span className="font-mono text-lg font-black text-emerald-400">
                      {advice.heroHandEquity.heroEquity.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-1.5 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-300"
                      style={{ width: `${advice.heroHandEquity.heroEquity}%` }}
                    />
                    <div
                      className="h-full bg-rose-500/80 transition-all duration-300"
                      style={{ width: `${advice.heroHandEquity.villainEquity}%` }}
                    />
                  </div>
                </div>

                {/* Range vs Range */}
                {advice.rangeVsRangeEquity && (
                  <div className="rounded-xl bg-slate-900/80 p-3 ring-1 ring-slate-800">
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="text-slate-400">范围优势 (Hero 感知范围 vs 对手范围)</span>
                      <span className="font-mono text-sm font-bold text-sky-300">
                        {advice.rangeVsRangeEquity.heroEquity.toFixed(1)}% vs{' '}
                        {advice.rangeVsRangeEquity.villainEquity.toFixed(1)}%
                      </span>
                    </div>
                    <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full bg-sky-400 transition-all duration-300"
                        style={{ width: `${advice.rangeVsRangeEquity.heroEquity}%` }}
                      />
                      <div
                        className="h-full bg-rose-400/80 transition-all duration-300"
                        style={{ width: `${advice.rangeVsRangeEquity.villainEquity}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex justify-between text-[10px] text-slate-400">
                      <span>Hero 坚果占比 {advice.rangeVsRangeEquity.heroNutShare.toFixed(1)}%</span>
                      <span>对手坚果占比 {advice.rangeVsRangeEquity.villainNutShare.toFixed(1)}%</span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-3 rounded-xl bg-slate-900/60 p-4 text-center text-xs text-slate-400">
                {game.street === 'showdown'
                  ? '本手牌已摊牌结算，点击「下一手牌」继续对战练习。'
                  : '等待更新实时权益...'}
              </div>
            )}
          </div>

          {/* Real-time GTO Action Recommendation */}
          {showAdviceOverlay && advice && (
            <div className="rounded-2xl border border-indigo-500/35 bg-[#0e141f] p-4 shadow-lg">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-indigo-300">
                  <Sparkles className="h-4 w-4" />
                  当前节点实时 GTO 求解建议
                </h3>
                <span className="rounded bg-indigo-500/20 px-2 py-0.5 font-mono text-[10px] uppercase text-indigo-200">
                  {advice.street}
                </span>
              </div>

              {advice.preflopAdvice ? (
                <div className="mt-3 space-y-2">
                  <div className="text-xs text-slate-300">
                    场景 <strong className="text-white">{advice.preflopAdvice.spot}</strong> · 建议尺度{' '}
                    <span className="text-amber-300">{advice.preflopAdvice.recommendedSizing}</span>
                  </div>
                  {[
                    {
                      label: advice.preflopAdvice.actionLabels.allin,
                      pct: advice.preflopAdvice.freq.allin * 100,
                      color: 'bg-fuchsia-500',
                    },
                    {
                      label: advice.preflopAdvice.actionLabels.raise,
                      pct: advice.preflopAdvice.freq.raise * 100,
                      color: 'bg-rose-500',
                    },
                    {
                      label: advice.preflopAdvice.actionLabels.call,
                      pct: advice.preflopAdvice.freq.call * 100,
                      color: 'bg-emerald-500',
                    },
                    {
                      label: advice.preflopAdvice.actionLabels.fold,
                      pct: advice.preflopAdvice.freq.fold * 100,
                      color: 'bg-slate-600',
                    },
                  ]
                    .filter((x) => x.pct > 0)
                    .map((row) => (
                      <div key={row.label} className="space-y-0.5 text-xs">
                        <div className="flex justify-between">
                          <span className="text-slate-300">{row.label}</span>
                          <span className="font-mono font-bold text-white">{row.pct.toFixed(0)}%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                          <div className={`h-full ${row.color}`} style={{ width: `${row.pct}%` }} />
                        </div>
                      </div>
                    ))}
                </div>
              ) : advice.postflopAdvice ? (
                <div className="mt-3 space-y-2">
                  <div className="text-[11px] leading-relaxed text-slate-300">
                    {advice.postflopAdvice.strategicSummary}
                  </div>
                  {advice.postflopAdvice.actions.slice(0, 4).map((act) => (
                    <div key={act.id} className="space-y-0.5 text-xs">
                      <div className="flex justify-between">
                        <span className={act.recommended ? 'font-bold text-emerald-300' : 'text-slate-300'}>
                          {act.label}
                        </span>
                        <span className="font-mono text-[11px] text-slate-200">
                          {act.frequency.toFixed(0)}% · EV {act.evBB >= 0 ? '+' : ''}
                          {act.evBB.toFixed(2)}BB
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full ${act.recommended ? 'bg-emerald-500' : 'bg-indigo-400/80'}`}
                          style={{ width: `${act.frequency}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-400">
                  <ShieldAlert className="h-3.5 w-3.5" /> 当前无可用节点建议
                </div>
              )}
            </div>
          )}

          {/* Dual Live Narrowed 13x13 Ranges */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <MiniRangeHeatMap
              title={`Hero 感知范围 (${hero.position})`}
              subtitle={`你当前手牌 ${heroHandLabel} 已高亮`}
              range={hero.range}
              accent="emerald"
              highlightHand={heroHandLabel}
            />
            {inspectedVillain && (
              <MiniRangeHeatMap
                title={`${inspectedVillain.name} 实时范围`}
                subtitle={`${inspectedVillain.position} · ${inspectedVillain.persona?.subtitle ?? ''}（点击桌上座位可切换）`}
                range={inspectedVillain.range}
                accent="rose"
                highlightHand={
                  game.street === 'showdown' || settings.revealBotCards
                    ? normalizeComboLabel(inspectedVillain.cards[0], inspectedVillain.cards[1])
                    : null
                }
              />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
