import { useEffect, useRef, useState } from 'react'
import { animate } from 'motion'
import { headlineOf } from '@engine-ui/headline.ts'
import type { CalcResult } from '@engine/types.ts'
import { formatInteger } from '../calc/series'

const seconds = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

export function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** 数值变化时 200ms 滚动过渡；减少动态效果时直接跳到新值。 */
function RollingNumber({ value, format }: { value: number; format: (value: number) => string }) {
  const [shown, setShown] = useState(value)
  const current = useRef(value)
  useEffect(() => {
    if (!Number.isFinite(value) || !Number.isFinite(current.current) || prefersReducedMotion()) {
      current.current = value
      setShown(value)
      return
    }
    const controls = animate(current.current, value, {
      duration: 0.2, ease: [0.2, 0, 0, 1],
      onUpdate: (latest) => { current.current = latest; setShown(latest) },
    })
    return () => controls.stop()
  }, [value])
  return <>{format(shown)}</>
}

export function KpiStrip({ result, window, hp, pending }: {
  result?: CalcResult
  window: number
  hp?: number
  pending: boolean
}) {
  const killable = result && Number.isFinite(result.killTimeSec)
  const windowLabel = `${window} 秒窗口`
  const items: { label: string; value?: number; caption: string; format?: (v: number) => string; unit?: string }[] = [
    { label: '循环平均 DPS', value: result && headlineOf(result).value, caption: windowLabel },
    { label: '技能期 DPS', value: result?.skill?.dps, caption: result && !result.skill ? '无技能期' : '每秒伤害' },
    { label: '非技能期 DPS', value: result?.normal.dps, caption: '每秒伤害' },
    { label: '窗口总伤', value: result?.totalDamage.value, caption: windowLabel },
    { label: '击杀用时', value: killable ? result.killTimeSec : undefined, unit: '秒',
      format: (v) => seconds.format(v),
      caption: result && !killable ? '无法击杀' : hp ? `Boss ${formatInteger(hp)} HP` : '秒' },
  ]
  const approx = result?.accuracy === 'approx'
  const reasons = result ? [...result.notes].slice(0, 6) : []

  return (
    <div className="kpi-wrap">
      <dl className="kpi-strip" data-pending={pending} data-initial={pending && !result}>
        {items.map((item, index) => (
          <div className="kpi" key={item.label}>
            <dt className="label">
              {item.label}
              {approx && index === 0 && (
                <span className="approx-badge" tabIndex={0} aria-describedby="approx-reasons">
                  近似
                  <span className="approx-tooltip" role="tooltip" id="approx-reasons">
                    {reasons.length ? reasons.map((reason) => <span key={reason}>{reason.replace(/^近似：/, '')}</span>)
                      : <span>部分机制按近似模型计算，详见计算过程。</span>}
                  </span>
                </span>
              )}
            </dt>
            <dd className="kpi-value">
              {item.value === undefined || !Number.isFinite(item.value) ? '—'
                : <RollingNumber value={item.value} format={item.format ?? formatInteger} />}
              {item.unit && item.value !== undefined && <small> {item.unit}</small>}
            </dd>
            <dd className="secondary">{item.caption}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
