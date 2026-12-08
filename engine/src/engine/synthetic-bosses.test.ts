import { expect, it } from 'vitest';
import bossesJson from '../data/generated/bosses.json' with { type: 'json' };
import { calculate, testDummy, TEST_DUMMY_ID } from './index.ts';
import type { BossData } from './types.ts';

const boss1 = (bossesJson as BossData[]).find(b => b.bossId === 'boss_1')!;

it('测试木桩：0 防 0 抗 0 元素抗性，无机制与免疫，血量表同假想敌：胄，不在生成数据里', () => {
  expect((bossesJson as BossData[]).some(b => b.bossId === TEST_DUMMY_ID)).toBe(false);
  expect(testDummy.attributes).toMatchObject({ def: 0, magicResistance: 0, epResistance: 0, epDamageResistance: 0, atk: 0 });
  expect(Object.values(testDummy.attributes!.immunities).every(v => v === false)).toBe(true);
  expect(testDummy.mechanics).toEqual([]);
  expect(testDummy.hpByMode).toEqual(boss1.hpByMode);
});

it('物理伤害对木桩不扣防御：单次伤害与总伤高于 1000 防的胄，击杀用时有限', () => {
  const base = { charId: 'char_1035_wisdel', tier: 'b' as const, skillId: 'skchr_wisdel_3', modeId: 'mode_multi_abyss', equips: [], bonds: [] };
  const dummy = calculate({ ...base, bossId: TEST_DUMMY_ID });
  const armored = calculate({ ...base, bossId: 'boss_1' });
  expect(dummy.normal.components[0]!.perHit).toBeGreaterThan(armored.normal.components[0]!.perHit);
  expect(dummy.totalDamage.value).toBeGreaterThan(armored.totalDamage.value);
  expect(Number.isFinite(dummy.killTimeSec)).toBe(true);
});
