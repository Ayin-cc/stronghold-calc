import type { CalcResult } from '@engine/types.ts'
import type { CurvePoint } from './types'

export interface Interval {
  start: number
  end: number
}

/**
 * 把引擎的开技/结束事件配成技能期区间。第 i 次开技取其后第一个未用过、且不晚于下一次开技的结束；
 * 没有对应结束时（窗口末仍在技能期、或技能一直持续）延续到下一次开技或窗口末。
 */
export function skillIntervals(timeline: CalcResult['timeline'], window: number): Interval[] {
  if (!timeline) return []
  const casts = [...timeline.casts].filter((t) => t <= window).sort((a, b) => a - b)
  const ends = [...timeline.ends].sort((a, b) => a - b)
  let j = 0
  return casts.map((start, i) => {
    while (j < ends.length && ends[j]! < start) j++
    const next = casts[i + 1] ?? Infinity
    const end = j < ends.length && ends[j]! <= next ? ends[j++]! : Math.min(next, window)
    return { start, end: Math.min(end, window) }
  })
}

export function inIntervals(intervals: Interval[], time: number) {
  return intervals.some(({ start, end }) => time >= start && (time < end || (start === end && time === start)))
}

/** 曲线上任意时刻的累计伤害（线性插值，越界取端点）。 */
export function interpolate(curve: CurvePoint[], time: number): number {
  if (!curve.length) return 0
  if (time <= curve[0]![0]) return curve[0]![1]
  for (let i = 1; i < curve.length; i++) {
    const [t1, d1] = curve[i]!
    if (time <= t1) {
      const [t0, d0] = curve[i - 1]!
      return t1 === t0 ? d1 : d0 + (d1 - d0) * (time - t0) / (t1 - t0)
    }
  }
  return curve.at(-1)![1]
}

/** 相邻采样点差分得到的瞬时 DPS，画在区间右端。 */
export function instantDps(curve: CurvePoint[]): CurvePoint[] {
  return curve.slice(1).map(([t, d], i) => {
    const [t0, d0] = curve[i]!
    return [t, t > t0 ? (d - d0) / (t - t0) : 0]
  })
}

/** 截至每个采样时刻、最近 span 秒的平均 DPS（开场不足 span 秒时按已过时间平均）。 */
export function movingDps(curve: CurvePoint[], span = 10): CurvePoint[] {
  return curve.slice(1).map(([t, d]) => {
    const from = Math.max(0, t - span)
    return [t, (d - interpolate(curve, from)) / (t - from)]
  })
}

/** 某一秒的 DPS：[t-1, t] 内的累计伤害差（开场取 [0, t]）。 */
export function dpsAt(curve: CurvePoint[], time: number): number {
  const from = Math.max(0, time - 1)
  return time > from ? (interpolate(curve, time) - interpolate(curve, from)) / (time - from) : 0
}

const integer = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 })

/** 坐标轴用：一万以上用“万”，保留到有意义的位数。 */
export function formatWan(value: number): string {
  const abs = Math.abs(value)
  if (abs < 1e4) return integer.format(value)
  const wan = value / 1e4
  const digits = abs >= 1e6 ? 0 : abs >= 1e5 ? 1 : 2
  return `${Number(wan.toFixed(digits)).toLocaleString('zh-CN')} 万`
}

export const formatInteger = (value: number) => integer.format(value)
export const formatSeconds = (value: number) =>
  `${Number(value.toFixed(1)).toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} 秒`
