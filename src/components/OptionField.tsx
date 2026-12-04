import { useId, useState } from 'react'
import type { OptionDef } from '@engine/types.ts'
import { normalizeTimes } from '../state/config'
import { NumberField, Toggle } from './controls'

export type OptionValue = boolean | number | string | number[]

/** 引擎 OptionDef 的通用渲染：开关、整数、下拉、时刻列表。 */
export function OptionField({ option, value, onChange }: {
  option: OptionDef
  value: OptionValue | undefined
  onChange: (value: OptionValue) => void
}) {
  switch (option.kind) {
    case 'toggle':
      return <Toggle label={option.label} description={option.desc} checked={(value ?? option.default) === true}
        onChange={onChange} />
    case 'int':
      return <NumberField label={option.label} description={option.desc} value={Number(value ?? option.default)}
        min={option.min} max={option.max} onChange={onChange} />
    case 'select':
      return (
        <label className="labeled-control" title={option.desc}>
          <span className="field-label">{option.label}</span>
          <select className="control" value={String(value ?? option.default)}
            onChange={(event) => onChange(event.currentTarget.value)}>
            {option.choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
          </select>
        </label>
      )
    case 'times':
      return <TimesField option={option} value={Array.isArray(value) ? value : option.default} onChange={onChange} />
  }
}

function TimesField({ option, value, onChange }: {
  option: Extract<OptionDef, { kind: 'times' }>
  value: number[]
  onChange: (value: number[]) => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const [problem, setProblem] = useState<string>()

  function commit(text: string) {
    setDraft(null)
    const tokens = text.split(/[\s,，、;；]+/).filter(Boolean)
    const numbers = tokens.map(Number)
    const invalid = tokens.filter((_, index) => !Number.isFinite(numbers[index]))
    const times = normalizeTimes(numbers.filter(Number.isFinite), option.min, option.max)
    const clamped = numbers.some((n) => Number.isFinite(n) && (n < option.min || n > option.max))
    const problems = [
      invalid.length ? `已忽略无法识别的“${invalid.join('、')}”` : '',
      clamped ? `超出范围的已调整到 ${option.min}–${option.max} 秒` : '',
    ].filter(Boolean)
    setProblem(problems.length ? problems.join('；') : undefined)
    if (JSON.stringify(times) !== JSON.stringify(value)) onChange(times)
  }

  return (
    <div className="times-field">
      <label className="field-label" htmlFor={id}>{option.label}</label>
      <input id={id} className="control" inputMode="decimal" placeholder="例如 60, 120（秒）"
        value={draft ?? value.join(', ')} title={option.desc} aria-describedby={`${id}-desc`}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={(event) => { if (draft !== null) commit(event.currentTarget.value) }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') { event.preventDefault(); commit(event.currentTarget.value) }
          if (event.key === 'Escape') setDraft(null)
        }} />
      <p className="secondary" id={`${id}-desc`} role={problem ? 'status' : undefined}>
        {problem ?? option.desc}
      </p>
      {value.length > 0 && (
        <div className="chip-row" aria-label={`${option.label}：${value.join('、')} 秒`}>
          {value.map((time, index) => (
            <button key={`${time}-${index}`} className="time-chip" aria-label={`移除 ${time} 秒`}
              onClick={() => onChange(value.filter((_, i) => i !== index))}>
              {time} 秒 <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
