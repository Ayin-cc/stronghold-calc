import bossesJson from '../data/generated/bosses.json' with { type: 'json' };
import type { BossData } from './types.ts';

/**
 * 非游戏数据的合成目标，供横向比较用（社区计算器常用的“0 防 / 0 法抗 / 0 元素抗性”木桩）。
 * 血量沿用假想敌：胄（boss_1）各规程的血量表，以便给出击杀用时；不带任何机制与免疫。
 * 攻击力为 0、不声明普攻类型：受击回技等依赖 Boss 攻击的机制仍按缺省攻击间隔计次，
 * 需要时用情景开关“Boss 的攻击目标：无人”关闭。
 */
const reference = (bossesJson as BossData[]).find(boss => boss.bossId === 'boss_1')!;

export const TEST_DUMMY_ID = 'dummy_zero';

export const testDummy: BossData = {
  bossId: TEST_DUMMY_ID,
  name: '测试木桩',
  enemyId: null,
  levelType: 'BOSS',
  description: '非游戏数据：0 防御、0 法术抗性、0 元素抗性，无机制与免疫；血量同假想敌：胄。',
  hpByMode: { ...reference.hpByMode },
  attributes: {
    atk: 0, def: 0, magicResistance: 0, maxHp: reference.attributes?.maxHp ?? 0, level: 0,
    epResistance: 0, epDamageResistance: 0,
    immunities: Object.fromEntries(Object.keys(reference.attributes?.immunities ?? {}).map(key => [key, false])),
  },
  abilities: [],
  attributeSource: ['synthetic:测试木桩（非游戏数据，血量取 boss_1）'],
  verified: true,
  image: null,
  hidden: false,
  mechanics: [],
};

export const syntheticBosses: BossData[] = [testDummy];
