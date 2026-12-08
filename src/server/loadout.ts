import { pinyin } from 'pinyin-pro'
import type { BondData, BondSetting, EquipData, OperatorData } from '@engine/types.ts'
import { bonds, equips, operatorById } from '../data'
import { memberBondIds } from '../state/bonds'
import { chessTiers, normalizeConfig, type Config } from '../state/config'

/** 名称匹配：精确 → 简称 → 拼音同音 → 包含 / 形近，模糊时只在明显最优时采用。 */
export interface NameMatch<T> {
  input: string
  item?: T
  how?: 'exact' | 'alias' | 'pinyin' | 'fuzzy'
  /** 未匹配或模糊匹配时的候选名称。 */
  candidates: string[]
}

const bondAliases: Record<string, string> = {
  维: '维多利亚', 奥: '奥术', 精: '精准', 卡西: '卡西米尔', 协防: '协防干员', 萨: '萨尔贡', 伊比: '伊比利亚', 莱塔: '莱塔尼亚',
}

export function normalizeName(text: string) {
  return text.normalize('NFKC').replace(/[\s【】[\]「」()（）·・•_\-—:：,，.。/、"'“”]/g, '').toLowerCase()
}

const spell = (text: string) => pinyin(text, { toneType: 'none', type: 'array' }).join('')

function distance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]!
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const current = row[j]!
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1))
      previous = current
    }
  }
  return row[b.length]!
}

function similarity(input: string, name: string) {
  if (!input || !name) return 0
  if (name.includes(input) || input.includes(name)) return 0.6 + 0.4 * Math.min(input.length, name.length) / Math.max(input.length, name.length)
  return 1 - distance(input, name) / Math.max(input.length, name.length)
}

export function matchName<T>(raw: string, items: T[], names: (item: T) => string[], aliases: Record<string, string> = {}): NameMatch<T> {
  const input = normalizeName(raw)
  const byName = (name: string) => items.find((item) => names(item).some((n) => normalizeName(n) === normalizeName(name)))
  const exact = byName(input)
  if (exact) return { input: raw, item: exact, how: 'exact', candidates: [] }
  const alias = Object.entries(aliases).find(([key]) => normalizeName(key) === input)
  if (alias && byName(alias[1])) return { input: raw, item: byName(alias[1]), how: 'alias', candidates: [] }
  if (/[㐀-鿿]/.test(input)) {
    const sound = spell(input)
    const homophones = items.filter((item) => names(item).some((n) => spell(normalizeName(n)) === sound))
    if (homophones.length === 1) return { input: raw, item: homophones[0], how: 'pinyin', candidates: [names(homophones[0]!)[0]!] }
  }
  const ranked = items
    .map((item) => ({ item, score: Math.max(...names(item).map((n) => similarity(input, normalizeName(n)))) }))
    .sort((a, b) => b.score - a.score)
  const [best, second] = ranked
  const candidates = ranked.filter(({ score }) => score >= 0.34).slice(0, 3).map(({ item }) => names(item)[0]!)
  if (best && best.score >= 0.6 && (!second || best.score - second.score >= 0.15)) return { input: raw, item: best.item, how: 'fuzzy', candidates }
  return { input: raw, candidates }
}

export const matchBond = (name: string) => matchName(name, bonds, (bond) => [bond.name, bond.bondId], bondAliases)

/** 同名装备按名称取一件代表（进阶优先），具体阶由 pickEquipTier 决定。 */
const equipByName = new Map<string, EquipData[]>()
for (const equip of equips) equipByName.set(equip.name, [...equipByName.get(equip.name) ?? [], equip])
const equipNames = [...equipByName.keys()]

const plain = (text: string) => text.replace(/<[^>]*>/g, '')
const numbers = (text: string) => (plain(text).match(/\d+(?:\.\d+)?/g) ?? []).map(Number)

export interface EquipChoice {
  input: string
  item?: EquipData
  how?: NameMatch<string>['how']
  candidates: string[]
  /** 阶由名称标记、效果数值或显式参数确定；否则为 false，按进阶处理。 */
  tierCertain: boolean
}

/** 名称后缀“+”“进阶”表示进阶，“普通”表示普通；效果文字中的数值与两阶描述比对。 */
export function matchEquip(raw: string, options: { tier?: 'a' | 'b'; effect?: string } = {}): EquipChoice {
  let tier = options.tier
  let name = raw
  if (/[+＋]|进阶|精锐/.test(raw)) { tier ??= 'b'; name = raw.replace(/[+＋]|[（(]?(进阶|精锐)[)）]?/g, '') }
  else if (/普通|基础/.test(raw)) { tier ??= 'a'; name = raw.replace(/[（(]?(普通|基础)[)）]?/g, '') }
  const match = matchName(name, equipNames, (n) => [n])
  if (!match.item) return { input: raw, candidates: match.candidates, tierCertain: false }
  const variants = equipByName.get(match.item)!
  const byTier = (t: 'a' | 'b') => variants.find((equip) => equip.tier === t)
  let certain = tier !== undefined || variants.length === 1
  if (!tier && options.effect && variants.length > 1) {
    const seen = numbers(options.effect)
    const score = (equip?: EquipData) => equip ? numbers(equip.desc).filter((n) => seen.includes(n)).length : -1
    const [a, b] = [score(byTier('a')), score(byTier('b'))]
    if (a !== b) { tier = a > b ? 'a' : 'b'; certain = true }
  }
  const item = (tier && byTier(tier)) || byTier('b') || variants[0]!
  return { input: raw, item, how: match.how, candidates: match.candidates, tierCertain: certain }
}

const isomorph = equips.find((equip) => equip.name === '变形同构体')!

/** 转职道具：给予该盟约的装备，多件时取商店等级最低的基础款。 */
export function transferItem(bond: BondData, tier: 'a' | 'b' = 'b') {
  const items = equips.filter((equip) => equip.giveBondId === bond.bondId)
  if (!items.length) return undefined
  const base = [...items].sort((x, y) => x.shopLevel - y.shopLevel || x.name.length - y.name.length)[0]!
  return items.find((equip) => equip.name === base.name && equip.tier === tier) ?? base
}

/** 转职：变形同构体 + 对应盟约的转职道具，放在装备最前；超出装备槽时报错。 */
export function applyTransfer(operator: OperatorData, chessTier: Config['tier'], equipIds: string[], bondName: string, tier?: 'a' | 'b', diyShopLevel?: number) {
  const match = matchBond(bondName)
  if (!match.item) throw new Error(`找不到转职盟约「${bondName}」${match.candidates.length ? `，可能是：${match.candidates.join('、')}` : ''}`)
  const bond = match.item
  // 已指定同盟约的转职道具（如灼燃维式重锤）时沿用它，否则取基础款。
  const own = equipIds.map((id) => equips.find((equip) => equip.chessId === id)).find((equip) => equip?.giveBondId === bond.bondId)
  // 本次明确给了道具档位时，沿用的道具也换成该档；该道具没有这一档时保留原道具并说明。
  const retiered = own && tier && own.tier !== tier ? equips.find((equip) => equip.name === own.name && equip.tier === tier) : undefined
  const item = retiered ?? own ?? transferItem(bond, tier ?? 'b')
  if (!item) throw new Error(`${bond.name}没有转职道具，无法转职`)
  const slots = chessTiers(operator, diyShopLevel)[chessTier].equipSlotNum
  // 去掉被沿用（或换档）的那一件，其余装备保留。
  const replaced = own ?? item
  const rest = equipIds.filter((id, index) => id !== isomorph.chessId && !(id === replaced.chessId && index === equipIds.indexOf(replaced.chessId)))
  const result = [isomorph.chessId, item.chessId, ...rest]
  if (result.length > slots) {
    throw new Error(`${operator.name}${chessTier === 'b' ? '（精锐）' : '（普通）'}只有 ${slots} 个装备槽，转职${bond.name}需要变形同构体和${item.name}两格` +
      (rest.length ? `，另有 ${rest.length} 件装备放不下` : ''))
  }
  const notes = [`转职${bond.name}：装备变形同构体与${item.name}${item.tier === 'b' ? '（进阶）' : ''}`]
  if (own && tier && own.tier !== tier && !retiered) notes.push(`${own.name}没有${tier === 'b' ? '进阶' : '普通'}档，沿用原道具`)
  if (operator.bondIds.includes(bond.bondId)) notes.push(`${operator.name}本来就是${bond.name}成员，转职只占用装备槽`)
  else if (!memberBondIds(operator, result).includes(bond.bondId)) notes.push(`装备后仍未取得${bond.name}成员身份，请检查装备组合`)
  return { equips: result, bond, notes }
}

/** 游戏里的激活档人数（截图罗马数字 I、II 依次对应）。绝技按精锐人数计。 */
function tierCounts(bond: BondData) {
  if (bond.bondId === 'suntShip') {
    const nums = bond.buffs[0]?.blackboard.nums ?? {}
    return [nums.power_char_cnt ?? 2, nums.ex_char_cnt ?? 5]
  }
  return [bond.activeCount, ...(bond.powerCount !== null && bond.powerCount > bond.activeCount ? [bond.powerCount] : [])]
}

/** 截图里的罗马数字档位（I、II…）对应激活档的人数；缺省按满档。 */
export function activeCharsFor(bond: BondData, tier?: number, activeChars?: number) {
  if (activeChars !== undefined) return { value: activeChars, guessed: false }
  const levels = tierCounts(bond)
  if (tier !== undefined) return { value: tier <= 0 ? 0 : levels[Math.min(tier, levels.length) - 1]!, guessed: false }
  return { value: levels.at(-1)!, guessed: true }
}

export interface LoadoutRequest {
  bonds?: { name: string; stacks?: number; tier?: number; activeChars?: number }[]
  equipment?: { name: string; tier?: 'a' | 'b'; effect?: string }[]
  transfer?: string
  transferTier?: 'a' | 'b'
  replace?: boolean
}

export interface LoadoutResult {
  config: Config
  rows: { kind: '盟约' | '装备' | '转职'; input: string; result: string; note?: string }[]
  unmatched: { kind: '盟约' | '装备'; input: string; candidates: string[] }[]
  warnings: string[]
}

/** 把识别出的盟约与装备套到 base 配置上；识别不了的不中断，列入 unmatched。 */
export function importLoadout(base: Config, request: LoadoutRequest): LoadoutResult {
  const operator = operatorById.get(base.charId)!
  const rows: LoadoutResult['rows'] = []
  const unmatched: LoadoutResult['unmatched'] = []
  const warnings: string[] = []
  const how = (value?: string) => value === 'exact' || value === undefined ? undefined : value === 'alias' ? '按简称匹配' : value === 'pinyin' ? '按同音匹配' : '模糊匹配，请核对'

  const settings = new Map<string, BondSetting>(request.replace ? [] : base.bonds.map((bond) => [bond.bondId, bond]))
  for (const entry of request.bonds ?? []) {
    const match = matchBond(entry.name)
    if (!match.item) { unmatched.push({ kind: '盟约', input: entry.name, candidates: match.candidates }); continue }
    const bond = match.item
    // 合并时，截图没给的层数和档位沿用原配置。
    const previous = settings.get(bond.bondId)
    const keepTier = previous !== undefined && entry.tier === undefined && entry.activeChars === undefined
    const { value, guessed } = keepTier ? { value: previous.activeChars, guessed: false } : activeCharsFor(bond, entry.tier, entry.activeChars)
    const stacks = entry.stacks === undefined ? previous?.stacks ?? 0 : Math.max(0, Math.min(999, Math.round(entry.stacks)))
    settings.set(bond.bondId, { ...previous, bondId: bond.bondId, stacks, activeChars: value })
    const notes = [how(match.how), guessed ? '未给档位，按满档' : keepTier ? '未给档位，沿用原配置' : undefined,
      entry.stacks === undefined ? previous ? '未给层数，沿用原配置' : '未给层数，按 0' : undefined].filter(Boolean)
    rows.push({ kind: '盟约', input: entry.name, result: `${bond.name} ${stacks} 层/${value} 人`, note: notes.join('；') || undefined })
  }

  // 截图里的装备是这名干员的全部装备：认出任意一件就整体替换；一件都没认出时保留原装备（replace 时清空）。
  const matched: string[] = []
  for (const entry of request.equipment ?? []) {
    const choice = matchEquip(entry.name, entry)
    if (!choice.item) { unmatched.push({ kind: '装备', input: entry.name, candidates: choice.candidates }); continue }
    matched.push(choice.item.chessId)
    const notes = [how(choice.how), choice.tierCertain ? undefined : '分不出普通/进阶，按进阶'].filter(Boolean)
    rows.push({ kind: '装备', input: entry.name, result: `${choice.item.name}${choice.item.tier === 'b' ? '（进阶）' : '（普通）'}`, note: notes.join('；') || undefined })
  }

  let equipIds = matched.length || request.replace ? matched : [...base.equips]
  if (request.equipment?.length && !matched.length && !request.replace && base.equips.length) warnings.push('截图中的装备都未识别，保留原有装备')
  if (request.transfer) {
    const transfer = applyTransfer(operator, base.tier, equipIds, request.transfer, request.transferTier, base.diyShopLevel)
    equipIds = transfer.equips
    rows.push({ kind: '转职', input: request.transfer, result: transfer.notes[0]!, note: transfer.notes.slice(1).join('；') || undefined })
    if (!settings.has(transfer.bond.bondId)) {
      const { value } = activeCharsFor(transfer.bond)
      settings.set(transfer.bond.bondId, { bondId: transfer.bond.bondId, stacks: 0, activeChars: value })
      warnings.push(`已添加${transfer.bond.name}盟约（0 层/${value} 人），层数请按实际修改`)
    }
  }

  const slots = chessTiers(operator, base.diyShopLevel)[base.tier].equipSlotNum
  if (equipIds.length > slots) {
    const dropped = equipIds.slice(slots).map((id) => equips.find((equip) => equip.chessId === id)!.name)
    warnings.push(`${operator.name}只有 ${slots} 个装备槽，未装上：${dropped.join('、')}`)
    equipIds = equipIds.slice(0, slots)
  }
  const config = normalizeConfig({ ...base, equips: equipIds, bonds: [...settings.values()] })
  const lost = equipIds.filter((id) => !config.equips.includes(id))
  if (lost.length) warnings.push(`当前模式无法装备：${lost.map((id) => equips.find((equip) => equip.chessId === id)!.name).join('、')}`)
  return { config, rows, unmatched, warnings }
}

