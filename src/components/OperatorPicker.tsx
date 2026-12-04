import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { bondById, operators } from '../data'
import { anyMatches } from '../state/search'
import { ImageTile, Modal } from './controls'

const PROFESSIONS = {
  PIONEER: '先锋', WARRIOR: '近卫', TANK: '重装', SNIPER: '狙击',
  CASTER: '术师', MEDIC: '医疗', SUPPORT: '辅助', SPECIAL: '特种',
}
const ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ']
const bondFilters = [...new Set(operators.flatMap((op) => op.bondIds))]
  .map((id) => bondById.get(id)!)
  .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))

export function rankLabel(level: number) {
  return `${ROMAN[level - 1]} 阶`
}

export function OperatorPicker({ onDismiss, onChoose }: {
  onDismiss: () => void
  onChoose: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const [tier, setTier] = useState<number | 'diy'>()
  const [profession, setProfession] = useState('')
  const [bond, setBond] = useState('')
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const term = query.trim().toLowerCase()
  const matches = operators.filter((op) =>
    (tier === undefined || (tier === 'diy' ? op.diy : !op.diy && op.shopLevel === tier)) &&
    (!profession || op.profession === profession) &&
    (!bond || op.bondIds.includes(bond)) &&
    anyMatches([op.name, op.appellation, op.charId], term))
  const optionId = (index: number) => `${id}-option-${index}`

  function navigate(event: KeyboardEvent<HTMLInputElement>, select: (id: string) => void) {
    if (event.nativeEvent.isComposing || !matches.length || !list.current) return
    const { key } = event
    if (key === 'Enter') {
      event.preventDefault()
      select(matches[active].charId)
      return
    }
    const columns = getComputedStyle(list.current).gridTemplateColumns.split(' ').length
    const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }
    if (!Object.hasOwn(steps, key)) return
    event.preventDefault()
    const next = Math.max(0, Math.min(matches.length - 1, active + steps[key]))
    setActive(next)
    list.current.children[next]?.scrollIntoView({ block: 'nearest' })
  }

  function resetActive() {
    setActive(0)
    if (list.current) list.current.scrollTop = 0
  }

  return (
    <Modal title="选择干员" className="command-dialog" onDismiss={onDismiss}>
      {(close) => {
        function select(charId: string) {
          onChoose(charId)
          close()
        }
        return (
          <>
            <input className="control picker-search" placeholder="搜索干员：名称或拼音，如 mfs、mofeisi" aria-label="搜索干员名称或拼音"
              role="combobox" aria-autocomplete="list" aria-expanded={true} aria-controls={id}
              aria-activedescendant={matches.length ? optionId(active) : undefined}
              value={query} onChange={(event) => { setQuery(event.currentTarget.value); resetActive() }}
              onKeyDown={(event) => navigate(event, select)} />
            <div className="operator-filters">
              <div className="chip-row" role="group" aria-label="干员费用阶">
                {ROMAN.map((label, index) => (
                  <button key={label} className="filter-chip" aria-pressed={tier === index + 1}
                    aria-label={`${label} 阶`} onClick={() => { setTier(tier === index + 1 ? undefined : index + 1); resetActive() }}>
                    {label}
                  </button>
                ))}
                <button className="filter-chip" aria-pressed={tier === 'diy'}
                  onClick={() => { setTier(tier === 'diy' ? undefined : 'diy'); resetActive() }}>自选</button>
              </div>
              <div className="chip-row">
                <select className="filter-chip" aria-label="筛选职业" data-filtered={!!profession} value={profession}
                  onChange={(event) => { setProfession(event.currentTarget.value); resetActive() }}>
                  <option value="">职业</option>
                  {Object.entries(PROFESSIONS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <select className="filter-chip" aria-label="筛选盟约" data-filtered={!!bond} value={bond}
                  onChange={(event) => { setBond(event.currentTarget.value); resetActive() }}>
                  <option value="">盟约</option>
                  {bondFilters.map((entry) => <option key={entry.bondId} value={entry.bondId}>{entry.name}</option>)}
                </select>
              </div>
            </div>
            <div className="operator-grid" role="listbox" aria-label="干员结果" id={id} ref={list}>
              {matches.map((op, index) => (
                <button key={op.charId} id={optionId(index)} type="button" role="option" tabIndex={-1}
                  aria-selected={active === index} className="operator-choice" onClick={() => select(op.charId)}>
                  <ImageTile name={op.name} path={op.images.avatar} />
                  <span>
                    <span className="choice-name">{op.name}</span>
                    <small className="secondary">{op.diy ? `自选 · ${rankLabel(op.shopLevel)}` : rankLabel(op.shopLevel)}</small>
                  </span>
                </button>
              ))}
            </div>
            {!matches.length && <p className="picker-empty secondary" role="status">没有匹配的干员</p>}
          </>
        )
      }}
    </Modal>
  )
}
