import { memberBondIds as engineMemberBondIds } from '@engine/index.ts'
import type { BondSetting, OperatorData } from '@engine/types.ts'
import { bondById, equips } from '../data'

export const TEAM_BONDS = ['arcaneShip', 'steadShip', 'swiftShip', 'skillfulShip', 'raidShip', 'preciShip', 'suntShip', 'yanShip', 'indomShip']

/** 本干员不是成员时，盟约里仍会作用到本干员（或全场敌人）的部分。 */
export const TEAM_EFFECTS: Record<string, string> = {
  arcaneShip: '6 人：全场敌人法术抗性降低',
  steadShip: '3 人：Boss 攻击坚守干员时敌人脆弱',
  swiftShip: '40 层：所有干员技能结束时回复技力',
  skillfulShip: '处于灵巧干员周围时攻速提升',
  raidShip: '50 层：所有干员攻速 +50',
  preciShip: '6 人：远程干员获得穿透',
  suntShip: '精锐干员：2 人加攻、5 人技力消耗降低',
  yanShip: '6 人：全场敌人元素爆发恢复加快',
  indomShip: '3 人：地面干员被击倒时所有干员技力 +5',
}
export const CORE_BONDS = ['yanShip', 'sargonShip', 'victoriaShip', 'kjeragShip', 'egirShip', 'siracusaShip', 'kazimierzShip', 'ursusShip', 'iberiaShip', 'lethaniaShip']
const HIDDEN_BONDS = ['deputShip', 'miraShip', 'docShip']
const ONLY_FOR: Record<string, string> = { visiShip: 'char_4133_logos', investShip: 'char_322_lmlee', indomShip: 'char_4010_etlchi' }

export function memberBondIds(operator: OperatorData, equipIds: string[]) {
  return engineMemberBondIds(operator, equipIds, equips)
}

export function shownMemberBonds(memberIds: string[], charId: string) {
  return memberIds.filter((id) => !HIDDEN_BONDS.includes(id) && (!ONLY_FOR[id] || ONLY_FOR[id] === charId))
}

export function resolveBonds(operator: OperatorData, equipIds: string[], settings: BondSetting[]): BondSetting[] {
  const members = shownMemberBonds(memberBondIds(operator, equipIds), operator.charId)
  const byId = new Map(settings.map((setting) => [setting.bondId, setting]))
  for (const id of members) {
    if (!byId.has(id)) byId.set(id, { bondId: id, stacks: 0, activeChars: bondById.get(id)!.activeCount })
  }
  return [...byId.values()]
}

/** 修改已有盟约时原位替换，保持列表顺序；新盟约追加到末尾。 */
export function upsertBond(settings: BondSetting[], setting: BondSetting): BondSetting[] {
  return settings.some((bond) => bond.bondId === setting.bondId)
    ? settings.map((bond) => bond.bondId === setting.bondId ? setting : bond)
    : [...settings, setting]
}
