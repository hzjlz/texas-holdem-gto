import { useCallback, useMemo, useState } from 'react'
import { PreflopConfig, generatePreflopSolution } from './engine/preflopGto'
import { WeightedRange } from './engine/rangeParser'
import {
  SavedHandRecord,
  clearHandHistory,
  deleteHandRecord,
  loadHandHistory,
  saveHandRecord,
} from './engine/handHistory'
import { PreflopStudio } from './components/PreflopStudio'
import { EquityPanel } from './components/EquityPanel'
import { PostflopSolverPanel } from './components/PostflopSolverPanel'
import { TableSimulator } from './components/TableSimulator'
import { HandReplayStudio } from './components/HandReplayStudio'
import { BrainCircuit, Calculator, Grid3X3, History, Spade, Swords } from 'lucide-react'

type TabId = 'simulator' | 'replay' | 'preflop' | 'equity' | 'postflop'

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('simulator')
  const [handHistory, setHandHistory] = useState<SavedHandRecord[]>(() => loadHandHistory())
  const [selectedReplayId, setSelectedReplayId] = useState<string | null>(null)

  const handleSaveHand = useCallback((record: SavedHandRecord) => {
    setHandHistory(saveHandRecord(record))
  }, [])

  const handleOpenReplay = useCallback((handId: string) => {
    setSelectedReplayId(handId)
    setActiveTab('replay')
  }, [])

  const handleDeleteHand = useCallback((id: string) => {
    setHandHistory(deleteHandRecord(id))
  }, [])

  const handleClearHistory = useCallback(() => {
    setHandHistory(clearHandHistory())
    setSelectedReplayId(null)
  }, [])

  const [preflopConfig, setPreflopConfig] = useState<PreflopConfig>({
    tableFormat: '6max',
    position: 'BTN',
    villainPosition: 'CO',
    spot: 'RFI',
    stackBB: 100,
    profile: 'gto',
    ante: false,
  })

  const [externalHeroRange, setExternalHeroRange] = useState<{
    range: WeightedRange
    label: string
    nonce: number
  } | null>(null)
  const [externalVillainRange, setExternalVillainRange] = useState<{
    range: WeightedRange
    label: string
    nonce: number
  } | null>(null)

  const preflopSolution = useMemo(
    () => generatePreflopSolution(preflopConfig),
    [preflopConfig],
  )

  const handleSendRangeToEquity = (
    range: WeightedRange,
    target: 'hero' | 'villain',
    label: string,
  ) => {
    const payload = { range, label, nonce: Date.now() }
    if (target === 'hero') setExternalHeroRange(payload)
    else setExternalVillainRange(payload)
    setActiveTab('equity')
  }

  return (
    <div className="min-h-screen bg-[#090d13] text-slate-100">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#0b1018]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 text-slate-950 shadow-lg shadow-emerald-500/20">
              <Spade className="h-5 w-5 fill-current" />
            </div>
            <div>
              <h1 className="text-base font-black tracking-tight text-white">
                GTO Lab <span className="text-emerald-400">Hold&apos;em</span>
              </h1>
              <p className="text-[11px] text-slate-400">
                德州扑克 GTO 范围矩阵 · 蒙特卡洛胜率引擎 · 翻后 CFR 求解器
              </p>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-900/90 p-1 ring-1 ring-slate-800">
            {[
              { id: 'simulator' as const, label: '实战模拟对战', icon: Swords, badge: 0 },
              {
                id: 'replay' as const,
                label: '历史单步复盘',
                icon: History,
                badge: handHistory.length,
              },
              { id: 'preflop' as const, label: '翻前 GTO 范围', icon: Grid3X3, badge: 0 },
              { id: 'equity' as const, label: '胜率预测引擎', icon: Calculator, badge: 0 },
              { id: 'postflop' as const, label: '翻后 CFR 求解', icon: BrainCircuit, badge: 0 },
            ].map((tab) => {
              const Icon = tab.icon
              const active = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                    active
                      ? 'bg-emerald-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                  {tab.badge > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none ${
                        active ? 'bg-slate-950/20 text-slate-950' : 'bg-indigo-500/30 text-indigo-200'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
        <div className={activeTab === 'simulator' ? 'block' : 'hidden'}>
          <TableSimulator onSaveHand={handleSaveHand} onOpenReplay={handleOpenReplay} />
        </div>

        <div className={activeTab === 'replay' ? 'block' : 'hidden'}>
          <HandReplayStudio
            history={handHistory}
            selectedHandId={selectedReplayId}
            onSelectHandId={setSelectedReplayId}
            onDeleteHand={handleDeleteHand}
            onClearHistory={handleClearHistory}
            onBackToTable={() => setActiveTab('simulator')}
          />
        </div>

        <div className={activeTab === 'preflop' ? 'block' : 'hidden'}>
          <PreflopStudio
            config={preflopConfig}
            solution={preflopSolution}
            onChangeConfig={setPreflopConfig}
            onSendRangeToEquity={handleSendRangeToEquity}
          />
        </div>

        <div className={activeTab === 'equity' ? 'block' : 'hidden'}>
          <EquityPanel
            externalHeroRange={externalHeroRange}
            externalVillainRange={externalVillainRange}
          />
        </div>

        <div className={activeTab === 'postflop' ? 'block' : 'hidden'}>
          <PostflopSolverPanel
            defaultProfile={preflopConfig.profile}
            defaultStackBB={preflopConfig.stackBB}
          />
        </div>
      </main>

      <footer className="mt-8 border-t border-slate-800/70 py-4 text-center text-xs text-slate-500">
        GTO Lab · 纯前端 Web Worker 并行计算 · 支持 20BB–200BB 多策略与自定义范围分析
      </footer>
    </div>
  )
}
