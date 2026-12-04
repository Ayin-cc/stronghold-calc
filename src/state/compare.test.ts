import { beforeEach, describe, expect, it } from 'vitest'
import { comparisonJob } from '../calc/useComparisons'
import type { Calculation } from '../calc/types'
import { operatorById } from '../data'
import {
  buildRows, comparableKey, defaultPinName, delta, deltaTone, METRICS, MAX_PINS, metricValue, reconcileActive, sortRows, stripView, usePinStore, withView,
  type CompareRow,
} from './compare'
import { defaultConfig, normalizeConfig, reviseConfig } from './config'

/** 只含指标需要的字段的假结果。 */
function fake(avg: number, kill: number): Calculation {
  return {
    result: {
      normal: { dps: avg / 2, components: [] }, skill: { dps: avg * 2, components: [] },
      cycle: { spRecoverSec: 10, skillDurationSec: 5, avgDps: avg },
      totalDamage: { durationSec: 180, value: avg * 180 }, killTimeSec: kill,
      timeline: { casts: [3], ends: [8], firstCast: 3, window: 180 },
    },
    curve: [[0, 0], [180, avg * 180]], timeline: undefined, window: 180, speed: 2,
  } as unknown as Calculation
}

const operator = operatorById.get(defaultConfig.charId)!
const s2 = reviseConfig(defaultConfig, { skillId: operator.skillIds[1]! })
const s1 = reviseConfig(defaultConfig, { skillId: operator.skillIds[0]! })

beforeEach(() => usePinStore.setState({ pins: [], activeId: undefined }))

describe('对比项', () => {
  it('新建总是新增一项并选中它，视图字段（窗口、到击杀、倍速）不保存', () => {
    const { create } = usePinStore.getState()
    const first = create({ ...defaultConfig, durationSec: 300, toKill: true, speed: 1 })!
    expect(first.config).toEqual(stripView(defaultConfig))
    const copy = create(defaultConfig)!
    expect(copy.id).not.toBe(first.id)
    expect(usePinStore.getState()).toMatchObject({ activeId: copy.id })
    expect(usePinStore.getState().pins).toHaveLength(2)
    expect(comparableKey({ ...defaultConfig, durationSec: 60 })).toBe(comparableKey(defaultConfig))
  })

  it('修改只改选中项；只改视图字段不算修改', () => {
    const { create, update } = usePinStore.getState()
    const a = create(s1)!
    const b = create(s2)!
    update(b.id, { ...s2, durationSec: 600 })
    expect(usePinStore.getState().pins[1]).toBe(usePinStore.getState().pins.find((p) => p.id === b.id))
    expect(usePinStore.getState().pins[1]!.config).toBe(b.config)
    update(b.id, s1)
    const pins = usePinStore.getState().pins
    expect(pins.find((p) => p.id === b.id)!.config.skillId).toBe(s1.skillId)
    expect(pins.find((p) => p.id === a.id)!.config).toBe(a.config)
  })

  it('配置被外部替换（链接、前进后退）时改选相同的一项，没有就取消选中', () => {
    const { create } = usePinStore.getState()
    const a = create(s1)!
    create(s2)
    reconcileActive({ ...s1, durationSec: 300 })
    expect(usePinStore.getState().activeId).toBe(a.id)
    reconcileActive(normalizeConfig({ ...defaultConfig, flatAtk: 99 }))
    expect(usePinStore.getState().activeId).toBeUndefined()
  })

  it(`最多 ${MAX_PINS} 个，颜色槽位在移除后复用；移除选中项后取消选中`, () => {
    const { create, remove } = usePinStore.getState()
    const pins = [60, 61, 62, 63, 64, 65].map((flatAtk) => create(normalizeConfig({ ...defaultConfig, flatAtk }))!)
    expect(pins.map((p) => p.color)).toEqual([0, 1, 2, 3, 4, 5])
    expect(create(defaultConfig)).toBeUndefined()
    remove(pins[2]!.id)
    expect(create(defaultConfig)!.color).toBe(2)
    remove(usePinStore.getState().activeId!)
    expect(usePinStore.getState().activeId).toBeUndefined()
  })

  it('重命名去掉首尾空白，清空恢复默认名', () => {
    const { create, rename } = usePinStore.getState()
    const { id } = create(defaultConfig)!
    rename(id, '  主力  ')
    expect(usePinStore.getState().pins[0]!.name).toBe('主力')
    rename(id, '   ')
    expect(usePinStore.getState().pins[0]!.name).toBeUndefined()
    expect(buildRows(defaultConfig, undefined, usePinStore.getState().pins, {}, id)[0]!.name).toBe(defaultPinName(defaultConfig))
  })

  it('载入时沿用当前视图', () => {
    const loaded = withView(stripView(s2), { durationSec: 300, toKill: true, speed: 1 })
    expect(loaded).toMatchObject({ skillId: s2.skillId, durationSec: 300, toKill: true, speed: 1 })
  })
})

describe('对比行', () => {
  it('选中项用当前结果；没有选中项时在最前加“未保存”行', () => {
    const { create } = usePinStore.getState()
    const a = create(s1)!
    const b = create(s2)!
    const current = fake(100, 50)
    const other = fake(200, 25)
    const rows = buildRows(s2, current, usePinStore.getState().pins, { [a.id]: other, [b.id]: fake(1, 1) }, b.id)
    expect(rows.map((r) => [r.id, r.selected])).toEqual([[a.id, false], [b.id, true]])
    expect(rows[1]!.calculation).toBe(current)
    expect(rows[0]!.calculation).toBe(other)

    const unsaved = buildRows(defaultConfig, current, usePinStore.getState().pins, {}, undefined)
    expect(unsaved[0]).toMatchObject({ id: 'current', kind: 'current', selected: true })
    expect(unsaved).toHaveLength(3)
  })

  it('涨跌按相对选中项的比例；基准缺失或为 0 时不给', () => {
    expect(delta(150, 100)).toBeCloseTo(0.5)
    expect(delta(50, 100)).toBeCloseTo(-0.5)
    expect(delta(1, 0)).toBeUndefined()
    expect(delta(undefined, 1)).toBeUndefined()
  })

  it('越久越差的指标（击杀用时等）增加记为更差，符号不变', () => {
    expect(deltaTone(0.75)).toBe('good')
    expect(deltaTone(-0.2)).toBe('bad')
    expect(deltaTone(0.75, true)).toBe('bad')
    expect(deltaTone(-0.4, true)).toBe('good')
    expect(deltaTone(0.0001, true)).toBe('same')
    expect(METRICS.filter((m) => m.lowerIsBetter).map((m) => m.key)).toEqual(['kill', 'first', 'recover'])
  })

  it('指标取自结果，不可击杀（无穷）时视为缺失', () => {
    const calc = fake(100, Infinity)
    expect(metricValue(calc, 'skill')).toBe(200)
    expect(metricValue(calc, 'total')).toBe(18000)
    expect(metricValue(calc, 'first')).toBe(3)
    expect(metricValue(calc, 'kill')).toBeUndefined()
  })

  it('按列排序，缺值排最后，同值保持原顺序；不排序时保持钉住顺序', () => {
    const row = (id: string, calculation?: Calculation) => ({ id, calculation }) as CompareRow
    const rows = [row('a', fake(100, 30)), row('b'), row('c', fake(300, 10)), row('d', fake(100, 20))]
    expect(sortRows(rows, { key: 'total', dir: 'desc' }).map((r) => r.id)).toEqual(['c', 'a', 'd', 'b'])
    expect(sortRows(rows, { key: 'kill', dir: 'asc' }).map((r) => r.id)).toEqual(['c', 'd', 'a', 'b'])
    expect(sortRows(rows, null)).toBe(rows)
  })
})

describe('对比项计算输入', () => {
  it('按当前视图的窗口（可为非整数）与倍速换算成逻辑秒', () => {
    const pin = usePinStore.getState().create(s2)!
    const job = comparisonJob(pin, { window: 735.5, speed: 2 })
    expect(job.input.durationSec).toBe(1471)
    expect(job.options).toEqual({ speed: 2 })
    expect(job.input.skillId).toBe(s2.skillId)
    expect(comparisonJob(pin, { window: 120, speed: 1 }).input.durationSec).toBe(120)
  })
})
