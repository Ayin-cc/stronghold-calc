import { describe, expect, it } from 'vitest'
import { dpsAt, formatWan, inIntervals, instantDps, interpolate, movingDps, skillIntervals } from './series'
import type { CurvePoint } from './types'

describe('skillIntervals', () => {
  it('按顺序配对开技与结束，末次未结束的延续到窗口末', () => {
    expect(skillIntervals({ casts: [32, 94, 156], ends: [57, 119], firstCast: 32, window: 180 }, 180))
      .toEqual([{ start: 32, end: 57 }, { start: 94, end: 119 }, { start: 156, end: 180 }])
  })
  it('一直持续的技能（无结束事件）到窗口末；超出窗口的开技丢弃', () => {
    expect(skillIntervals({ casts: [40, 300], ends: [], firstCast: 40, window: 180 }, 180)).toEqual([{ start: 40, end: 180 }])
  })
  it('充能技能的结束不会配给更晚的开技', () => {
    expect(skillIntervals({ casts: [0, 2.6, 10.2], ends: [1.6, 4.2, 11.8], firstCast: 0, window: 20 }, 20))
      .toEqual([{ start: 0, end: 1.6 }, { start: 2.6, end: 4.2 }, { start: 10.2, end: 11.8 }])
  })
  it('缺失结束时截到下一次开技，没有 timeline 时为空', () => {
    expect(skillIntervals({ casts: [5, 9], ends: [12], firstCast: 5, window: 20 }, 20))
      .toEqual([{ start: 5, end: 9 }, { start: 9, end: 12 }])
    expect(skillIntervals(undefined, 180)).toEqual([])
  })
  it('inIntervals 左闭右开', () => {
    const intervals = [{ start: 10, end: 20 }]
    expect([9.9, 10, 19.9, 20].map((t) => inIntervals(intervals, t))).toEqual([false, true, true, false])
  })
})

describe('曲线换算', () => {
  const curve: CurvePoint[] = [[0, 0], [1, 100], [2, 300], [4, 700]]
  it('插值与越界', () => {
    expect(interpolate(curve, 1.5)).toBe(200)
    expect(interpolate(curve, 3)).toBe(500)
    expect(interpolate(curve, 9)).toBe(700)
  })
  it('瞬时 DPS 为相邻点差分', () => {
    expect(instantDps(curve)).toEqual([[1, 100], [2, 200], [4, 200]])
  })
  it('滑动平均开场按已过时间、之后按 span 秒', () => {
    expect(movingDps(curve, 2)).toEqual([[1, 100], [2, 150], [4, 200]])
    expect(dpsAt(curve, 3)).toBe(200)
    expect(dpsAt(curve, 0.5)).toBe(100)
  })
  it('万为单位', () => {
    expect(formatWan(9999)).toBe('9,999')
    expect(formatWan(45000)).toBe('4.5 万')
    expect(formatWan(1_215_000)).toBe('122 万')
    expect(formatWan(250_000)).toBe('25 万')
  })
})

import { prettyLabel } from '../components/Derivation'
describe('推导标签', () => {
  it('无标签修正按来源命名，基础字段换成中文，其余原样', () => {
    expect(prettyLabel({ label: 'atk:pct', source: 'skill:skchr_morphs_3' })).toBe('技能 · 攻击力百分比')
    expect(prettyLabel({ label: '基础attackInterval', source: 'operator:attributes' })).toBe('基础攻击间隔')
    expect(prettyLabel({ label: '模组：SOC-X 3 级', source: 'uniequip' })).toBe('模组：SOC-X 3 级')
  })
})
