import { describe, expect, it } from 'vitest'
import { bondById, equipById, equips, operatorById } from '../data'
import { memberBondIds } from '../state/bonds'
import { decodeConfig, encodeConfig } from '../state/codec'
import { defaultConfig } from '../state/config'
import { makeOperatorConfig, withOperator } from './configs'
import { activeCharsFor, applyTransfer, importLoadout, matchBond, matchEquip } from './loadout'

const names = (ids: string[]) => ids.map((id) => `${equipById.get(id)!.name}/${equipById.get(id)!.tier}`)

describe('名称匹配', () => {
  it('盟约支持精确、简称、同音和形近，认不出时给候选', () => {
    expect(matchBond('萨尔贡')).toMatchObject({ how: 'exact', item: { bondId: 'sargonShip' } })
    expect(matchBond('维')).toMatchObject({ how: 'alias', item: { bondId: 'victoriaShip' } })
    expect(matchBond('萨尔供')).toMatchObject({ how: 'pinyin', item: { bondId: 'sargonShip' } })
    expect(matchBond('卡西米耳')).toMatchObject({ how: 'pinyin', item: { bondId: 'kazimierzShip' } })
    expect(matchBond('卡西米')).toMatchObject({ how: 'fuzzy', item: { bondId: 'kazimierzShip' } })
    expect(matchBond('【协防干员】').item?.bondId).toBe('emptyShip')
    const unknown = matchBond('不存在的盟约')
    expect(unknown.item).toBeUndefined()
  })

  it('装备按名称标记或效果数值分阶，分不出时按进阶并标为未确定', () => {
    expect(matchEquip('精准狙击镜+')).toMatchObject({ item: { chessId: 'chess_item_3_02_e_b' }, tierCertain: true })
    expect(matchEquip('精准狙击镜（普通）')).toMatchObject({ item: { chessId: 'chess_item_3_02_e_a' }, tierCertain: true })
    expect(matchEquip('维式重锤', { effect: '攻击力+15%' })).toMatchObject({ item: { tier: 'a' }, tierCertain: true })
    expect(matchEquip('维式重锤', { effect: '攻击力+25%' })).toMatchObject({ item: { tier: 'b' }, tierCertain: true })
    expect(matchEquip('维式重锤')).toMatchObject({ item: { tier: 'b' }, tierCertain: false })
    expect(matchEquip('变形同构体')).toMatchObject({ item: { name: '变形同构体' }, tierCertain: true })
    expect(matchEquip('谢拉格不融水')).toMatchObject({ how: 'fuzzy', item: { name: '谢拉格不融冰' } })
  })
})

describe('档位', () => {
  it('罗马数字档位对应激活人数，未给时按满档', () => {
    expect(activeCharsFor(bondById.get('indomShip')!, 2)).toEqual({ value: 3, guessed: false })
    expect(activeCharsFor(bondById.get('kazimierzShip')!, 1)).toEqual({ value: 3, guessed: false })
    expect(activeCharsFor(bondById.get('kazimierzShip')!)).toEqual({ value: 6, guessed: true })
    expect(activeCharsFor(bondById.get('raidShip')!, 5).value).toBe(2)
    // 坚守 I 档是游戏里的 2 人档（只加生命），II 档才是 3 人档的脆弱。
    expect(activeCharsFor(bondById.get('steadShip')!, 1).value).toBe(2)
    expect(activeCharsFor(bondById.get('steadShip')!, 2).value).toBe(3)
    // 绝技满档是 5 名精锐。
    expect(activeCharsFor(bondById.get('suntShip')!)).toEqual({ value: 5, guessed: true })
  })
})

describe('转职', () => {
  const mlynar = operatorById.get('char_4064_mlynar')!

  it('装备变形同构体与对应转职道具，并取得盟约成员身份', () => {
    const { equips, bond, notes } = applyTransfer(mlynar, 'b', [], '突袭')
    expect(bond.bondId).toBe('raidShip')
    expect(names(equips)).toEqual(['变形同构体/a', '突袭手雷/b'])
    expect(memberBondIds(mlynar, equips)).toContain('raidShip')
    expect(notes[0]).toContain('转职突袭')
    expect(names(applyTransfer(mlynar, 'b', [], '维多利亚', 'a').equips)).toEqual(['变形同构体/a', '维式重锤/a'])
  })

  it('受装备槽限制，没有转职道具的盟约报错', () => {
    expect(() => applyTransfer(mlynar, 'b', ['chess_item_3_02_e_b'], '突袭')).toThrow(/只有 2 个装备槽/)
    expect(applyTransfer(mlynar, 'b', ['chess_item_6_03_e_a', 'chess_item_3_10_e_a'], '突袭').equips).toHaveLength(2)
    expect(() => applyTransfer(mlynar, 'b', [], '远见')).toThrow(/没有转职道具/)
    // 已指定的同盟约转职道具沿用，不换成基础款。
    const burning = equips.find((equip) => equip.name === '灼燃维式重锤' && equip.tier === 'b')!.chessId
    expect(names(applyTransfer(mlynar, 'b', [burning], '维多利亚').equips)).toEqual(['变形同构体/a', '灼燃维式重锤/b'])
    // 明确给了档位时，沿用的道具换成该档。
    expect(names(applyTransfer(mlynar, 'b', [burning], '维多利亚', 'a').equips)).toEqual(['变形同构体/a', '灼燃维式重锤/a'])
    // 终极维式重锤只有普通档：要求进阶时保留原道具并说明。
    const ultimate = applyTransfer(mlynar, 'b', ['chess_item_6_11_e_a'], '维多利亚', 'b')
    expect(names(ultimate.equips)).toEqual(['变形同构体/a', '终极维式重锤/a'])
    expect(ultimate.notes.join()).toContain('没有进阶档')
  })

  it('calculate 的 transfer 参数添加装备与盟约', () => {
    const config = makeOperatorConfig({ operator: '玛恩纳', transfer: '突袭', bonds: { 卡西米尔: 100 } })
    expect(names(config.equips)).toEqual(['变形同构体/a', '突袭手雷/b'])
    expect(config.bonds.map((bond) => bond.bondId).sort()).toEqual(['kazimierzShip', 'raidShip'])
    expect(() => makeOperatorConfig({ operator: '玛恩纳', transfer: '突袭', equipment: ['精准狙击镜'] })).toThrow(/装备槽/)
    // 未给人数时按满档，绝技为 5 名精锐。
    expect(makeOperatorConfig({ operator: '玛恩纳', bonds: { 绝技: 0 } }).bonds).toContainEqual({ bondId: 'suntShip', stacks: 0, activeChars: 5 })
  })
})

describe('截图导入', () => {
  it('同一干员只改阶级时保留原技能，换干员时取默认技能', () => {
    const s1 = withOperator(defaultConfig, { operator: '玛恩纳', tier: 'a', skill: 1 })
    expect(withOperator(s1, { tier: 'b' }).skillId).toBe(s1.skillId)
    expect(withOperator(s1, { tier: 'b' }).tier).toBe('b')
    expect(withOperator(s1, { operator: '玛恩纳', tier: 'b' }).skillId).toBe(s1.skillId)
    const other = withOperator(s1, { operator: '逻各斯' })
    expect(other.skillId).toBe(operatorById.get(other.charId)!.skillIds[operatorById.get(other.charId)!.defaultSkillIndex])
  })

  it('结算截图读数导入：未识别不中断，链接可还原配置', () => {
    const base = withOperator(defaultConfig, { operator: '玛恩纳' })
    const result = importLoadout(base, {
      bonds: [{ name: '精准', stacks: 398 }, { name: '迅捷', stacks: 264 }, { name: '助力', stacks: 233 }, { name: '灵巧', stacks: 198 },
        { name: '不屈', stacks: 55, tier: 2 }, { name: '看不清', stacks: 1 }],
      equipment: [{ name: '变形同构体' }, { name: '谢拉格不融冰' }],
    })
    expect(result.config.charId).toBe('char_4064_mlynar')
    expect(result.config.bonds).toContainEqual({ bondId: 'preciShip', stacks: 398, activeChars: 3 })
    expect(result.config.bonds).toContainEqual({ bondId: 'indomShip', stacks: 55, activeChars: 3 })
    expect(result.unmatched).toEqual([{ kind: '盟约', input: '看不清', candidates: expect.any(Array) }])
    expect(names(result.config.equips)).toEqual(['变形同构体/a', '谢拉格不融冰/b'])
    expect(result.rows.find((row) => row.input === '谢拉格不融冰')?.note).toContain('按进阶')
    expect(decodeConfig(encodeConfig(result.config))).toEqual(result.config)
  })

  it('超出装备槽的装备列为提醒，合并时保留原有盟约', () => {
    const base = { ...withOperator(defaultConfig, { operator: '玛恩纳' }), bonds: [{ bondId: 'kazimierzShip', stacks: 500, activeChars: 6 }] }
    const result = importLoadout(base, {
      bonds: [{ name: '突袭', stacks: 50 }],
      equipment: [{ name: '精准狙击镜' }, { name: '突袭手雷' }, { name: '天马之枪' }],
    })
    expect(result.config.equips).toHaveLength(2)
    expect(result.warnings.join()).toContain('天马之枪')
    expect(result.config.bonds.map((bond) => bond.bondId)).toEqual(['kazimierzShip', 'raidShip'])
    expect(importLoadout(base, { bonds: [{ name: '突袭', stacks: 50 }], replace: true }).config.bonds.map((bond) => bond.bondId)).toEqual(['raidShip'])
  })

  it('合并时未给的层数、档位沿用原配置，装备一件都没认出时保留原装备', () => {
    const base = { ...withOperator(defaultConfig, { operator: '玛恩纳' }), equips: ['chess_item_3_02_e_b'],
      bonds: [{ bondId: 'kazimierzShip', stacks: 500, activeChars: 3 }] }
    const result = importLoadout(base, { bonds: [{ name: '卡西米尔' }], equipment: [{ name: '看不清的装备' }] })
    expect(result.config.bonds).toEqual([{ bondId: 'kazimierzShip', stacks: 500, activeChars: 3 }])
    expect(result.config.equips).toEqual(['chess_item_3_02_e_b'])
    expect(result.warnings.join()).toContain('保留原有装备')
    expect(importLoadout(base, { equipment: [{ name: '突袭手雷' }] }).config.equips).toHaveLength(1)
  })
})
