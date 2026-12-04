import { calculate } from '@engine/index.ts'
import { toRealTime } from './realtime'
import { DEFAULT_DURATION_SEC, type CalcInput, type CalcResult, type Calculation, type CurvePoint, type RunOptions } from './types'

const MAX_POINTS = 300
/** “到击杀”的探测上限（逻辑秒）与无法击杀时的退回窗口（现实秒）。 */
export const KILL_PROBE_SEC = 1800
export const KILL_FALLBACK_SEC = 600

export function sampleTimes(durationSec: number): number[] {
  if (!Number.isFinite(durationSec) || durationSec < 0) {
    throw new RangeError('时间窗口必须为有限非负数')
  }
  if (durationSec === 0) return [0]

  const step = durationSec <= 180 ? 1 : Math.max(2, Math.ceil(durationSec / (MAX_POINTS - 1)))
  const segments = Math.min(Math.ceil(durationSec / step), MAX_POINTS - 1)
  return [...Array.from({ length: segments }, (_, index) => index * step), durationSec]
}

function calculateAt(input: CalcInput, durationSec: number): CalcResult {
  const result = calculate({ ...input, durationSec })
  if (!result) throw new Error('引擎未返回计算结果')
  return result
}

/** 返回现实秒的窗口（输入的 durationSec 为逻辑秒）。 */
export function resolveWindow(input: CalcInput, { toKill, speed = 1 }: RunOptions = {}): number {
  if (!toKill) return (input.durationSec ?? DEFAULT_DURATION_SEC * speed) / speed
  const kill = calculateAt(input, KILL_PROBE_SEC).killTimeSec / speed
  return Number.isFinite(kill) ? Math.min(KILL_PROBE_SEC / speed, Math.max(10, Math.ceil(kill * 1.05))) : KILL_FALLBACK_SEC
}

export function runCalculation(input: CalcInput, options: RunOptions = {}): Calculation {
  const speed = options.speed ?? 1
  const window = resolveWindow(input, options)
  const durationSec = window * speed
  const times = sampleTimes(window)
  const raw = calculateAt(input, durationSec)
  const curve = times.map((time): CurvePoint => {
    if (time === 0) return [0, 0]
    const sample = time === window ? raw : calculateAt(input, time * speed)
    return [time, sample.totalDamage.value]
  })
  const result = toRealTime(raw, speed)
  return { result, curve, timeline: result.timeline, window, speed }
}
