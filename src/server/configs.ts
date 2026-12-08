import { bossById, bosses, equipById, operatorById, operators, skills } from '../data'
import { decodeConfig } from '../state/codec'
import { MAX_PINS } from '../state/compare'
import { parseCompareFile, type CompareFile } from '../state/compare-file'
import { chessTiers, defaultConfig, normalizeConfig, type Config } from '../state/config'
import { activeCharsFor, applyTransfer, matchBond, matchEquip } from './loadout'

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

function lookup<T>(name: string, map: ReadonlyMap<string, T>, rows: T[], names: (row: T) => (string | undefined)[], kind: string) {
  const term = name.trim()
  const match = map.get(term) ?? rows.find((row) => names(row).includes(term))
  if (!match) throw new Error(`找不到${kind}「${term}」`)
  return match
}

const candidatesText = (candidates: string[]) => candidates.length ? `，可能是：${candidates.join('、')}` : ''

export function findOperator(name: string) {
  return lookup(name, operatorById, operators, (op) => [op.name, op.appellation], '干员')
}

/** 网页链接或其中的 #v1.… 片段。 */
export function configFromLink(link: string): Config {
  const hash = link.slice(link.indexOf('#'))
  const config = link.includes('#') ? decodeConfig(hash) : null
  if (!config) throw new Error('无法解析配置链接，请提供网页地址栏中带 #v1. 的完整链接')
  return config
}

/** 换干员时保留盟约、装备、Boss 等设置，技能取该干员默认技能；同一干员只改阶级时，原技能在新阶级可用就保留。 */
export function withOperator(config: Config, request: { operator?: string; skill?: number; tier?: 'a' | 'b' }): Config {
  if (!request.operator && request.skill === undefined && !request.tier) return config
  const operator = request.operator ? findOperator(request.operator) : operatorById.get(config.charId)!
  const tier = request.tier ?? config.tier
  const changed = operator.charId !== config.charId
  const usable = (id: string | undefined) => !!id && !!skills[id]?.levels[chessTiers(operator)[tier].skillLevel]
  const kept = !changed && request.skill === undefined && usable(config.skillId) ? operator.skillIds.indexOf(config.skillId) : -1
  const index = request.skill !== undefined ? request.skill - 1 : kept >= 0 ? kept : operator.defaultSkillIndex
  const skillId = operator.skillIds[index]
  if (!skillId) throw new Error(`${operator.name}没有 S${request.skill}`)
  if (!usable(skillId)) throw new Error(`${operator.name}在此阶级无法使用 S${index + 1}`)
  return normalizeConfig({ ...config, charId: operator.charId, skillId, tier,
    ...(changed ? { uniEquipId: operator.uniEquips?.find((module) => module.uniEquipId === chessTiers(operator)[tier].uniEquipId)?.uniEquipId,
      operatorOptions: undefined, diyShopLevel: undefined } : {}) })
}

export function makeOperatorConfig(request: {
  operator: string; skill?: number; tier?: 'a' | 'b'; equipment?: string[]; boss?: string; modeId?: string
  bonds?: Record<string, number | { stacks: number; activeChars?: number }>; seconds?: number; speed?: 1 | 2
  transfer?: string; hitLimit?: boolean
}): Config {
  const operator = findOperator(request.operator)
  const skillId = operator.skillIds[request.skill === undefined ? operator.defaultSkillIndex : request.skill - 1]
  if (!skillId) throw new Error(`${operator.name}没有 S${request.skill}`)
  const tier = request.tier ?? defaultConfig.tier
  const chess = chessTiers(operator)[tier]
  if (!skills[skillId]?.levels[chess.skillLevel]) throw new Error(`${operator.name}在此阶级无法使用 S${request.skill}`)
  let equipIds = (request.equipment ?? []).map((name) => {
    const equip = equipById.get(name.trim()) ?? matchEquip(name)
    if ('chessId' in equip) return equip.chessId
    if (!equip.item || equip.how === 'fuzzy') throw new Error(`找不到装备「${name}」${candidatesText(equip.candidates)}`)
    return equip.item.chessId
  })
  const settings = new Map<string, Config['bonds'][number]>()
  for (const [key, value] of Object.entries(request.bonds ?? {})) {
    const match = matchBond(key)
    if (!match.item || match.how === 'fuzzy') throw new Error(`找不到盟约「${key}」${candidatesText(match.candidates)}`)
    const bond = match.item
    if (settings.has(bond.bondId)) throw new Error(`重复设置${bond.name}盟约`)
    // 缺省按满档，与截图导入共用档位表（如绝技满档为 5 名精锐）。
    const active = activeCharsFor(bond).value
    const { stacks, activeChars = active } = typeof value === 'number' ? { stacks: value } : value
    settings.set(bond.bondId, { bondId: bond.bondId, stacks, activeChars })
  }
  if (request.transfer) {
    const transfer = applyTransfer(operator, tier, equipIds, request.transfer)
    equipIds = transfer.equips
    if (!settings.has(transfer.bond.bondId)) {
      settings.set(transfer.bond.bondId, { bondId: transfer.bond.bondId, stacks: 0, activeChars: activeCharsFor(transfer.bond).value })
    }
  }
  if (equipIds.length > chess.equipSlotNum) throw new Error(`${operator.name}当前有 ${chess.equipSlotNum} 个装备槽`)
  const boss = request.boss === undefined ? bossById.get(defaultConfig.bossId)!
    : lookup(request.boss, bossById, bosses, (boss) => [boss.name, boss.name.replace('假想敌：', '')], 'Boss')
  if (request.modeId && !(boss.hpByMode[request.modeId] > 0)) throw new Error(`${boss.name}不支持难度 ${request.modeId}`)
  const config = normalizeConfig({ ...defaultConfig, charId: operator.charId, skillId, tier,
    uniEquipId: operator.uniEquips?.find((module) => module.uniEquipId === chess.uniEquipId)?.uniEquipId,
    equips: equipIds, bonds: [...settings.values()], bossId: boss.bossId, modeId: request.modeId,
    durationSec: request.seconds ?? defaultConfig.durationSec, speed: request.speed,
    ...(request.hitLimit === false ? { scenario: { hitLimit: false } } : {}) })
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
