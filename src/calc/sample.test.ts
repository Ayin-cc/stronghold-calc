import { describe, expect, it } from 'vitest'
import { calculate } from '@engine/index.ts'
import { defaultConfig } from '../state/config'
import { runCalculation, sampleTimes } from './sample'

describe('曲线采样时间', () => {
  it('在 180 秒内每秒取一点并保留小数终点', () => {
    expect(sampleTimes(4.5)).toEqual([0, 1, 2, 3, 4, 4.5])
    expect(sampleTimes(180)).toEqual(Array.from({ length: 181 }, (_, index) => index))
  })

  it.each([181, 300, 598, 600, 1495])('长窗口 %i 秒包含端点，且最多 300 点', (duration) => {
    const times = sampleTimes(duration)
    expect(times[0]).toBe(0)
    expect(times.at(-1)).toBe(duration)
    expect(times.length).toBeLessThanOrEqual(300)
    expect(times[1]).toBeGreaterThanOrEqual(2)
    expect(times[1]).toBeLessThanOrEqual(5)
    expect(times).toEqual([...new Set(times)])
  })

  it('拒绝非法时长', () => {
    expect(() => sampleTimes(Infinity)).toThrow(RangeError)
    expect(() => sampleTimes(-1)).toThrow(RangeError)
  })
})

it('在 Node 中直接计算默认配置，曲线与真实引擎结果一致', () => {
  const { result, curve, timeline } = runCalculation(defaultConfig)
  expect(curve[0]).toEqual([0, 0])
  expect(curve[120]).toEqual([120, calculate({ ...defaultConfig, durationSec: 120 }).totalDamage.value])
  expect(curve.at(-1)).toEqual([180, result.totalDamage.value])
  expect(curve.length).toBeLessThanOrEqual(300)
  expect(result.totalDamage.value).toBeGreaterThan(0)
  expect(timeline).toEqual(result.timeline)
})

it('2 倍速：引擎跑逻辑秒，曲线、时间轴与 DPS 换算为现实时间', () => {
  const logical = runCalculation({ ...defaultConfig, durationSec: 360 })
  const real = runCalculation({ ...defaultConfig, durationSec: 360 }, { speed: 2 })
  expect(real.window).toBe(180)
  expect(real.speed).toBe(2)
  // 同一段逻辑时间的总伤不变，只是只用了一半的现实时间。
  expect(real.result.totalDamage).toEqual({ durationSec: 180, value: logical.result.totalDamage.value })
  expect(real.curve.at(-1)).toEqual([180, logical.result.totalDamage.value])
  expect(real.curve[60]).toEqual([60, logical.curve.find(([t]) => t === 120)![1]])
  expect(real.result.skill!.dps).toBeCloseTo(logical.result.skill!.dps * 2, 9)
  expect(real.result.normal.components[0]!.hitsPerSec).toBeCloseTo(logical.result.normal.components[0]!.hitsPerSec * 2, 9)
  expect(real.result.normal.stats.attackInterval).toBe(logical.result.normal.stats.attackInterval)
  expect(real.result.killTimeSec).toBeCloseTo(logical.result.killTimeSec / 2, 9)
  expect(real.timeline!.casts).toEqual(logical.timeline!.casts.map((t) => t / 2))
})
