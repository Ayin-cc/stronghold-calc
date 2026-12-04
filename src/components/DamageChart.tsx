import { useEffect, useMemo, useRef, useState } from 'react'
import * as echarts from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, MarkAreaComponent, MarkLineComponent, MarkPointComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { Calculation, CurvePoint } from '../calc/types'
import {
  dpsAt, formatInteger, formatSeconds, formatWan, inIntervals, instantDps, interpolate, movingDps, skillIntervals,
  type Interval,
} from '../calc/series'
import { prefersReducedMotion } from './KpiStrip'

echarts.use([LineChart, GridComponent, TooltipComponent, MarkAreaComponent, MarkLineComponent, MarkPointComponent, CanvasRenderer])

export type ChartMode = 'total' | 'dps'

/** 被钉住的配置（第 4 期）：名称、调色板颜色与曲线。 */
export interface ChartOverlay {
  id: string
  name: string
  color: string
  curve: CurvePoint[]
}

/** 与泳道共用的横向留白，保证两者时间轴对齐。 */
export const CHART_GRID = { left: 64, right: 24 }
/** Boss 血量超过窗口最高伤害的这个倍数时不撑高坐标轴，改为文字说明。 */
const HP_AXIS_LIMIT = 1.6

function token(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)

/** 画布不认 CSS 变量：把 var(--x) 解析成实际颜色。 */
function resolveColor(color: string) {
  const match = /^var\((--[\w-]+)\)$/.exec(color)
  return match ? token(match[1]!) || color : color
}

export function DamageChart({ calculation, hp, mode, overlays = [], intervals: given }: {
  calculation: Calculation
  hp?: number
  mode: ChartMode
  overlays?: ChartOverlay[]
  intervals?: Interval[]
}) {
  const host = useRef<HTMLDivElement>(null)
  const chart = useRef<echarts.ECharts>(null)
  const [compact, setCompact] = useState(false)
  const { curve, window, result } = calculation
  const intervals = useMemo(() => given ?? skillIntervals(calculation.timeline, window), [given, calculation.timeline, window])
  const maxDamage = Math.max(curve.at(-1)?.[1] ?? 0, ...overlays.map((o) => o.curve.at(-1)?.[1] ?? 0))
  const hpOnAxis = mode === 'total' && hp !== undefined && hp > 0 && hp <= maxDamage * HP_AXIS_LIMIT
  const kill = Number.isFinite(result.killTimeSec) && result.killTimeSec <= window ? result.killTimeSec : undefined

  useEffect(() => {
    const element = host.current!
    const instance = echarts.init(element, undefined, { renderer: 'canvas' })
    chart.current = instance
    const observer = new ResizeObserver(([entry]) => {
      setCompact(entry!.contentRect.width < 420)
      instance.resize()
    })
    observer.observe(element)
    return () => { observer.disconnect(); instance.dispose(); chart.current = null }
  }, [])

  useEffect(() => {
    const instance = chart.current
    if (!instance) return
    const c = {
      accent: token('--accent'), accentSoft: token('--accent-soft'), danger: token('--danger'),
      text2: token('--text-2'), text3: token('--text-3'), line: token('--line'), lineStrong: token('--line-strong'),
      panel: token('--bg'),
    }
    const animation = !prefersReducedMotion()
    const own = mode === 'total' ? curve : movingDps(curve)
    const markArea = {
      silent: true, itemStyle: { color: c.accentSoft },
      data: intervals.map(({ start, end }) => [{ xAxis: start }, { xAxis: Math.max(end, start + window / 600) }]),
    }
    const markLine = mode === 'total' && hpOnAxis ? {
      silent: true, symbol: 'none', animation: false,
      lineStyle: { type: 'dashed', color: c.danger, width: 1 },
      label: { formatter: `Boss ${formatInteger(hp!)}`, position: 'insideStartTop', color: c.danger, fontSize: 11 },
      data: [{ yAxis: hp }],
    } : mode === 'dps' && kill !== undefined ? {
      silent: true, symbol: 'none', animation: false,
      lineStyle: { type: 'dashed', color: c.danger, width: 1 },
      label: { formatter: `击杀 ${formatSeconds(kill)}`, position: 'insideEndTop', color: c.danger, fontSize: 11 },
      data: [{ xAxis: kill }],
    } : undefined
    const markPoint = mode === 'total' && hpOnAxis && kill !== undefined ? {
      symbol: 'circle', symbolSize: 8, animation: false,
      itemStyle: { color: c.danger, borderColor: c.panel, borderWidth: 2 },
      label: { formatter: `击杀 ${formatSeconds(kill)}`, position: kill > window * 0.8 ? 'left' : 'right', color: c.danger, fontSize: 11, distance: 8 },
      data: [{ coord: [kill, hp] }],
    } : undefined

    const series: echarts.EChartsCoreOption['series'] = [
      ...(mode === 'dps' ? [{
        id: 'instant', name: '瞬时 DPS', type: 'line', data: instantDps(curve), showSymbol: false, step: 'end',
        lineStyle: { width: 1, color: c.accent, opacity: 0.35 }, itemStyle: { color: c.accent }, z: 1,
      }] : []),
      {
        id: 'current', name: mode === 'total' ? '累计伤害' : '10 秒平均 DPS', type: 'line', data: own, showSymbol: false,
        lineStyle: { width: 2, color: c.accent }, itemStyle: { color: c.accent }, z: 3,
        areaStyle: mode === 'total' ? { color: c.accent, opacity: 0.06 } : undefined,
        markArea, markLine, markPoint,
      },
      ...overlays.map((overlay) => ({
        id: `overlay-${overlay.id}`, name: overlay.name, type: 'line',
        data: mode === 'total' ? overlay.curve : movingDps(overlay.curve), showSymbol: false,
        lineStyle: { width: 1.25, color: resolveColor(overlay.color), opacity: 0.55 },
        itemStyle: { color: resolveColor(overlay.color) }, z: 2,
        emphasis: { disabled: true },
      })),
    ]

    instance.setOption({
      animation, animationDuration: 200, animationDurationUpdate: 200, animationEasingUpdate: 'cubicOut',
      textStyle: { fontFamily: 'inherit' },
      grid: { left: CHART_GRID.left, right: CHART_GRID.right, top: 24, bottom: 28 },
      xAxis: {
        type: 'value', min: 0, max: window, splitNumber: compact ? 4 : 5, splitLine: { show: false },
        axisLine: { lineStyle: { color: c.lineStrong } }, axisTick: { show: false },
        axisLabel: { color: c.text3, fontSize: 11, hideOverlap: true, formatter: (v: number) => `${v}` + (v === window ? ' 秒' : '') },
      },
      yAxis: {
        type: 'value', min: 0,
        max: mode === 'total' && hpOnAxis && hp! > maxDamage ? Math.ceil(hp! * 1.08) : undefined,
        splitNumber: 4, splitLine: { lineStyle: { color: c.line } },
        axisLabel: { color: c.text3, fontSize: 11, formatter: (v: number) => formatWan(v) },
      },
      tooltip: {
        trigger: 'axis', triggerOn: globalThis.matchMedia('(pointer: coarse)').matches ? 'click' : 'mousemove|click',
        confine: true, transitionDuration: 0,
        backgroundColor: c.panel, borderColor: c.lineStrong, borderWidth: 1,
        padding: [8, 10], textStyle: { color: token('--text'), fontSize: 12 },
        extraCssText: 'box-shadow: 0 12px 32px rgba(0,0,0,0.55); border-radius: 8px;',
        axisPointer: { type: 'line', lineStyle: { color: c.lineStrong, width: 1 } },
        formatter: (raw: unknown) => {
          const params = (Array.isArray(raw) ? raw : [raw]) as { axisValue: number }[]
          const time = Number(params[0]?.axisValue ?? 0)
          const phase = intervals.length ? inIntervals(intervals, time) ? '技能期' : '非技能期' : result.skill ? '常驻' : '无技能'
          const rows: [string, string, string?][] = [
            ['累计伤害', formatInteger(interpolate(curve, time))],
            ['该秒 DPS', formatInteger(dpsAt(curve, time))],
            ...overlays.map((o): [string, string, string] => [o.name,
              formatInteger(mode === 'total' ? interpolate(o.curve, time) : dpsAt(o.curve, time)), resolveColor(o.color)]),
          ]
          return `<div class="chart-tip"><div class="chart-tip-title">${formatSeconds(time)} · ${phase}</div>` +
            rows.map(([k, v, color]) => `<div class="chart-tip-row"${color ? ` style="--tip-color:${escapeHtml(color)}" data-overlay` : ''}>` +
              `<span>${escapeHtml(k)}</span><b>${v}</b></div>`).join('') + '</div>'
        },
      },
      series,
    }, { replaceMerge: ['series'] })
  }, [curve, window, intervals, mode, hp, hpOnAxis, kill, maxDamage, overlays, result.skill, compact])

  return (
    <div className="chart-wrap">
      <div ref={host} className="chart-canvas" role="img"
        aria-label={`${mode === 'total' ? '累计伤害' : 'DPS'}随时间变化，窗口 ${window} 秒` +
          (kill !== undefined ? `，${formatSeconds(kill)}击杀` : '')} />
      {mode === 'total' && hp !== undefined && hp > 0 && !hpOnAxis && (
        <p className="chart-note">
          Boss 血量 {formatInteger(hp)}，窗口内总伤只到 {(maxDamage / hp * 100).toFixed(1)}%；选“到击杀”查看交点。
        </p>
      )}
    </div>
  )
}
