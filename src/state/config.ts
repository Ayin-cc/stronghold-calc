import { operatorOptionsSchema, scenarioOptionsSchema, TEST_DUMMY_ID } from '@engine/index.ts'
import type { BondSetting, CalcInput, OperatorData, ScenarioOptions } from '@engine/types.ts'
import { ATK_MAX, STACK_MAX, bondTiers, currentTier } from '@engine-ui/bondTiers.ts'
import { DEFAULT_DURATION_SEC } from '../calc/types'
import { DEFAULT_SPEED, type Speed } from '../calc/realtime'
import {
  bondById, bossById, equipById, meta, modeById, modes, operatorById, operators, skills,
} from '../data'
import { CORE_BONDS, memberBondIds, resolveBonds } from './bonds'

export type Config = Omit<CalcInput, 'durationSec'> & {
  durationSec: number
  /** 时间窗口取到击杀为止（durationSec 保留为切回固定窗口时的值）。 */
  toKill?: boolean
  /** 战斗倍速，缺省 2（卫戍固定 2 倍速，按现实时间展示）；1 为游戏逻辑时间。窗口与情景时刻均按此口径的秒填写。 */
  speed?: Speed
  moduleChoices?: Record<string, string>
  bossMechanicsById?: Record<string, NonNullable<CalcInput['bossMechanics']>>
}

export const defaultConfig = {
  charId: 'char_1035_wisdel',
  tier: 'b',
  skillId: 'skchr_wisdel_3',
  uniEquipId: null,
  cultivation: 2060,
  potential: 5,
  flatAtk: 0,
  flatAttackSpeed: 0,
  equips: [],
  bonds: [],
  bossId: TEST_DUMMY_ID,
  modeId: 'mode_multi_abyss',
  durationSec: DEFAULT_DURATION_SEC,
} satisfies Config

export const SPECIAL_HAMMERS = ['灼燃维式重锤', '坚固维式重锤', '加速维式重锤', '战栗维式重锤', '电流维式重锤']
export const hasUltimateHammer = (ids: string[]) => ids.some((id) => equipById.get(id)?.name === '终极维式重锤')

export function chessTiers(operator: OperatorData, diyShopLevel = 6) {
  return operator.diyVariants?.[diyShopLevel] ?? operator.tiers
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getById<T>(map: ReadonlyMap<string, T>, id: unknown) {
  return typeof id === 'string' ? map.get(id) : undefined
}

function integer(value: unknown, min: number, max: number, fallback = min) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.trunc(value)))
    : fallback
}

function normalizeBonds(raw: unknown): BondSetting[] {
  const settings = new Map<string, BondSetting>()
  for (const value of Array.isArray(raw) ? raw : []) {
    if (!isRecord(value)) continue
    const bond = getById(bondById, value.bondId)
    if (!bond || settings.has(bond.bondId)) continue

    const activeChars = integer(value.activeChars, 0, operators.length)
    const setting: BondSetting = { bondId: bond.bondId, stacks: integer(value.stacks, 0, STACK_MAX), activeChars }
    if (bond.bondId === 'skillfulShip' && value.inRange === false) setting.inRange = false
    if (bond.bondId === 'egirShip' && typeof value.devouredAtk === 'number') {
      setting.devouredAtk = integer(value.devouredAtk, 0, ATK_MAX)
    }
    if (bond.bondId === 'kazimierzShip' && typeof value.bornCount === 'number' && value.bornCount >= 1) {
      setting.bornCount = integer(value.bornCount, 1, 60)
    }
    const tiers = bondTiers(bond)
    if (typeof value.bandId === 'string' &&
      tiers.some((tier) => tier.bandId === value.bandId && tier.value === currentTier(tiers, activeChars))) {
      setting.bandId = value.bandId
    }
    settings.set(bond.bondId, setting)
  }
  return [...settings.values()]
}

function normalizeOptions(raw: unknown, charId: string, skillId: string): CalcInput['operatorOptions'] {
  if (!isRecord(raw)) return
  const options: NonNullable<CalcInput['operatorOptions']> = {}
  for (const option of operatorOptionsSchema(charId, skillId)) {
    const value = raw[option.id]
    if (option.kind === 'toggle' && typeof value === 'boolean' && value !== option.default) options[option.id] = value
    if (option.kind === 'select' && typeof value === 'string' && value !== option.default &&
      option.choices.some((choice) => choice.value === value)) options[option.id] = value
    if (option.kind === 'int') {
      const clamped = integer(value, option.min, option.max, option.default)
      if (clamped !== option.default) options[option.id] = clamped
    }
  }
  if (Object.keys(options).length) return options
}

const MAX_TIMES = 20

/** 时刻列表：只保留范围内的有限数，四舍五入到 0.1 秒、升序，最多 20 个；同一时刻可重复（多名队友同时倒下）。 */
export function normalizeTimes(raw: unknown, min: number, max: number): number[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    .map((value) => Math.round(Math.min(max, Math.max(min, value)) * 10) / 10)
    .sort((a, b) => a - b)
    .slice(0, MAX_TIMES)
}

export const speedOf = (config: Pick<Config, 'speed'>): Speed => config.speed ?? DEFAULT_SPEED

/** 情景里按秒计的标量（界面现实秒，送引擎前 × 倍速）。时刻列表另按数组处理。 */
export const TIME_SCALARS = ['allyDefeatEverySec']

function normalizeScenario(raw: unknown, input: CalcInput, speed: number): ScenarioOptions | undefined {
  if (!isRecord(raw)) return
  const scenario: Record<string, unknown> = {}
  for (const option of scenarioOptionsSchema(input)) {
    const value = raw[option.id]
    if (option.kind === 'toggle' && typeof value === 'boolean' && value !== option.default) scenario[option.id] = value
    if (option.kind === 'select' && typeof value === 'string' && value !== option.default &&
      option.choices.some((choice) => choice.value === value)) scenario[option.id] = value
    if (option.kind === 'int') {
      const scale = TIME_SCALARS.includes(option.id) ? speed : 1
      const clamped = integer(value, option.min / scale, Math.floor(option.max / scale), option.default)
      if (clamped !== option.default) scenario[option.id] = clamped
    }
    if (option.kind === 'times') {
      const times = normalizeTimes(value, option.min / speed, option.max / speed)
      if (times.length) scenario[option.id] = times
    }
  }
  if (Object.keys(scenario).length) return scenario as ScenarioOptions
}

function validModule(operator: OperatorData, id: unknown) {
  return operator.uniEquips?.find((module) => module.uniEquipId === id)?.uniEquipId
}

function normalizeMechanics(bossId: string, raw: unknown): CalcInput['bossMechanics'] {
  if (!isRecord(raw)) return
  const entries = (bossById.get(bossId)?.mechanics ?? [])
    .filter((mechanic) => mechanic.effect && typeof raw[mechanic.id] === 'boolean')
    .map((mechanic) => [mechanic.id, raw[mechanic.id] as boolean] as const)
  if (entries.length) return Object.fromEntries(entries)
}

export function normalizeConfig(value: unknown): Config {
  const raw = isRecord(value) ? value : {}
  const operator = getById(operatorById, raw.charId) ?? operatorById.get(defaultConfig.charId)!
  const tier = raw.tier === 'a' || raw.tier === 'b' ? raw.tier : defaultConfig.tier
  const diyShopLevel = raw.diyShopLevel === 5 ? 5 : undefined
  const chess = chessTiers(operator, diyShopLevel)[tier]
  const availableSkills = operator.skillIds.filter((id) => skills[id]?.levels[chess.skillLevel])
  const fallbackSkill = operator.skillIds[operator.defaultSkillIndex]
  const skillId = typeof raw.skillId === 'string' && availableSkills.includes(raw.skillId)
    ? raw.skillId
    : availableSkills.includes(fallbackSkill) ? fallbackSkill : availableSkills[0]
  const uniEquipId = tier === 'b' && chess.uniEquipLevel > 0
    ? validModule(operator, raw.uniEquipId) ?? null
    : null

  const boss = getById(bossById, raw.bossId) ?? bossById.get(defaultConfig.bossId)!
  const hasHp = (modeId: string) => Number.isFinite(boss.hpByMode[modeId]) && boss.hpByMode[modeId] > 0
  const requestedMode = getById(modeById, raw.modeId)?.modeId ?? defaultConfig.modeId
  const modeId = [requestedMode, defaultConfig.modeId, ...modes.map((mode) => mode.modeId)]
    .find(hasHp) ?? defaultConfig.modeId

  const config: Config = {
    charId: operator.charId,
    tier,
    skillId,
    uniEquipId,
    cultivation: typeof raw.cultivation === 'number' && Object.hasOwn(meta.cultivation, raw.cultivation)
      ? raw.cultivation : defaultConfig.cultivation,
    potential: integer(raw.potential, 0, 5, defaultConfig.potential),
    flatAtk: integer(raw.flatAtk, 0, Number.MAX_SAFE_INTEGER),
    flatAttackSpeed: integer(raw.flatAttackSpeed, 0, Number.MAX_SAFE_INTEGER),
    equips: (Array.isArray(raw.equips) ? raw.equips : [])
      .filter((id): id is string => {
        const equip = getById(equipById, id)
        return !!equip && !/销毁/.test(equip.desc ?? '')
      })
      .slice(0, chess.equipSlotNum),
    bonds: normalizeBonds(raw.bonds),
    bossId: boss.bossId,
    modeId,
    durationSec: integer(raw.durationSec, 1, 600, defaultConfig.durationSec),
  }

  if (raw.toKill === true) config.toKill = true
  if (raw.speed === 1) config.speed = 1
  if (diyShopLevel !== undefined) config.diyShopLevel = diyShopLevel
  const mechanics = normalizeMechanics(boss.bossId, raw.bossMechanics)
  if (mechanics) config.bossMechanics = mechanics
  const options = normalizeOptions(raw.operatorOptions, operator.charId, skillId)
  if (options) config.operatorOptions = options
  if (Array.isArray(raw.fieldHammers)) {
    const hammers = raw.fieldHammers
    config.fieldHammers = SPECIAL_HAMMERS.filter((name) => hammers.includes(name))
  }
  if (isRecord(raw.moduleChoices)) {
    const entries = Object.entries(raw.moduleChoices).flatMap(([id, choice]) => {
      const op = operatorById.get(id)
      const moduleId = op && validModule(op, choice)
      return moduleId && (id !== operator.charId || tier === 'a') ? [[id, moduleId]] : []
    })
    if (entries.length) config.moduleChoices = Object.fromEntries(entries)
  }
  if (isRecord(raw.bossMechanicsById)) {
    const entries = Object.entries(raw.bossMechanicsById).flatMap(([id, flags]) => {
      const normalized = id !== boss.bossId && normalizeMechanics(id, flags)
      return normalized ? [[id, normalized]] : []
    })
    if (entries.length) config.bossMechanicsById = Object.fromEntries(entries)
  }
  const scenario = normalizeScenario(raw.scenario, calculationInput(config), speedOf(config))
  if (scenario) config.scenario = scenario
  return config
}

export function reviseConfig(config: Config, patch: Partial<Config>): Config {
  const next = { ...config, ...patch }
  if (next.charId !== config.charId) {
    next.skillId = patch.skillId ?? ''
    next.operatorOptions = patch.operatorOptions
  }
  if (next.charId !== config.charId || next.tier !== config.tier) {
    const choices = { ...config.moduleChoices }
    if (config.uniEquipId) choices[config.charId] = config.uniEquipId
    next.uniEquipId = next.tier === 'b'
      ? (patch.uniEquipId === undefined ? choices[next.charId] : patch.uniEquipId)
      : null
    next.moduleChoices = choices
  }
  if (next.bossId !== config.bossId) {
    const mechanicsById = { ...config.bossMechanicsById }
    if (config.bossMechanics) mechanicsById[config.bossId] = config.bossMechanics
    next.bossMechanics = patch.bossMechanics ?? mechanicsById[next.bossId]
    next.bossMechanicsById = mechanicsById
  }

  const updated = normalizeConfig(next)
  const operator = operatorById.get(updated.charId)!
  const members = memberBondIds(operator, updated.equips)
  // Retain auto-activated members as lineup settings when leaving their membership.
  const prior = resolveBonds(operatorById.get(config.charId)!, config.equips, config.bonds)
  const known = new Set([...config.bonds, ...updated.bonds].map((bond) => bond.bondId))
  for (const bond of prior) {
    if (!known.has(bond.bondId) && !members.includes(bond.bondId)) updated.bonds.push(bond)
  }

  const harmony = updated.bonds.find((bond) => bond.bondId === 'maniShip')
  if (patch.bonds && harmony?.activeChars === 0 && updated.bonds.some((bond) => {
    const old = config.bonds.find((entry) => entry.bondId === bond.bondId)
    return CORE_BONDS.includes(bond.bondId) && bond.activeChars !== old?.activeChars &&
      bond.activeChars >= bondById.get(bond.bondId)!.activeCount
  })) {
    harmony.activeChars = bondById.get('maniShip')!.activeCount
  }
  return updated
}

export function calculationInput(config: Config): CalcInput {
  const { moduleChoices: _modules, bossMechanicsById: _mechanics, toKill: _toKill, speed: _speed, ...input } = config
  const speed = speedOf(config)
  const operator = operatorById.get(input.charId)!
  const members = memberBondIds(operator, input.equips)
  const bonds = resolveBonds(operator, input.equips, input.bonds)
    .filter((bond) => bond.bondId !== 'maniShip' || bond.activeChars === 0 || members.includes('maniShip'))
    .map((bond) => bond.bondId === 'skillfulShip' ? { ...bond, inRange: bond.inRange ?? true } : bond)
  // 引擎按游戏逻辑秒计算：现实秒 × 倍速。
  const scenario = input.scenario && Object.fromEntries(Object.entries(input.scenario)
    .map(([key, value]) => [key, Array.isArray(value) ? value.map((time) => time * speed)
      : TIME_SCALARS.includes(key) && typeof value === 'number' ? value * speed : value])) as ScenarioOptions
  return { ...input, durationSec: input.durationSec * speed, ...(scenario ? { scenario } : {}), bonds }
}
