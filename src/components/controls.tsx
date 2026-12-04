import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export function ImageTile({ name, path, className = 'operator-avatar' }: {
  name: string
  path?: string | null
  className?: string
}) {
  return (
    <span className={className} aria-hidden="true">
      {name[0]}
      {path && <img key={path} src={`/${path}`} alt="" loading="lazy"
        onError={(event) => { event.currentTarget.hidden = true }} />}
    </span>
  )
}

export function SidebarSection({ title, children, sectionRef }: {
  title: string
  children: ReactNode
  sectionRef?: React.Ref<HTMLDetailsElement>
}) {
  const key = `stronghold-calc:section:${title}`
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(key) !== 'closed' } catch { return true }
  })
  return (
    <details ref={sectionRef} className="sidebar-section" open={open} onToggle={(event) => {
      const expanded = event.currentTarget.open
      setOpen(expanded)
      try { localStorage.setItem(key, expanded ? 'open' : 'closed') } catch { /* Storage may be blocked. */ }
    }}>
      <summary className="label">{title}</summary>
      <div className="sidebar-fields">{children}</div>
    </details>
  )
}

export function Segments<T extends string | number>({ label, value, options, onChange }: {
  label: string
  value: T
  options: ReadonlyArray<{ value: T; label: ReactNode }>
  onChange: (value: T) => void
}) {
  const name = useId()
  return (
    <div className="segments" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label key={option.value}>
          <input type="radio" name={name} checked={option.value === value}
            onChange={() => onChange(option.value)} />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  )
}

export function Toggle({ label, checked, description, onChange }: {
  label: string
  checked: boolean
  description?: string
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <label className="toggle-row">
      <span>{label}</span>
      <input className="toggle" type="checkbox" role="switch" checked={checked} aria-label={label}
        aria-describedby={description ? id : undefined}
        onChange={(event) => onChange(event.currentTarget.checked)} />
      {description && <span className="control-tooltip" id={id} role="tooltip">{description}</span>}
    </label>
  )
}

export function NumberField({ label, value, min = 0, max = Number.MAX_SAFE_INTEGER, onChange, description, alongside }: {
  label: string
  value: number
  min?: number
  max?: number
  onChange: (value: number) => void
  description?: string
  alongside?: ReactNode
}) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const [limit, setLimit] = useState<{ value: number; edge: string }>()
  const dragging = useRef<{ x: number; value: number } | null>(null)
  const warning = limit?.value === value ? limit.edge : undefined

  function apply(number: number) {
    setDraft(null)
    if (!Number.isFinite(number)) return
    const clamped = Math.max(min, Math.min(max, Math.trunc(number)))
    setLimit(number < min || number > max
      ? { value: clamped, edge: number < min ? '最小值' : '最大值' }
      : undefined)
    if (clamped !== value) onChange(clamped)
  }

  return (
    <div className="number-field">
      <div className="number-line">
        <label htmlFor={id} className="field-label scrub-label" title={description ?? '按住左右拖动调值'}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            dragging.current = { x: event.clientX, value }
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={(event) => {
            const start = dragging.current
            if (!start) return
            const delta = Math.trunc((event.clientX - start.x) / 4)
            if (delta || start.value !== value) apply(start.value + delta)
          }}
          onLostPointerCapture={() => { dragging.current = null }}>
          {label}
        </label>
        {alongside}
        <input className="control number-control" id={id} type="number" min={min} max={max} step={1}
          value={draft ?? value} title={description}
          aria-describedby={warning ? `${id}-limit` : undefined}
          onChange={(event) => {
            const { value: text, valueAsNumber: number } = event.currentTarget
            setDraft(text)
            setLimit(undefined)
            if (Number.isInteger(number) && number >= min && number <= max && number !== value) onChange(number)
          }}
          onBlur={(event) => { if (draft !== null) apply(event.currentTarget.valueAsNumber) }}
          onKeyDown={(event) => {
            const { key, shiftKey, currentTarget } = event
            if (key === 'Enter') {
              event.preventDefault()
              apply(currentTarget.valueAsNumber)
            } else if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowRight' || key === 'ArrowLeft') {
              event.preventDefault()
              const direction = key === 'ArrowUp' || key === 'ArrowRight' ? 1 : -1
              apply(value + direction * (shiftKey ? 10 : 1))
            }
          }} />
      </div>
      {warning && <p className="secondary" role="status" id={`${id}-limit`}>已调整为{warning} {value.toLocaleString('zh-CN')}</p>}
    </div>
  )
}

export function Modal({ title, className, onDismiss, children }: {
  title: string
  className: string
  onDismiss: () => void
  children: (close: () => void) => ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()

  useLayoutEffect(() => {
    const element = dialog.current!
    if (!element.open) element.showModal()
    element.querySelector('input')?.focus()
  }, [])

  function close() {
    dialog.current?.close()
    onDismiss()
  }

  return (
    <dialog ref={dialog} className={`flyout ${className}`} aria-labelledby={id}
      onCancel={(event) => { event.preventDefault(); close() }}
      onClick={(event) => { if (event.target === event.currentTarget) close() }}>
      <div className="flyout-content">
        <header className="flyout-header">
          <h2 id={id}>{title}</h2>
          <button className="icon-control" onClick={close} aria-label="关闭">×</button>
        </header>
        {children(close)}
      </div>
    </dialog>
  )
}
