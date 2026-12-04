import { useEffect, useMemo, useRef, useState } from 'react'
import { run } from './calc/client'
import { skillIntervals } from './calc/series'
import type { Calculation } from './calc/types'
import { useComparisons } from './calc/useComparisons'
import { CompareBar, rowColor } from './components/CompareBar'
import { ConfigSidebar } from './components/ConfigSidebar'
import { CycleLanes, type Lane } from './components/CycleLanes'
import { DamageChart, type ChartMode, type ChartOverlay } from './components/DamageChart'
import { Derivation } from './components/Derivation'
import { KpiStrip } from './components/KpiStrip'
import { OperatorPicker } from './components/OperatorPicker'
import { bosses, bossById, meta, modeById, modeLabel, operatorById } from './data'
import { buildRows, MAX_PINS, sortRows, usePinStore, withView, type SortState } from './state/compare'
import { makeCompareFile, MAX_COMPARE_FILE_BYTES, parseCompareFile } from './state/compare-file'
import { calculationInput, speedOf, type Config } from './state/config'
import { useConfigStore } from './state/store'

/** 快捷键在输入控件里不生效。 */
function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName))
}

const WINDOWS = [60, 120, 180, 300, 600]

function useCalculation(config: Config) {
  const [state, setState] = useState<{ config: Config; result?: Calculation; error?: string }>()
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void run(calculationInput(config), { signal: controller.signal, toKill: config.toKill, speed: speedOf(config) }).then(
        (result) => { if (!controller.signal.aborted) setState({ config, result }) },
        (error: unknown) => {
          if (!controller.signal.aborted) {
            setState({ config, error: error instanceof Error ? error.message : '计算线程运行失败' })
          }
        },
      )
    }, 120)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [config])
  return { calculation: state?.result, pending: state?.config !== config, error: state?.config === config ? state.error : undefined }
}

export function App() {
  const config = useConfigStore((state) => state.config)
  const updateConfig = useConfigStore((state) => state.updateConfig)
  const replaceConfig = useConfigStore((state) => state.replaceConfig)
  const { calculation, pending, error } = useCalculation(config)
  const result = calculation?.result
  const [chartMode, setChartMode] = useState<ChartMode>('total')
  const [configOpen, setConfigOpen] = useState(false)
  const [compareOpen, setCompareOpen] = useState(false)
  const [fileStatus, setFileStatus] = useState<{ text: string; error?: boolean }>()
  const [sort, setSort] = useState<SortState | null>(null)
  const pins = usePinStore((state) => state.pins)
  const activeId = usePinStore((state) => state.activeId)
  const { create, select, remove, rename } = usePinStore.getState()
  const selectedPin = pins.find((item) => item.id === activeId)
  const { results: pinResults, errors: pinErrors } = useComparisons(pins, selectedPin, calculation, pending)
  const rows = useMemo(() => buildRows(config, calculation, pins, pinResults, activeId),
    [config, calculation, pins, pinResults, activeId])
  const sortedRows = useMemo(() => sortRows(rows, sort), [rows, sort])
  const canPin = pins.length < MAX_PINS
  const pinLabel = canPin ? (selectedPin ? '复制为新对比项' : '保存为对比项') : `已满 ${MAX_PINS} 个`
  const [pickerOpen, setPickerOpen] = useState(false)
  const workspace = useRef<HTMLDivElement>(null)
  const bossSection = useRef<HTMLDetailsElement>(null)
  const operator = operatorById.get(config.charId)!
  const boss = bossById.get(config.bossId)!
  const difficulty = modeLabel(modeById.get(config.modeId)!)
  const skillNumber = operator.skillIds.indexOf(config.skillId) + 1
  const resultHp = result && bossById.get(result.input.bossId)?.hpByMode[result.input.modeId]
  const windowSec = calculation?.window ?? config.durationSec
  const intervals = useMemo(() => calculation ? skillIntervals(calculation.timeline, calculation.window) : [],
    [calculation])
  const overlays = useMemo(() => calculation ? rows.flatMap((row): ChartOverlay[] =>
    row.selected || !row.calculation ? [] : [{ id: row.id, name: row.name, color: rowColor(row), curve: row.calculation.curve }]) : [],
  [rows, calculation])
  // 泳道按对比表的排序；只有一项（未钉住）时就是当前配置。
  const lanes = useMemo(() => sortedRows.flatMap((row): Lane[] => {
    const own = row.selected ? calculation : row.calculation
    if (!own) return []
    return [{
      id: row.id, name: rows.length > 1 ? row.name : '当前', color: rowColor(row), muted: !row.selected, selected: row.selected,
      result: own.result, intervals: row.selected ? intervals : skillIntervals(own.timeline, own.window),
    }]
  }), [sortedRows, rows.length, calculation, intervals])

  function loadRow(row: (typeof rows)[number]) {
    if (row.selected || !row.pin) return
    select(row.pin.id)
    replaceConfig(withView(row.pin.config, { durationSec: config.durationSec, toKill: config.toKill, speed: config.speed }))
  }

  async function importPins(file: File) {
    setFileStatus(undefined)
    try {
      if (file.size > MAX_COMPARE_FILE_BYTES) throw new Error('对比 JSON 不能超过 128 KB')
      const parsed = parseCompareFile(JSON.parse(await file.text()))
      const store = usePinStore.getState()
      if (store.pins.length && !window.confirm(`导入 ${parsed.items.length} 项将替换现有 ${store.pins.length} 项对比。继续导入？`)) return
      const active = parsed.activeIndex ?? 0
      store.replacePins(parsed.items, active)
      replaceConfig(withView(parsed.items[active]!.config, parsed.view))
      setCompareOpen(true)
      setFileStatus({ text: `已导入 ${parsed.items.length} 项对比` })
    } catch (error) {
      setFileStatus({ error: true, text: error instanceof SyntaxError ? '导入失败，文件不是有效的 JSON'
        : `导入失败，${error instanceof Error ? error.message : '无法读取文件'}` })
    }
  }

  function exportPins() {
    const data = makeCompareFile(pins, activeId, config)
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'stronghold-compare.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  const latest = useRef({ config, operator: operatorById.get(config.charId)!, canPin })
  latest.current = { config, operator: operatorById.get(config.charId)!, canPin }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPickerOpen(true)
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || isTyping(event.target)) return
      if (document.querySelector('dialog[open], [role="dialog"]')) return
      const { config: current, operator: chosen, canPin: pinnable } = latest.current
      if (event.key === 'p' || event.key === 'P') {
        if (pinnable) usePinStore.getState().create(current)
      } else if (/^[1-3]$/.test(event.key)) {
        const skillId = chosen.skillIds[Number(event.key) - 1]
        if (skillId && skillId !== current.skillId) useConfigStore.getState().updateConfig({ skillId })
      } else if (event.key === '[' || event.key === ']') {
        const index = bosses.findIndex((item) => item.bossId === current.bossId)
        const next = bosses[(index + (event.key === ']' ? 1 : -1) + bosses.length) % bosses.length]!
        useConfigStore.getState().updateConfig({ bossId: next.bossId })
      } else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  function jumpToBoss() {
    setConfigOpen(true)
    requestAnimationFrame(() => {
      const section = bossSection.current
      if (!section) return
      section.open = true
      section.querySelector('summary')?.focus({ preventScroll: true })
      section.scrollIntoView({ block: 'start' })
    })
  }

  return (
    <div className="workbench">
      <header className="topbar" data-pending={pending}>
        <h1>卫戍 DPS 时间轴</h1>
        <button className="boss-summary" onClick={jumpToBoss}>{boss.name} · {difficulty}</button>
        <div className="topbar-tools">
          <span className="data-version">数据 {meta.dataVersion}</span>
          <button className="control search-control" aria-haspopup="dialog" onClick={() => setPickerOpen(true)}>
            搜索干员 <kbd>Ctrl K</kbd>
          </button>
        </div>
      </header>

      <div className="workspace" ref={workspace}>
        <div className="config-bar">
          <button className="config-toggle control" aria-controls="configuration" aria-expanded={configOpen}
            onClick={() => { setConfigOpen(!configOpen); workspace.current?.scrollTo({ top: 0 }) }}>
            <span>配置</span><span className="config-selection">{operator.name} · S{skillNumber}</span>
          </button>
        </div>
        <ConfigSidebar config={config} open={configOpen} bossRef={bossSection} updateConfig={updateConfig}
          onSearch={() => setPickerOpen(true)} />

        <main className="results" aria-label="计算结果" aria-busy={pending}>
          <KpiStrip result={result} window={windowSec} hp={resultHp} pending={pending} />
          <section className="result-section chart-section" aria-labelledby="chart-title">
            <div className="section-heading">
              <h2 id="chart-title">{chartMode === 'total' ? '总伤随时间' : 'DPS 随时间'}</h2>
              <div className="chart-controls">
                <div className="segmented" role="group" aria-label="时间口径"
                  title="卫戍战斗固定 2 倍速：现实时间 = 游戏逻辑时间 ÷ 2，DPS ×2">
                  {([2, 1] as const).map((speed) => (
                    <button key={speed} aria-pressed={speedOf(config) === speed}
                      onClick={() => updateConfig({ speed: speed === 2 ? undefined : 1 })}>
                      {speed === 2 ? '现实 2×' : '逻辑 1×'}
                    </button>
                  ))}
                </div>
                <div className="segmented" role="group" aria-label="图表视图">
                  {(['total', 'dps'] as const).map((mode) => (
                    <button key={mode} aria-pressed={chartMode === mode} onClick={() => setChartMode(mode)}>
                      {mode === 'total' ? '总伤' : 'DPS'}
                    </button>
                  ))}
                </div>
                <label className="window-select">
                  <span className="visually-hidden">时间窗口</span>
                  <select className="control" aria-label="时间窗口" value={config.toKill ? 'kill' : String(config.durationSec)}
                    onChange={(event) => {
                      const value = event.currentTarget.value
                      updateConfig(value === 'kill' ? { toKill: true } : { toKill: undefined, durationSec: Number(value) })
                    }}>
                    {!config.toKill && !WINDOWS.includes(config.durationSec) &&
                      <option value={config.durationSec}>{config.durationSec} 秒</option>}
                    {WINDOWS.map((value) => <option key={value} value={value}>{value} 秒</option>)}
                    <option value="kill">到击杀{config.toKill && calculation ? `（${calculation.window} 秒）` : ''}</option>
                  </select>
                </label>
              </div>
            </div>
            {error && <p className="text-danger" role="status">计算失败（{error}）。调整配置后将重新计算。</p>}
            <div className="chart-area" data-pending={pending}>
              {calculation
                ? <DamageChart calculation={calculation} hp={resultHp} mode={chartMode} intervals={intervals} overlays={overlays} />
                : <div className="chart-skeleton" aria-hidden="true" />}
            </div>
            {chartMode === 'dps' && <p className="chart-legend secondary">
              <span className="legend-line" data-kind="avg" />10 秒平均 <span className="legend-line" data-kind="instant" />瞬时（相邻采样差分）
            </p>}
          </section>
          <section className="result-section" aria-labelledby="cycle-title">
            <div className="section-heading">
              <h2 id="cycle-title">输出周期</h2>
              {result?.cycle && result.cycle.skillDurationSec > 0 && <span className="secondary">
                回技力 {Number(result.cycle.spRecoverSec.toFixed(1))} 秒 · 技能 {Number(result.cycle.skillDurationSec.toFixed(1))} 秒
              </span>}
            </div>
            {result ? <CycleLanes lanes={lanes} window={windowSec} /> : <div className="lane-skeleton" aria-hidden="true" />}
          </section>
          {result && <Derivation result={result} speed={calculation!.speed} />}
        </main>
      </div>

      <CompareBar rows={rows} sortedRows={sortedRows} sort={sort} onSort={setSort} errors={pinErrors}
        open={compareOpen} onToggle={() => setCompareOpen((open) => !open)} onLoad={loadRow}
        onPin={() => create(config)} pinLabel={pinLabel} canPin={canPin} onRemove={remove} onRename={rename}
        onImport={(file) => void importPins(file)} onExport={exportPins} fileStatus={fileStatus} />
      {pickerOpen && <OperatorPicker onDismiss={() => setPickerOpen(false)}
        onChoose={(charId) => updateConfig({ charId })} />}
    </div>
  )
}
