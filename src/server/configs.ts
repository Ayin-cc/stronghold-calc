import { bondById, bonds, bossById, bosses, equipById, equips, operatorById, operators, skills } from '../data'
import { MAX_PINS } from '../state/compare'
import { parseCompareFile, type CompareFile } from '../state/compare-file'
import { chessTiers, defaultConfig, normalizeConfig, type Config } from '../state/config'

const isomorph = 'chess_item_6_03_e_a'
const scope = 'chess_item_3_02_e_b'
const mlynarBase = {
  ...defaultConfig, charId: 'char_4064_mlynar', skillId: 'skchr_mlynar_3', uniEquipId: 'uniequip_002_mlynar',
  bonds: [{ bondId: 'kazimierzShip', stacks: 500, activeChars: 6 }, { bondId: 'indomShip', stacks: 0, activeChars: 3 }],
  scenario: { allyDefeatEverySec: 10 },
}

const mlynarVariants = [
  { name: '突袭玛恩纳', equips: [isomorph, 'chess_item_3_10_e_b'], bond: { bondId: 'raidShip', stacks: 200, activeChars: 2 } },
  { name: '灵巧玛恩纳', equips: [isomorph, 'chess_item_2_10_e_b'], bond: { bondId: 'skillfulShip', stacks: 200, activeChars: 2 } },
  { name: '双狙击镜玛恩纳', equips: [scope, scope] },
  { name: '谢拉格玛恩纳', equips: [isomorph, 'chess_item_4_10_e_b'], bond: { bondId: 'kjeragShip', stacks: 200, activeChars: 6 } },
]

export const mlynarExample: CompareFile = {
  format: 'stronghold-calc/compare', version: 1, activeIndex: 0, view: { durationSec: 180 },
  items: mlynarVariants.map(({ name, equips, bond }) => ({ name, config: normalizeConfig({
    ...mlynarBase, equips, bonds: [...mlynarBase.bonds, ...(bond ? [bond] : [])],
  }) })),
}

const aliases: Record<string, string> = { 维: '维多利亚', 奥: '奥术', 精: '精准' }
const preferredEquipment = new Map(equips.map((equip) => [equip.name, equip]))
for (const equip of equips) if (equip.tier === 'b') preferredEquipment.set(equip.name, equip)

function lookup<T>(name: string, map: ReadonlyMap<string, T>, rows: T[], names: (row: T) => (string | undefined)[], kind: string) {
  const term = name.trim()
  const match = map.get(term) ?? rows.find((row) => names(row).includes(term))
  if (!match) throw new Error(`找不到${kind}「${term}」`)
  return match
}

export function makeOperatorConfig(request: {
  operator: string; skill?: number; tier?: 'a' | 'b'; equipment?: string[]; boss?: string; modeId?: string
  bonds?: Record<string, number | { stacks: number; activeChars?: number }>; seconds?: number; speed?: 1 | 2
}): Config {
  const operator = lookup(request.operator, operatorById, operators, (op) => [op.name, op.appellation], '干员')
  const skillId = operator.skillIds[request.skill === undefined ? operator.defaultSkillIndex : request.skill - 1]
  if (!skillId) throw new Error(`${operator.name}没有 S${request.skill}`)
  const tier = request.tier ?? defaultConfig.tier
  const chess = chessTiers(operator)[tier]
  if (!skills[skillId]?.levels[chess.skillLevel]) throw new Error(`${operator.name}在此阶级无法使用 S${request.skill}`)
  const equipment = request.equipment ?? []
  if (equipment.length > chess.equipSlotNum) throw new Error(`${operator.name}当前有 ${chess.equipSlotNum} 个装备槽`)
  const equipIds = equipment.map((name) => {
    const equip = equipById.get(name.trim()) ?? preferredEquipment.get(name.trim())
    if (!equip) throw new Error(`找不到装备「${name}」`)
    return equip.chessId
  })
  const settings = new Map<string, Config['bonds'][number]>()
  for (const [key, value] of Object.entries(request.bonds ?? {})) {
    const name = Object.hasOwn(aliases, key) ? aliases[key]! : key
    const bond = lookup(name, bondById, bonds, (bond) => [bond.name], '盟约')
    if (settings.has(bond.bondId)) throw new Error(`重复设置${bond.name}盟约`)
    const active = bond.powerCount ?? bond.activeCount
    const { stacks, activeChars = active } = typeof value === 'number' ? { stacks: value } : value
    settings.set(bond.bondId, { bondId: bond.bondId, stacks, activeChars })
  }
  const boss = request.boss === undefined ? bossById.get(defaultConfig.bossId)!
    : lookup(request.boss, bossById, bosses, (boss) => [boss.name, boss.name.replace('假想敌：', '')], 'Boss')
  if (request.modeId && !(boss.hpByMode[request.modeId] > 0)) throw new Error(`${boss.name}不支持难度 ${request.modeId}`)
  const config = normalizeConfig({ ...defaultConfig, charId: operator.charId, skillId, tier,
    uniEquipId: operator.uniEquips?.find((module) => module.uniEquipId === chess.uniEquipId)?.uniEquipId,
    equips: equipIds, bonds: [...settings.values()], bossId: boss.bossId, modeId: request.modeId,
    durationSec: request.seconds ?? defaultConfig.durationSec, speed: request.speed })
  if (config.equips.length !== equipIds.length) throw new Error('存在当前模式无法装备的物品')
  return config
}

export function selectComparison(names?: string[], file?: unknown): CompareFile {
  if (file !== undefined) {
    if (names) throw new Error('请提供预设名称或对比 JSON')
    const parsed = parseCompareFile(file)
    if (parsed.items.length < 2) throw new Error('对比需要至少两个配置')
    return parsed
  }
  if (!names || names.length < 2 || names.length > MAX_PINS || new Set(names).size !== names.length) {
    throw new Error('请选择 2–6 个不同的预设，或直接提供对比 JSON')
  }
  const items = names.map((name) => lookup(name, new Map(), mlynarExample.items, (item) => [item.name], '预设'))
  return { ...mlynarExample, items }
}
