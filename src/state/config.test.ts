import { describe, expect, it } from 'vitest'
import { bonds, bossById, bosses, equips, modes, operatorById } from '../data'
import { decodeConfig, encodeConfig } from './codec'
import { calculationInput, defaultConfig, normalizeConfig, normalizeTimes, reviseConfig } from './config'

describe('配置序列化', () => {
  it('用带版本号的短 hash 恢复默认值', () => {
    expect(encodeConfig(defaultConfig)).toBe('#v1.e30')
    expect(decodeConfig('#v1.e30')).toEqual(defaultConfig)
  })

  it('往返保留非默认字段与引擎声明的干员选项', () => {
    const config = normalizeConfig({
      ...defaultConfig,
      charId: 'char_4152_morphs',
      skillId: 'skchr_morphs_3',
      uniEquipId: 'uniequip_002_morphs',
      cultivation: 1,
      potential: 2,
      flatAtk: 123,
      flatAttackSpeed: 30,
      modeId: 'mode_multi_normal',
      durationSec: 300,
      equips: [equips[0].chessId],
      bonds: [{ bondId: bonds[0].bondId, activeChars: 3, stacks: 100 }],
      operatorOptions: { 'morphs.blocked': false, 'morphs.penMode': 'full' },
    })
    const hash = encodeConfig(config)
    expect(config.operatorOptions).toEqual({ 'morphs.blocked': false, 'morphs.penMode': 'full' })
    expect(hash).toMatch(/^#v1\.[A-Za-z0-9_-]+$/)
    expect(decodeConfig(hash)).toEqual(config)
  })

  it.each(['', '#v2.e30', '#v1.YQ', '#v1.W10', '#v1.a==='])('拒绝不受支持的 hash %s', (hash) => {
    expect(decodeConfig(hash)).toBeNull()
  })
})

describe('配置合法性修正', () => {
  it('只提供个人 1–20 和联合四档', () => {
    expect(modes.map(({ modeId }) => modeId)).toEqual([
      ...Array.from({ length: 20 }, (_, index) => `mode_single_${index + 1}`),
      'mode_multi_funny', 'mode_multi_normal', 'mode_multi_hard', 'mode_multi_abyss',
    ])
  })

  it('从非法数据恢复可计算的配置并保留合法值', () => {
    const equipId = equips[0].chessId
    const bondId = bonds[0].bondId
    const slots = operatorById.get(defaultConfig.charId)!.tiers.a.equipSlotNum
    const config = normalizeConfig({
      charId: 'unknown',
      tier: 'a',
      skillId: 'unknown',
      uniEquipId: 'uniequip_002_wisdel',
      cultivation: 999,
      potential: -2,
      flatAtk: 32.5,
      flatAttackSpeed: -3,
      bossId: 'missing',
      modeId: 'mode_single_funny',
      durationSec: 1000,
      equips: ['missing', ...Array.from({ length: slots + 2 }, () => equipId)],
      bonds: [{ bondId: 'missing' }, { bondId, activeChars: -1, stacks: 1200 }, { bondId, stacks: 1 }],
      bossMechanics: { missing: true },
      operatorOptions: { keep: true, discard: [], invalid: Infinity },
    })

    expect(config).toEqual({
      ...defaultConfig,
      tier: 'a',
      potential: 0,
      flatAtk: 32,
      durationSec: 600,
      equips: Array.from({ length: slots }, () => equipId),
      bonds: [{ bondId, activeChars: 0, stacks: 999 }],
    })
    expect(normalizeConfig(null)).toEqual(defaultConfig)
  })

  it('切技能时保留共用选项，丢弃失效、无效或等于默认的选项', () => {
    const morphs = reviseConfig(defaultConfig, { charId: 'char_4152_morphs' })
    expect(morphs.skillId).toBe('skchr_morphs_3')
    const configured = reviseConfig(morphs, { operatorOptions: {
      'morphs.blocked': false, 'morphs.penMode': 'ramp', 'morphs.s3Kills': 0, unknown: true,
    } })
    expect(configured.operatorOptions).toEqual({ 'morphs.blocked': false, 'morphs.s3Kills': 0 })

    const s1 = reviseConfig(configured, { skillId: 'skchr_morphs_1' })
    expect(s1.operatorOptions).toEqual({ 'morphs.blocked': false })
    const withKills = reviseConfig(s1, { operatorOptions: { ...s1.operatorOptions, 'morphs.s1Kills': 99 } })
    expect(withKills.operatorOptions).toEqual({ 'morphs.blocked': false, 'morphs.s1Kills': 4 })
    expect(reviseConfig(withKills, { charId: defaultConfig.charId }).operatorOptions).toBeUndefined()
  })

  it('缩减装备槽并保留练度、盟约，切回精锐时恢复合法模组', () => {
    const operator = [...operatorById.values()].find((op) =>
      op.tiers.b.equipSlotNum > op.tiers.a.equipSlotNum && op.uniEquips?.length)!
    const module = operator.uniEquips![0].uniEquipId
    const gear = Array.from({ length: operator.tiers.b.equipSlotNum }, () => equips[0].chessId)
    const bond = { bondId: 'swiftShip', activeChars: 2, stacks: 50 }
    const elite = reviseConfig(defaultConfig, {
      charId: operator.charId, uniEquipId: module, equips: gear, bonds: [bond], potential: 2,
    })
    const ordinary = reviseConfig(elite, { tier: 'a' })
    expect(ordinary.equips).toEqual(gear.slice(0, operator.tiers.a.equipSlotNum))
    expect(calculationInput(ordinary).uniEquipId).toBeNull()
    expect(ordinary.bonds).toContainEqual(bond)
    expect(ordinary.skillId).toBe(elite.skillId)
    expect(ordinary.potential).toBe(2)
    const restored = decodeConfig(encodeConfig(ordinary))!
    expect(reviseConfig(restored, { tier: 'b' }).uniEquipId).toBe(module)
    expect(elite.equips).toEqual(gear)
  })

  it('保留自带盟约默认激活与显式关闭，校正灵巧范围和强化策略', () => {
    const morphs = reviseConfig(defaultConfig, { charId: 'char_4152_morphs' })
    expect(calculationInput(morphs).bonds).toContainEqual({ bondId: 'victoriaShip', stacks: 0, activeChars: 3 })
    const bandId = bonds.find((bond) => bond.bondId === 'siracusaShip')!.variants![0].bandId
    const setting = normalizeConfig({ ...morphs, bonds: [
      { bondId: 'victoriaShip', activeChars: 0, stacks: 0, inRange: false },
      { bondId: 'siracusaShip', activeChars: 3, stacks: 60, bandId },
      { bondId: 'skillfulShip', activeChars: 2, stacks: 50, inRange: false },
    ] })
    expect(calculationInput(setting).bonds).toEqual([
      { bondId: 'victoriaShip', activeChars: 0, stacks: 0 },
      { bondId: 'siracusaShip', activeChars: 3, stacks: 60 },
      { bondId: 'skillfulShip', activeChars: 2, stacks: 50, inRange: false },
    ])
  })

  it('换 Boss 后记住原 Boss 的机制设置', () => {
    const boss = [...bossById.values()].find((entry) => entry.mechanics?.some((mechanic) => mechanic.effect))!
    const mechanic = boss.mechanics!.find((entry) => entry.effect)!
    const flags = { [mechanic.id]: !mechanic.defaultOn }
    const configured = reviseConfig(defaultConfig, { bossId: boss.bossId, bossMechanics: flags })
    const away = reviseConfig(configured, { bossId: boss.bossId === 'boss_1' ? 'boss_2' : 'boss_1' })
    expect(away.bossMechanics).toBeUndefined()
    expect(reviseConfig(decodeConfig(encodeConfig(away))!, { bossId: boss.bossId }).bossMechanics).toEqual(flags)
  })
})

describe('部署情景与窗口', () => {
  const indom = { bondId: 'indomShip', stacks: 0, activeChars: 3 }
  it('只保留当前 schema 中的非默认项，时刻列表夹取、排序并保留重复', () => {
    const config = normalizeConfig({ ...defaultConfig, charId: 'char_4064_mlynar', skillId: 'skchr_mlynar_3', bonds: [indom],
      scenario: { selfDefeatAtSec: [900, 60.04, -3, 'x'], bossCoverage: 'always', raidBuffQualified: false, allyDefeats: [30, 30] } })
    // 玛恩纳的独立时间轴已接入“队友倒地”；Boss 覆盖为默认值、突袭不满足条件，二者被丢弃。
    expect(config.scenario).toEqual({ selfDefeatAtSec: [0, 60, 360], allyDefeats: [30, 30] })
    // 引擎接收逻辑秒：现实秒 × 2 倍速。
    expect(calculationInput(config)).toMatchObject({ durationSec: 360, scenario: { selfDefeatAtSec: [0, 120, 720], allyDefeats: [60, 60] } })
    const logical = normalizeConfig({ ...config, speed: 1, scenario: { selfDefeatAtSec: [900] } })
    expect(logical.scenario).toEqual({ selfDefeatAtSec: [720] })
    expect(calculationInput(logical)).toMatchObject({ durationSec: 180, scenario: { selfDefeatAtSec: [720] } })
    expect(normalizeTimes([30, 12.34, 30], 0, 720)).toEqual([12.3, 30, 30])
  })
  it('不满足条件的情景项被丢弃；到击杀只存 true', () => {
    const config = normalizeConfig({ ...defaultConfig, scenario: { selfDefeatAtSec: [60] }, toKill: 'yes' })
    expect(config.scenario).toBeUndefined()
    expect(config.toKill).toBeUndefined()
    expect(normalizeConfig({ ...defaultConfig, toKill: true }).toKill).toBe(true)
    expect(calculationInput(normalizeConfig({ ...defaultConfig, toKill: true }))).not.toHaveProperty('toKill')
  })
})

import { upsertBond } from './bonds'
describe('盟约列表顺序', () => {
  it('修改已有盟约原位替换，新盟约追加', () => {
    const list = [{ bondId: 'a', stacks: 0, activeChars: 2 }, { bondId: 'b', stacks: 0, activeChars: 2 }, { bondId: 'c', stacks: 0, activeChars: 2 }]
    expect(upsertBond(list, { bondId: 'a', stacks: 100, activeChars: 3 }).map((b) => b.bondId)).toEqual(['a', 'b', 'c'])
    expect(upsertBond(list, { bondId: 'a', stacks: 100, activeChars: 3 })[0]).toMatchObject({ stacks: 100, activeChars: 3 })
    expect(upsertBond(list, { bondId: 'd', stacks: 0, activeChars: 2 }).map((b) => b.bondId)).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('测试木桩', () => {
  it('木桩可选、排在 Boss 列表首位，并能存进网址', () => {
    expect(bosses[0]!.bossId).toBe('dummy_zero')
    const config = normalizeConfig({ ...defaultConfig, bossId: 'dummy_zero', modeId: 'mode_multi_abyss' })
    expect(config).toMatchObject({ bossId: 'dummy_zero', modeId: 'mode_multi_abyss' })
    expect(decodeConfig(encodeConfig(config))).toEqual(config)
  })
})

describe('三人不屈按间隔被击倒', () => {
  it('间隔按现实秒保存，送引擎前 × 倍速', () => {
    const config = normalizeConfig({ ...defaultConfig, charId: 'char_4064_mlynar', skillId: 'skchr_mlynar_3',
      bonds: [{ bondId: 'indomShip', stacks: 0, activeChars: 3 }], scenario: { allyDefeatEverySec: 15 } })
    expect(config.scenario).toEqual({ allyDefeatEverySec: 15 })
    expect(calculationInput(config).scenario).toEqual({ allyDefeatEverySec: 30 })
    // 上限 600 逻辑秒 = 300 现实秒。
    expect(normalizeConfig({ ...config, scenario: { allyDefeatEverySec: 999 } }).scenario).toEqual({ allyDefeatEverySec: 300 })
  })
})
