import { create } from 'zustand'
import { headlineOf } from '@engine-ui/headline.ts'
import type { Calculation } from '../calc/types'
import { bossById, modeById, modeLabel, operatorById } from '../data'
import { decodeConfig, encodeConfig } from './codec'
import { defaultConfig, normalizeConfig, type Config } from './config'

export const MAX_PINS = 6
const STORAGE_KEY = 'stronghold-calc:pins'

export interface Pin {
  id: string
  /** 用户起的名字；空时用默认名。 */
  name?: string
  /** 不含视图字段（窗口、到击杀、倍速）。 */
  config: Config
  /** 调色板序号 0–5（--compare-1 … --compare-6）。 */
  color: number
}

/** 窗口、到击杀、倍速属于视图：对比时所有项统一用当前视图。 */
export function stripView(config: Config): Config {
  const { durationSec: _d, toKill: _k, speed: _s, ...rest } = config
  return normalizeConfig({ ...rest, durationSec: defaultConfig.durationSec })
}

export function withView(config: Config, view: Pick<Config, 'durationSec' | 'toKill' | 'speed'>): Config {
  return normalizeConfig({ ...config, durationSec: view.durationSec, toKill: view.toKill, speed: view.speed })
}

export const comparableKey = (config: Config) => encodeConfig(stripView(config))

export function defaultPinName(config: Config) {
  const operator = operatorById.get(config.charId)
  if (!operator) return '未知配置'
  return `${operator.name} S${operator.skillIds.indexOf(config.skillId) + 1} · ${config.tier === 'b' ? '精锐' : '普通'}`
}

export function pinDetail(config: Config) {
  const boss = bossById.get(config.bossId)?.name.replace('假想敌：', '') ?? '?'
  const mode = modeById.get(config.modeId)
  const parts = [boss, mode ? modeLabel(mode).replace('个人模拟 ', '个人 ').replace('联合模拟 · ', '') : '']
  if (config.equips.length) parts.push(`${config.equips.length} 件装备`)
  if (config.bonds.length) parts.push(`${config.bonds.length} 个盟约`)
  return parts.filter(Boolean).join(' · ')
}

export const pinName = (pin: Pin) => pin.name?.trim() || defaultPinName(pin.config)

const ACTIVE_KEY = 'stronghold-calc:pins:active'

function readPins(): Pin[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (!Array.isArray(raw)) return []
    const used = new Set<number>()
    return raw.flatMap((item): Pin[] => {
      if (typeof item !== 'object' || item === null) return []
      const { id, name, hash, color } = item as Record<string, unknown>
      const config = typeof hash === 'string' ? decodeConfig(hash) : null
      if (typeof id !== 'string' || !config) return []
      const slot = typeof color === 'number' && color >= 0 && color < MAX_PINS && !used.has(color) ? color
        : [...Array(MAX_PINS).keys()].find((n) => !used.has(n))
      if (slot === undefined) return []
      used.add(slot)
      return [{ id, config: stripView(config), color: slot, ...(typeof name === 'string' && name.trim() ? { name } : {}) }]
    }).slice(0, MAX_PINS)
  } catch {
    return []
  }
}

function readActive() {
  try { return localStorage.getItem(ACTIVE_KEY) ?? undefined } catch { return undefined }
}

function writePins(pins: Pin[], activeId: string | undefined) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(pins.map(({ id, name, config, color }) =>
      ({ id, name, color, hash: encodeConfig(config) }))))
    if (activeId) localStorage.setItem(ACTIVE_KEY, activeId)
    else localStorage.removeItem(ACTIVE_KEY)
  } catch {
    // 存储不可用时只在本次会话内保留。
  }
}

interface PinState {
  pins: Pin[]
  /** 当前选中的对比项：编辑配置时直接修改它。没有选中项时当前配置是“未保存”的。 */
  activeId?: string
  /** 以当前配置新建一项并选中它；满了返回 undefined。 */
  create: (config: Config) => Pin | undefined
  select: (id: string | undefined) => void
  /** 用编辑后的配置覆盖某一项（视图字段不保存）。 */
  update: (id: string, config: Config) => void
  remove: (id: string) => void
  rename: (id: string, name: string) => void
  replacePins: (items: { name?: string; config: Config }[], activeIndex?: number) => void
}

let counter = 0
const nextPinId = () => `${Date.now().toString(36)}-${++counter}`

export const usePinStore = create<PinState>((set, get) => ({
  pins: typeof localStorage === 'undefined' ? [] : readPins(),
  activeId: typeof localStorage === 'undefined' ? undefined : readActive(),
  create: (config) => {
    const { pins } = get()
    if (pins.length >= MAX_PINS) return
    const used = new Set(pins.map((pin) => pin.color))
    const color = [...Array(MAX_PINS).keys()].find((n) => !used.has(n))!
    const created: Pin = { id: nextPinId(), config: stripView(config), color }
    set({ pins: [...pins, created], activeId: created.id })
    return created
  },
  select: (id) => set({ activeId: id }),
  update: (id, config) => set(({ pins }) => {
    const target = pins.find((pin) => pin.id === id)
    if (!target || comparableKey(target.config) === comparableKey(config)) return {}
    return { pins: pins.map((pin) => pin.id === id ? { ...pin, config: stripView(config) } : pin) }
  }),
  remove: (id) => set(({ pins, activeId }) => ({
    pins: pins.filter((pin) => pin.id !== id), activeId: activeId === id ? undefined : activeId,
  })),
  rename: (id, name) => set(({ pins }) => ({
    pins: pins.map((pin) => pin.id !== id ? pin : name.trim() ? { ...pin, name: name.trim() } : { id: pin.id, config: pin.config, color: pin.color }),
  })),
  replacePins: (items, activeIndex) => {
    const pins = items.slice(0, MAX_PINS).map((item, color) => ({ ...item, id: nextPinId(), color, config: stripView(item.config) }))
    set({ pins, activeId: activeIndex === undefined ? undefined : pins[activeIndex]?.id })
  },
}))

usePinStore.subscribe(({ pins, activeId }) => writePins(pins, activeId))

/** 选中项与当前配置不一致（打开别人的链接、浏览器前进后退）时：改选配置相同的一项，没有就取消选中。 */
export function reconcileActive(config: Config) {
  const { pins, activeId, select } = usePinStore.getState()
  const key = comparableKey(config)
  const active = pins.find((pin) => pin.id === activeId)
  if (active && comparableKey(active.config) === key) return
  select(pins.find((pin) => comparableKey(pin.config) === key)?.id)
}

// ───────── 对比表的行、指标、排序与涨跌 ─────────

export interface CompareRow {
  id: string
  kind: 'current' | 'pin'
  name: string
  detail: string
  /** 调色板序号；未钉住的当前配置为 undefined（用强调色）。 */
  color?: number
  charId: string
  calculation?: Calculation
  selected: boolean
  pin?: Pin
}

/** 选中项用当前配置的结果；没有选中项时在最前面加一行“当前（未保存）”。 */
export function buildRows(config: Config, calculation: Calculation | undefined, pins: Pin[],
  results: Record<string, Calculation | undefined>, activeId: string | undefined): CompareRow[] {
  const selected = pins.find((pin) => pin.id === activeId)
  const rows: CompareRow[] = pins.map((pin) => ({
    id: pin.id, kind: 'pin', name: pinName(pin), detail: pinDetail(pin.config), color: pin.color, charId: pin.config.charId,
    calculation: pin === selected ? calculation : results[pin.id], selected: pin === selected, pin,
  }))
  if (!selected) rows.unshift({ id: 'current', kind: 'current', name: `${defaultPinName(config)}（未保存）`,
    detail: pinDetail(config), charId: config.charId, calculation, selected: true })
  return rows
}

export type MetricKey = 'avg' | 'skill' | 'normal' | 'total' | 'kill' | 'first' | 'recover' | 'duration'

/** lowerIsBetter：数值越小越好（越久越差），涨跌标签的颜色反过来。 */
export const METRICS: { key: MetricKey; label: string; unit?: '秒'; lowerIsBetter?: boolean }[] = [
  { key: 'avg', label: '循环平均 DPS' },
  { key: 'skill', label: '技能期 DPS' },
  { key: 'normal', label: '非技能期 DPS' },
  { key: 'total', label: '窗口总伤' },
  { key: 'kill', label: '击杀用时', unit: '秒', lowerIsBetter: true },
  { key: 'first', label: '初动', unit: '秒', lowerIsBetter: true },
  { key: 'recover', label: '回技力', unit: '秒', lowerIsBetter: true },
  { key: 'duration', label: '技能持续', unit: '秒' },
]

export function metricValue(calculation: Calculation | undefined, key: MetricKey): number | undefined {
  const result = calculation?.result
  if (!result) return
  const value = {
    avg: () => headlineOf(result).value,
    skill: () => result.skill?.dps,
    normal: () => result.normal.dps,
    total: () => result.totalDamage.value,
    kill: () => result.killTimeSec,
    first: () => result.timeline?.firstCast ?? undefined,
    recover: () => result.cycle && result.cycle.skillDurationSec > 0 ? result.cycle.spRecoverSec : undefined,
    duration: () => result.cycle && result.cycle.skillDurationSec > 0 ? result.cycle.skillDurationSec : undefined,
  }[key]()
  return value !== undefined && Number.isFinite(value) ? value : undefined
}

/** 相对选中项的变化比例；任一侧缺失或基准为 0 时为 undefined。 */
export function delta(value: number | undefined, base: number | undefined): number | undefined {
  if (value === undefined || base === undefined || base === 0) return
  return value / base - 1
}

/** 涨跌的好坏：好为绿、坏为红；变化可忽略时为 same。 */
export function deltaTone(value: number, lowerIsBetter = false): 'good' | 'bad' | 'same' {
  if (Math.abs(value) < 0.0005) return 'same'
  return (value > 0) !== lowerIsBetter ? 'good' : 'bad'
}

export interface SortState { key: MetricKey; dir: 'asc' | 'desc' }

/** 按列排序；无值的行排在最后；未指定排序时保持钉住顺序。 */
export function sortRows(rows: CompareRow[], sort: SortState | null): CompareRow[] {
  if (!sort) return rows
  const sign = sort.dir === 'asc' ? 1 : -1
  return rows.map((row, index) => ({ row, index, value: metricValue(row.calculation, sort.key) }))
    .sort((a, b) => a.value === undefined ? b.value === undefined ? a.index - b.index : 1
      : b.value === undefined ? -1 : (a.value - b.value) * sign || a.index - b.index)
    .map(({ row }) => row)
}
