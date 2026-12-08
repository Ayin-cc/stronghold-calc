import { expect, it, vi } from 'vitest';
import operatorsJson from '../../../data/generated/operators.json' with { type: 'json' };
import skillsJson from '../../../data/generated/skills.json' with { type: 'json' };
import { calculate, operatorOptionsSchema } from '../../index.ts';
import type { BossData, CalcInput, CalcResult, OperatorData, SkillData } from '../../types.ts';

// 以假想敌：胄为底稿构造 0 / 30 法抗目标，保留相同的防御、血量和其他字段。
vi.mock('../../../data/generated/bosses.json', async importOriginal => {
  const { default: bosses } = await importOriginal<{ default: BossData[] }>();
  const boss = bosses.find(b => b.bossId === 'boss_1')!;
  return { default: [...bosses, ...[0, 30].map(res => ({ ...boss, bossId: `morphs_res_${res}`,
    attributes: { ...boss.attributes, magicResistance: res } }))] };
});

const charId = 'char_4152_morphs';
const s3 = 'skchr_morphs_3';
const op = (operatorsJson as unknown as OperatorData[]).find(o => o.charId === charId)!;
const skills = skillsJson as unknown as Record<string, SkillData>;
const full = { 'morphs.penMode': 'full', 'morphs.blocked': true, 'morphs.s3Kills': 0 };
const input: CalcInput = { charId, tier: 'b', skillId: s3, diyShopLevel: 6, bossId: 'morphs_res_0',
  modeId: 'mode_single_10', equips: [], bonds: [], operatorOptions: full };
const main = (result: CalcResult) => result.skill!.components[0]!;
const crash = (result: CalcResult) => result.skill!.components.find(c => c.source === 'talent:morphs:2');
const token = (result: CalcResult) => result.skill!.components.find(c => c.label === '卡尔顿');

it('莫菲丝是维多利亚自选干员，技能与模组随费用阶和棋子阶级选取', () => {
  expect(op).toMatchObject({ bondIds: ['victoriaShip'], diy: true, shopLevel: 6,
    skillIds: ['skchr_morphs_1', 'skchr_morphs_2', s3],
    tiers: { a: { skillLevel: 4, uniEquipLevel: 0 }, b: { skillLevel: 7, uniEquipId: 'uniequip_002_morphs', uniEquipLevel: 3 } },
    diyVariants: { 5: { a: { skillLevel: 4 }, b: { skillLevel: 7, uniEquipLevel: 1 } } } });
  expect(op.tokenIds).toEqual(['token_10073_morphs_ghost']);
  expect(operatorOptionsSchema(charId, 'skchr_morphs_1').map(o => [o.id, o.kind, o.default])).toEqual([
    ['morphs.blocked', 'toggle', true], ['morphs.penMode', 'select', 'ramp'], ['morphs.s1Kills', 'int', 2],
    ['morphs.crashStack', 'toggle', false],
  ]);
  expect(operatorOptionsSchema(charId, 'skchr_morphs_2').map(o => o.id)).toEqual(['morphs.blocked', 'morphs.penMode']);
  expect(operatorOptionsSchema(charId, s3).slice(-2)).toMatchObject([{ id: 'morphs.s3Kills', kind: 'int', default: 1, min: 0, max: 4 }, { id: 'morphs.crashStack', default: false }]);
  expect(operatorOptionsSchema(charId, 'unknown')).toEqual([]);
});

it('S3 按七级倍率依次结算模组、主击与撞击，卡尔顿对单 Boss 单独计入', () => {
  const plain = calculate(input);
  const hit = calculate({ ...input, operatorOptions: { ...full, 'morphs.s3Kills': 1 } });
  const unblocked = calculate({ ...input, operatorOptions: { ...full, 'morphs.blocked': false } });
  const bb = skills[s3]!.levels[7]!.blackboard.nums;
  const a = plain.normal.stats.atk;
  // 0 抗，主击 2.3A×1.15×2，每 1.6 秒一次；卡尔顿 150 法伤每秒一次，独立于阻挡特性的乘区。
  const ownerHit = a * (1 + bb.atk!) * 1.15 * bb['attack@atk_scale']!;
  expect(main(plain).perHit).toBeCloseTo(ownerHit, 8);
  expect(token(plain)).toMatchObject({ damageType: 'arts', perHit: 150, hitsPerSec: 1 });
  expect(plain.skill!.dps).toBeCloseTo(ownerHit / 1.6 + 150, 8);
  // 加一次撞击，每次 5 跳、每跳取撞击时的攻击力 .15×(1+S3加攻)A；不乘阻挡倍率。
  expect(crash(hit)!.hitsPerAttack).toBe(5);
  expect(crash(hit)!.perHit).toBeCloseTo(.15 * a * (1 + bb.atk!), 8);
  expect(hit.skill!.dps - plain.skill!.dps).toBeCloseTo(.15 * a * (1 + bb.atk!) * 5 / 1.6, 8);
  expect(main(unblocked).perHit).toBeCloseTo(ownerHit / 1.15, 8);
  expect(unblocked.skill!.dps).toBeCloseTo(ownerHit / 1.15 / 1.6, 8);
  expect(token(unblocked)).toBeUndefined();
});

it('圆舞曲满层法穿随潜能变化，逐层模式在开场到达上限前少打伤害', () => {
  const config = { ...input, bossId: 'morphs_res_30' };
  // 15 层每层 1 点；满潜 18 层每层 1.2 点。卡尔顿自己的 150 法伤始终按 30 抗结算。
  for (const [potential, effective] of [[0, 15], [5, 8.4]] as const) {
    const result = calculate({ ...config, potential });
    expect(main(result).derivation.find(step => step.label === '穿透后有效防御/法抗')!.value).toBeCloseTo(effective, 8);
    expect(main(result).perHit).toBeCloseTo(result.skill!.stats.atk * 1.15 * 2 * (1 - effective / 100), 8);
    expect(token(result)!.perHit).toBeCloseTo(105, 8);
  }
  const ramp = { ...full, 'morphs.penMode': 'ramp' };
  const a = calculate(config).normal.stats.atk;
  const at = (durationSec: number, operatorOptions: CalcInput['operatorOptions']) =>
    calculate({ ...config, durationSec, operatorOptions }).totalDamage.value;
  // [0,1)、[1,2)、[2,3) 的法抗分别为 30、29、28；满层全程为 15。15 秒之后每秒伤害相等。
  expect(at(3, ramp)).toBeCloseTo(a * 1.15 / 1.6 * (.70 + .71 + .72) + 3 * 105, 8);
  expect(at(3, ramp)).toBeLessThan(at(3, full));
  expect(at(17, ramp) - at(16, ramp)).toBeCloseTo(at(17, full) - at(16, full), 8);
  // 无阻挡且不开撞击，没有叠层来源。
  const unblocked = { ...ramp, 'morphs.blocked': false };
  expect(at(39, unblocked)).toBe(at(39, { ...unblocked, 'morphs.penMode': 'none' }));
  // 开撞击后，第一发在 7+1.6 秒完成，在下一段伤害中使用 29 抗。
  const crashing = { ...unblocked, 'morphs.s3Kills': 1 };
  expect(at(9, crashing)).toBeGreaterThan(at(9, { ...crashing, 'morphs.penMode': 'none' }));
});

it('S1 第一次用 500%，之后才消耗上一发留下的星星', () => {
  const config = { ...input, skillId: 'skchr_morphs_1' };
  const run = (s1Kills: number, durationSec: number) => calculate({ ...config, durationSec,
    operatorOptions: { ...full, 'morphs.s1Kills': s1Kills } });
  const plain = run(0, 7);
  const a = plain.normal.stats.atk;
  const burstAt = (time: number, kills: number) => {
    const result = run(kills, time);
    return result.totalDamage.value - run(kills, time - .01).totalDamage.value - result.normal.dps * .01;
  };
  // 11−4=7 初开，之后是 18、29 秒。0 击倒每次为 5×1.15A；2 击倒首发不加星星，
  // 第二发起乘 (1 + 2×.15)，每发另有 5×.15A 的撞击。
  expect(plain.lifecycle).toBe('instant');
  expect(plain.timeline?.casts).toEqual([7]);
  expect(plain.timeline?.ends).toEqual([7]);
  expect(crash(plain)).toBeUndefined();
  expect(burstAt(7, 2)).toBeCloseTo(a * (5 * 1.15 + .75), 7);
  for (const time of [18, 29]) {
    expect(burstAt(time, 0)).toBeCloseTo(a * 5 * 1.15, 7);
    expect(burstAt(time, 2)).toBeCloseTo(a * (5 * 1.3 * 1.15 + .75), 7);
  }
});

it('S3 初动 7 秒、持续 32 秒、每次回复 37 秒，时间轴包括第三次施放', () => {
  // 第一轮 [37−30, 7+32]，之后每隔 37+32 秒再开，176 秒时第三轮尚未结束。
  const result = calculate({ ...input, durationSec: 176 });
  expect(result.cycle).toMatchObject({ spRecoverSec: 37, skillDurationSec: 32 });
  expect(result.timeline).toEqual({ casts: [7, 76, 145], ends: [39, 108], firstCast: 7, window: 176 });
});

it.each([['a', 6, 4, 1], ['b', 5, 7, 1.15]] as const)('%s 阶 %i 费按实际技能等级、模组特性和基础天赋结算', (tier, diyShopLevel, skillLevel, trait) => {
  const config = { ...input, tier, diyShopLevel, bossId: 'morphs_res_30' };
  const blocked = calculate({ ...config, operatorOptions: { ...full, 'morphs.s3Kills': 1 } });
  const unblocked = calculate({ ...config, operatorOptions: { ...full, 'morphs.s3Kills': 1, 'morphs.blocked': false } });
  const level = skills[s3]!.levels[skillLevel]!;
  const bb = level.blackboard.nums;
  const a = blocked.normal.stats.atk;
  // 无模组与一级模组均 15×.8=12 点穿透，30 抗剩 18；撞击同乘 .82，单跳为 .10×(1+S3加攻)A。
  expect(main(blocked).perHit).toBeCloseTo(a * (1 + bb.atk!) * trait * bb['attack@atk_scale']! * .82, 8);
  expect(main(blocked).perHit).toBeCloseTo(main(unblocked).perHit * trait, 8);
  expect(crash(blocked)!.perHit).toBeCloseTo(.10 * a * (1 + bb.atk!) * .82, 8);
  expect(blocked.cycle?.skillDurationSec).toBe(level.duration);
});

it('S2 读取七级的加攻和攻速，按沉睡免疫给出惊醒近似说明', () => {
  const config = { ...input, skillId: 'skchr_morphs_2' };
  const result = calculate(config);
  // 技能 +177% 攻击、+66 攻速；1.6/1.66 折到 29 帧，单发 2.77A×1.15，另有卡尔顿 150 DPS。
  expect(result.skill!.stats.attackInterval).toBe(29 / 30);
  expect(result.skill!.dps).toBeCloseTo(result.normal.stats.atk * 2.77 * 1.15 / (29 / 30) + 150, 8);
  expect(result.notes.join('')).not.toContain('未计入噩梦惊醒伤害');
  expect(calculate({ ...config, bossId: 'boss_17' }).notes.join('')).toContain('未计入噩梦惊醒伤害');
});

it('奥术成员的撞击每跳各触发一次奥术附加法伤，按撞击时攻击力计算；非成员不变', () => {
  const giver = 'chess_item_3_07_e_a';
  const arcane = [{ bondId: 'arcaneShip', stacks: 100, activeChars: 2 }];
  const crashOn = { ...full, 'morphs.s3Kills': 1 };
  const member = calculate({ ...input, equips: ['chess_item_6_03_e_a', giver], bonds: arcane, operatorOptions: crashOn });
  const outsider = calculate({ ...input, bonds: arcane, operatorOptions: crashOn });
  const extra = member.skill!.components.find(c => c.label === '撞击·奥术附加')!;
  // 撞击 .15A′、奥术 (.2+.004×100)A′=.6A′，同为法伤、同穿透、同目标 → 单跳之比恰为 4。
  expect(extra).toMatchObject({ source: 'bond:arcaneShip', damageType: 'arts', hitsPerAttack: 5 });
  expect(extra.perHit / crash(member)!.perHit).toBeCloseTo(.6 / .15, 9);
  expect(extra.hitsPerSec).toBeCloseTo(crash(member)!.hitsPerSec, 12);
  expect(outsider.skill!.components.some(c => c.label === '撞击·奥术附加')).toBe(false);
  // 卡尔顿自身的攻击来源是召唤物，不触发。
  expect(member.skill!.components.filter(c => c.source === 'bond:arcaneShip')).toHaveLength(2);
});

it('S3 击倒卡尔顿数：默认不叠加时 1–4 只结果相同；打开叠加后撞击与奥术按只数倍增', () => {
  const run = (kills: number, stack: boolean) => calculate({ ...input, equips: ['chess_item_6_03_e_a', 'chess_item_3_07_e_a'],
    bonds: [{ bondId: 'arcaneShip', stacks: 100, activeChars: 2 }],
    operatorOptions: { ...full, 'morphs.s3Kills': kills, 'morphs.crashStack': stack } });
  const one = run(1, false), none = run(0, false);
  expect(run(3, false).skill!.dps).toBeCloseTo(one.skill!.dps, 9);
  expect(crash(none)).toBeUndefined();
  const perCrash = one.skill!.dps - none.skill!.dps;
  // 叠加：每次攻击 n 次撞击，各 5 跳并各带奥术附加（满层穿透下与 n 成正比）。
  for (const n of [2, 3, 4]) {
    const stacked = run(n, true);
    expect(stacked.skill!.dps - none.skill!.dps).toBeCloseTo(n * perCrash, 6);
    expect(crash(stacked)).toMatchObject({ label: `碰碰撞圆舞曲·撞击 ×${n}`, hitsPerAttack: 5 * n });
  }
  expect(calculate({ ...input, operatorOptions: { ...full, 'morphs.s3Kills': 99 } }).skill!.dps)
    .toBeCloseTo(calculate({ ...input, operatorOptions: { ...full, 'morphs.s3Kills': 4 } }).skill!.dps, 9);
});

it('测试木桩与 0 法抗胄对纯法伤干员结果一致（法伤不看防御）', () => {
  const onDummy = calculate({ ...input, bossId: 'dummy_zero' });
  const onZeroRes = calculate(input);
  expect(onDummy.skill!.dps).toBeCloseTo(onZeroRes.skill!.dps, 6);
  expect(onDummy.totalDamage.value).toBeCloseTo(onZeroRes.totalDamage.value, 4);
});
