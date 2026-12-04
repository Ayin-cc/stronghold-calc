import { bossById, operatorById } from '../data'
import { MAX_PINS, type Pin } from './compare'
import { isRecord, normalizeConfig, type Config } from './config'

export const MAX_COMPARE_FILE_BYTES = 128 * 1024

export interface CompareFile {
  format: 'stronghold-calc/compare'
  version: 1
  items: { name?: string; config: Config }[]
  activeIndex?: number
  view: Pick<Config, 'durationSec' | 'toKill' | 'speed'>
}

export function makeCompareFile(pins: Pin[], activeId: string | undefined, config: Config): CompareFile {
  const activeIndex = pins.findIndex((pin) => pin.id === activeId)
  const { durationSec, toKill, speed } = config
  return {
    format: 'stronghold-calc/compare', version: 1,
    items: pins.map(({ name, config }) => ({ name, config })),
    ...(activeIndex >= 0 ? { activeIndex } : {}),
    view: { durationSec, toKill, speed },
  }
}

export function parseCompareFile(input: unknown): CompareFile {
  if (!isRecord(input) || input.format !== 'stronghold-calc/compare' || input.version !== 1) {
    throw new Error('请选择卫戍计算器导出的 v1 对比 JSON')
  }
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > MAX_PINS) {
    throw new Error(`对比文件应包含 1–${MAX_PINS} 个配置`)
  }
  const items = input.items.map((item, index) => {
    if (!isRecord(item) || !isRecord(item.config) ||
      typeof item.config.charId !== 'string' || !operatorById.has(item.config.charId) ||
      typeof item.config.bossId !== 'string' || !bossById.has(item.config.bossId)) {
      throw new Error(`第 ${index + 1} 项的干员或 Boss 无法识别`)
    }
    if (item.name !== undefined && (typeof item.name !== 'string' || item.name.length > 40)) {
      throw new Error(`第 ${index + 1} 项的名称应在 40 字以内`)
    }
    return { name: item.name?.trim() || undefined, config: normalizeConfig(item.config) }
  })
  const { activeIndex } = input
  if (activeIndex !== undefined && (typeof activeIndex !== 'number' || !Number.isInteger(activeIndex) || activeIndex < 0 || activeIndex >= items.length)) {
    throw new Error('对比文件的选中项无效')
  }
  const { durationSec, toKill, speed } = normalizeConfig(input.view)
  return { format: 'stronghold-calc/compare', version: 1, items, activeIndex, view: { durationSec, toKill, speed } }
}
