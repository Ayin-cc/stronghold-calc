import { useEffect, useRef, useState } from 'react'
import { formatInteger } from '../calc/series'
import { operatorById } from '../data'
import {
  delta, deltaTone, MAX_PINS, METRICS, metricValue, type CompareRow, type MetricKey, type SortState,
} from '../state/compare'
import { ImageTile } from './controls'

const seconds = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' })

/** 选中项统一用强调色高亮，其余用各自的调色板颜色。 */
export const rowColor = (row: Pick<CompareRow, 'color' | 'selected'>) =>
  row.selected || row.color === undefined ? 'var(--accent)' : `var(--compare-${row.color + 1})`

function formatMetric(key: MetricKey, value: number | undefined) {
  if (value === undefined) return '—'
  return METRICS.find((m) => m.key === key)?.unit ? seconds.format(value) : formatInteger(value)
}

/** 名称：双击或外部触发进入编辑，回车/失焦保存，Esc 取消；清空恢复默认名。 */
function EditableName({ name, editing, onEdit, onRename, className }: {
  name: string
  editing: boolean
  onEdit: (editing: boolean) => void
  onRename?: (name: string) => void
  className?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (editing) input.current?.select() }, [editing])
  if (!editing || !onRename) {
    return <span className={className} title={onRename ? `${name}（双击重命名）` : name}
      onDoubleClick={onRename ? (event) => { event.stopPropagation(); onEdit(true) } : undefined}>{name}</span>
  }
  const commit = (value: string) => { onRename(value); onEdit(false) }
  return (
    <input ref={input} className="control rename-input" defaultValue={name} aria-label="对比项名称" maxLength={40}
      onClick={(event) => event.stopPropagation()}
      onBlur={(event) => commit(event.currentTarget.value)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') commit(event.currentTarget.value)
        if (event.key === 'Escape') onEdit(false)
      }} />
  )
}

/** 符号表示多/少，颜色表示好/坏：击杀用时等越久越差的指标，多了是红色。 */
function DeltaTag({ value, lowerIsBetter }: { value: number | undefined; lowerIsBetter?: boolean }) {
  if (value === undefined) return null
  const tone = deltaTone(value, lowerIsBetter)
  return <span className="delta-tag" data-tone={tone}
    aria-label={tone === 'same' ? '与选中项持平'
      : `比选中项${value > 0 ? '多' : '少'} ${percent.format(Math.abs(value))}（${tone === 'good' ? '更好' : '更差'}）`}>
    {tone === 'same' ? '0%' : percent.format(value)}
  </span>
}

function SortHeader({ metric, sort, onSort }: {
  metric: (typeof METRICS)[number]
  sort: SortState | null
  onSort: (sort: SortState | null) => void
}) {
  const active = sort?.key === metric.key ? sort.dir : undefined
  const next: SortState | null = active === undefined ? { key: metric.key, dir: 'desc' }
    : active === 'desc' ? { key: metric.key, dir: 'asc' } : null
  return (
    <th scope="col" aria-sort={active === 'asc' ? 'ascending' : active === 'desc' ? 'descending' : 'none'}>
      <button className="sort-button" data-active={active !== undefined} onClick={() => onSort(next)}
        title="点击排序：降序 → 升序 → 恢复钉住顺序">
        {metric.label}{metric.unit ? `（${metric.unit}）` : ''}
        <span aria-hidden="true">{active === 'desc' ? '↓' : active === 'asc' ? '↑' : '↕'}</span>
      </button>
    </th>
  )
}

export function CompareBar({ rows, sortedRows, sort, onSort, errors = {}, open, onToggle, onLoad, onPin, pinLabel, canPin, onRemove, onRename, onImport, onExport, fileStatus }: {
  /** 钉住顺序（常驻条）。 */
  rows: CompareRow[]
  /** 表格与泳道共用的排序结果。 */
  sortedRows: CompareRow[]
  sort: SortState | null
  onSort: (sort: SortState | null) => void
  /** 计算失败的钉住项（按 id）。 */
  errors?: Record<string, string | undefined>
  open: boolean
  onToggle: () => void
  onLoad: (row: CompareRow) => void
  onPin: () => void
  pinLabel: string
  canPin: boolean
  onRemove: (id: string) => void
  onRename: (id: string, name: string) => void
  onImport: (file: File) => void
  onExport: () => void
  fileStatus?: { text: string; error?: boolean }
}) {
  const [editing, setEditing] = useState<{ id: string; where: 'chip' | 'table' }>()
  const clickTimer = useRef<number>(undefined)
  const fileInput = useRef<HTMLInputElement>(null)
  useEffect(() => () => window.clearTimeout(clickTimer.current), [])
  const selected = rows.find((row) => row.selected)
  const pinCount = rows.filter((row) => row.kind === 'pin').length

  return (
    <footer className="compare-bar" data-open={open} aria-label="对比">
      {open && (
        <div className="compare-table-wrap" id="compare-table" role="region" aria-label="对比数据" tabIndex={0}>
          <table className="compare-table">
            <thead>
              <tr>
                <th scope="col" className="name-col">配置 <span className="secondary">（涨跌相对选中项）</span></th>
                {METRICS.map((metric) => <SortHeader key={metric.key} metric={metric} sort={sort} onSort={onSort} />)}
                <th scope="col"><span className="visually-hidden">操作</span></th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((row) => (
                <tr key={row.id} data-selected={row.selected} style={{ '--row-color': rowColor(row) } as React.CSSProperties}>
                  <th scope="row" className="name-col">
                    <button className="row-load" disabled={row.selected} onClick={() => onLoad(row)}
                      aria-label={row.selected ? `${row.name}（已选中）` : `载入 ${row.name}`}>
                      <span className="swatch" aria-hidden="true" />
                    </button>
                    <span className="row-text">
                      <EditableName className="row-name" name={row.name}
                        editing={editing?.id === row.id && editing.where === 'table'}
                        onEdit={(on) => setEditing(on ? { id: row.id, where: 'table' } : undefined)}
                        onRename={row.kind === 'pin' ? (name) => onRename(row.id, name) : undefined} />
                      <span className="row-detail">{row.detail}</span>
                    </span>
                  </th>
                  {METRICS.map((metric) => {
                    const value = metricValue(row.calculation, metric.key)
                    return (
                      <td key={metric.key}>
                        {row.calculation ? formatMetric(metric.key, value)
                          : <span className="cell-loading" title={errors[row.id]}>{errors[row.id] ? '失败' : '计算中'}</span>}
                        {!row.selected && <DeltaTag value={delta(value, metricValue(selected?.calculation, metric.key))}
                          lowerIsBetter={metric.lowerIsBetter} />}
                      </td>
                    )
                  })}
                  <td className="row-actions">
                    {row.kind === 'pin' && <>
                      <button className="icon-control" aria-label={`重命名 ${row.name}`} title="重命名"
                        onClick={() => setEditing({ id: row.id, where: 'table' })}>✎</button>
                      <button className="icon-control" aria-label={`移除 ${row.name}`} title="移除"
                        onClick={() => onRemove(row.id)}>×</button>
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="compare-strip">
        <button className="compare-toggle" aria-controls="compare-table" aria-expanded={open} onClick={onToggle}>
          对比表 <span aria-hidden="true">{open ? '⌄' : '⌃'}</span>
        </button>
        <ul className="compare-chips" aria-label="对比项">
          {rows.map((row) => {
            const operator = operatorById.get(row.charId)
            const avg = metricValue(row.calculation, 'avg')
            return (
              <li key={row.id} className="compare-chip" data-selected={row.selected} data-kind={row.kind}
                style={{ '--row-color': rowColor(row) } as React.CSSProperties}>
                <button className="chip-load" onClick={() => onLoad(row)} disabled={row.selected}
                  aria-label={row.selected ? `${row.name}（已选中）` : `载入 ${row.name}`} title={`${row.name} · ${row.detail}`}>
                  <ImageTile className="operator-avatar chip-avatar" name={operator?.name ?? '?'} path={operator?.images.avatar ?? null} />
                </button>
                <span className="chip-text" onClick={(event) => {
                  // 双击是重命名：单击延迟载入，第二次点击时取消。
                  window.clearTimeout(clickTimer.current)
                  if (row.selected || event.detail > 1) return
                  clickTimer.current = window.setTimeout(() => onLoad(row), 240)
                }}>
                  <EditableName className="chip-name" name={row.name}
                    editing={editing?.id === row.id && editing.where === 'chip'}
                    onEdit={(on) => setEditing(on ? { id: row.id, where: 'chip' } : undefined)}
                    onRename={row.kind === 'pin' ? (name) => onRename(row.id, name) : undefined} />
                  <span className="chip-value">{avg !== undefined ? formatInteger(avg) : errors[row.id] ? '失败' : '…'}</span>
                </span>
                {row.kind === 'pin' && <>
                  <button className="chip-rename" aria-label={`重命名 ${row.name}`} title="重命名"
                    onClick={() => setEditing({ id: row.id, where: 'chip' })}>✎</button>
                  <button className="chip-remove" aria-label={`移除 ${row.name}`} onClick={() => onRemove(row.id)}>×</button>
                </>}
              </li>
            )
          })}
        </ul>
        <button className="control pin-button" onClick={onPin} disabled={!canPin} aria-keyshortcuts="P" aria-label={pinLabel}
          title={canPin ? '以当前配置新建一个对比项并切换到它；之后的修改都改在新项上（P）' : pinLabel}>
          <span className="compare-full-label">{pinLabel}</span>
          <span className="compare-short-label" aria-hidden="true">{!canPin ? pinLabel : selected?.kind === 'pin' ? '复制对比' : '保存对比'}</span>
          {canPin && <kbd>P</kbd>}
        </button>
        <div className="compare-file-actions" aria-label="对比 JSON">
          <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) onImport(file)
          }} />
          <button className="control" onClick={() => fileInput.current?.click()} aria-label="导入 JSON"
            title="导入对比 JSON，替换当前对比项">导入<span className="compare-full-label"> JSON</span></button>
          <button className="control" onClick={onExport} disabled={!pinCount} aria-label="导出 JSON">
            导出<span className="compare-full-label"> JSON</span>
          </button>
        </div>
        {pinCount === 0 && <span className="secondary compare-empty">按 P 保存当前配置为对比项，最多 {MAX_PINS} 个；选中某项后修改配置会直接改它</span>}
      </div>
      {fileStatus && <p className={`compare-file-status ${fileStatus.error ? 'text-danger' : 'secondary'}`} role="status">{fileStatus.text}</p>}
    </footer>
  )
}
