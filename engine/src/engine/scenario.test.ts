import { expect, it, vi } from 'vitest';
import operators from '../data/generated/operators.json' with { type: 'json' };
import skills from '../data/generated/skills.json' with { type: 'json' };
import tokens from '../data/generated/tokens.json' with { type: 'json' };
import { calculate, operatorOptionsSchema, scenarioOptionsSchema } from './index.ts';
import type { BossData, CalcInput, OperatorData, SkillData, TokenData } from './types.ts';
import { resolveOperatorState, resolveTokenTier } from './operator-state.ts';

vi.mock('../data/generated/bosses.json', async importOriginal => {
  const { default: bosses } = await importOriginal<{ default: BossData[] }>();
  const base = bosses.find(boss => boss.bossId === 'boss_1')!;
  const boss = { ...base, bossId: 'scenario_boss', levelType: 'BOSS', normalAttackType: 'physical', mechanics: [],
    attributeSource: ['fixture.attributes={"baseAttackTime":4,"attackSpeed":100}'],
    attributes: { ...base.attributes!, def: 0, magicResistance: 0, epDamageResistance: 0, epResistance: 0, immunities: {} } };
  return { default: [...bosses, boss, { ...boss, bossId: 'scenario_armor',
    attributes: { ...boss.attributes, def: 100, magicResistance: 40, immunities: { groundBoundImmune: true } } }] };
});

const roster = operators as unknown as OperatorData[];
const levels = skills as unknown as Record<string, SkillData>;
function setup(name: string, slot: number, extra?: Partial<CalcInput>) {
  const data = roster.find(op => op.charId.endsWith('_' + name))!;
  const input: CalcInput = { charId: data.charId, skillId: data.skillIds[slot - 1]!, tier: 'b', bossId: 'scenario_boss',
    modeId: 'mode_single_10', equips: [], bonds: [], ...extra };
  const { operator, tier } = resolveOperatorState(data, input);
  const level = levels[input.skillId]!.levels[tier.skillLevel]!;
  const run = (operatorOptions?: CalcInput['operatorOptions'], durationSec?: number) => calculate({ ...input, durationSec, operatorOptions });
  const at = (durationSec: number, operatorOptions?: CalcInput['operatorOptions']) => run(operatorOptions, durationSec).totalDamage.value;
  return { input, operator, tier, level, bb: level.blackboard.nums, run, at };
}

it('schema 只向有相关干员、技能、装备或已激活盟约的输入提供选项', () => {
  const raid = { bondId: 'raidShip', stacks: 50, activeChars: 2 };
  const indom = { bondId: 'indomShip', stacks: 0, activeChars: 3 };
  const input = setup('judge', 3).input;
  const ids = (patch?: Partial<CalcInput>) => scenarioOptionsSchema({ ...input, ...patch }).map(option => option.id);
  expect(scenarioOptionsSchema()).toEqual([]);
  expect(ids()).toEqual(['bossAttackTarget', 'bossCoverage', 'hitLimit']);
  expect(ids({ bonds: [raid] })).not.toContain('raidBuffQualified');
  expect(ids({ bonds: [indom] })).toEqual(['bossAttackTarget', 'selfDefeatAtSec', 'allyDefeats', 'allyDefeatEverySec', 'bossCoverage', 'hitLimit']);
  expect(ids({ equips: ['chess_item_4_09_e_a'] })).toContain('allyDefeats');
  expect(scenarioOptionsSchema({ ...setup('skadi', 2).input, bonds: [raid] }).map(o => o.id)).toContain('raidBuffQualified');
  expect(operatorOptionsSchema(setup('blaze2', 2).input.charId, 'skchr_blaze2_2')).toEqual([]);
});

it('突袭关闭再部署的 (25+层数)% 加攻，仍获得 50 层全场攻速', () => {
  const { input, tier } = setup('skadi', 2);
  const gear = { ...input, bonds: [{ bondId: 'raidShip', activeChars: 2, stacks: 50 }] };
  const off = calculate({ ...gear, scenario: { raidBuffQualified: false } });
  const on = calculate(gear);
  expect(on.normal.stats.atk - off.normal.stats.atk).toBeCloseTo(tier.attributes.atk * .75, 8);
  expect(off.normal.stats.attackSpeed - calculate(input).normal.stats.attackSpeed).toBe(50);
  expect(on.normal.stats.attackSpeed).toBe(off.normal.stats.attackSpeed);
});

it('Boss 转火后斥罪既不获 4 秒一次的受击技力，也不反伤', () => {
  const { input, level, tier } = setup('judge', 3, { durationSec: 180 });
  const self = calculate({ ...input, scenario: { bossAttackTarget: 'self' } });
  const other = calculate({ ...input, scenario: { bossAttackTarget: 'other' } });
  const none = calculate({ ...input, scenario: { bossAttackTarget: 'none' } });
  expect(self.timeline?.firstCast).toBe(4 * Math.ceil((level.spCost - level.initSp) / level.increment));
  expect(other.timeline?.casts).toEqual([]);
  expect(other.normal.dps).toBeCloseTo(other.normal.stats.atk / other.normal.stats.attackInterval, 9);
  const reflect = self.normal.components.find(part => part.label === '荆棘环身')!;
  expect(reflect.dps).toBeCloseTo(self.normal.stats.atk * tier.talents[1]!.blackboard.nums.atk_scale! / 4, 9);
  expect(none.totalDamage).toEqual(other.totalDamage);
});

it('Boss 打玛恩纳时，非技能期反伤随休整加攻线性成长', () => {
  const { input, tier } = setup('mlynar', 3, { durationSec: 4 });
  const base = calculate(input);
  const self = calculate({ ...input, scenario: { bossAttackTarget: 'self' } });
  const trait = tier.trait!.blackboard.nums;
  const start = tier.talents.find(t => t.blackboard.nums.init_atk)?.blackboard.nums.init_atk ?? 0;
  const reflect = tier.talents[1]!.blackboard.nums.atk_scale!;
  // 第一段按每 4 秒一次折成连续伤害，取第 2 秒攻击面板即是四秒平均。
  expect(self.totalDamage.value - base.totalDamage.value).toBeCloseTo(
    reflect * tier.attributes.atk * (1 + start + (2 * trait.atk!) / trait.max_stack_cnt!), 8);
});

it('不屈重部署先重置技力，截断技能；队友的击倒可在同一秒各回一笔', () => {
  const { input } = setup('frostl', 2, { bonds: [{ bondId: 'indomShip', activeChars: 3, stacks: 0 }], durationSec: 180 });
  const base = calculate(input);
  const redeploy = calculate({ ...input, scenario: { selfDefeatAtSec: [60, 60] } });
  // 首开 54，60 秒打断，重部署后 54 秒再次开启。技能累计 6+25 秒。
  expect(redeploy.timeline).toEqual({ casts: [54, 114], ends: [60, 139], firstCast: 54, window: 180 });
  expect(redeploy.totalDamage.value).toBeCloseTo(149 * base.normal.dps + 31 * base.skill!.dps, 6);
  expect(redeploy.skill?.dps).toBeCloseTo(base.skill!.dps, 6);

  // 10 秒同时两次击倒补 10 SP，44 秒开技；60 秒锁技丢弃，69 秒技能结束后补 5 SP。
  const ally = calculate({ ...input, scenario: { allyDefeats: [69, 10, 60, 10] } });
  expect(ally.timeline).toEqual({ casts: [44, 118], ends: [69, 143], firstCast: 44, window: 180 });
  const drum = calculate({ ...input, equips: ['chess_item_4_09_e_b'], scenario: { allyDefeats: [10] } });
  expect(drum.timeline?.firstCast).toBe(54 - 5 - 4);
});

it('脱靶时无直接伤害或攻击回技，自动技能和自然技力仍沿原时钟', () => {
  const { input } = setup('frostl', 2);
  const base = calculate(input);
  const skill = calculate({ ...input, scenario: { bossCoverage: 'skill' } });
  const normal = calculate({ ...input, scenario: { bossCoverage: 'normal' } });
  expect(skill.timeline).toEqual(base.timeline);
  expect(skill.totalDamage.value).toBeCloseTo(50 * base.skill!.dps, 8);
  expect(normal.totalDamage.value).toBeCloseTo(130 * base.normal.dps, 8);
  const attack = setup('varkis', 1).input;
  const out = calculate({ ...attack, scenario: { bossCoverage: 'skill' } });
  expect(out.timeline?.casts).toEqual([]);
  expect(out.totalDamage.value).toBe(0);
  expect(out.killTimeSec).toBe(Infinity);
});

it('维什戴尔魂灵格数改变独立首发，主目标余震段数改变引爆概率', () => {
  const { operator, tier, run, at } = setup('wisdel', 1);
  const token = (tokens as unknown as Record<string, TokenData>)[tier.talents[1]!.tokenKey!]!;
  const ghost = resolveTokenTier(token, operator, tier)!;
  const level = levels[token.skillIds[0]!]!.levels[ghost.skillLevel]!;
  const shot = level.spCost - level.initSp;
  expect(at(shot) - at(shot, { 'wisdel.shadowAccess': 0 })).toBeCloseTo(ghost.attributes.atk, 8);
  expect(at(shot - .01)).toBeCloseTo(at(shot - .01, { 'wisdel.shadowAccess': 0 }), 8);
  const talent = tier.talents[0]!.blackboard.nums;
  const reduced = run({ 'wisdel.bodyHitProfile': 'partial' }).skill!;
  const quake = reduced.components.find(c => c.label === '地面余震')!;
  const bomb = reduced.components.find(c => c.source === 'talent:wisdel:1')!;
  expect(quake.hitsPerAttack).toBe(1);
  expect(bomb.hitsPerAttack).toBeCloseTo(talent['attack@prob']!, 9);
});

it('妮芙 S3 在队友凋亡期打元素并获得失魂和爆发叠攻', () => {
  const { tier, bb, level, run, at } = setup('nymph', 3);
  const first = level.spCost - level.initSp;
  const options = { 'nymph.externalNecrosis': 100 };
  // 2000 / 100 = 20 秒爆发，锁条到 35 秒；28 秒开技，首秒获得一层天赋及失魂，队友 800 跳伤不计入。
  const panel = run(options).skill!;
  const attack = tier.attributes.atk * (1 + bb.atk! + tier.talents[1]!.blackboard.nums.atk!);
  const burstScale = tier.trait?.blackboard.nums.damage_scale ?? 1;
  expect(at(first + 1, options) - at(first, options)).toBeCloseTo(burstScale *
    (attack / panel.stats.attackInterval + attack * tier.talents[0]!.blackboard.nums.element_atk_scale!), 7);
  expect(panel.components.some(c => c.damageType === 'elemental')).toBe(true);
  expect(panel.components.some(c => c.source === 'elemental:necrosis')).toBe(false);
});

it('逻各斯每两秒重锁时，首四秒按两段同样的斜率积分', () => {
  const { level, bb, tier, at, run } = setup('logos', 2);
  const options = { 'logos.lockContinuity': 2 };
  const result = run(options);
  const atk = result.skill!.stats.atk;
  const increment = bb['attack@atk_scale_delta']! / bb['attack@cooldown']!;
  // 第一个 2 秒的平均直击倍率为基础值 + 每秒成长 × 1 秒。天赋概率段和第二天赋逐击加算保持原口径。
  const t1 = tier.talents[0]!.blackboard.nums, t2 = tier.talents[1]!.blackboard.nums;
  const first = (level.spCost - level.initSp) /
    (level.increment + tier.trait!.blackboard.nums.sp! * (1 + t1.prob! * t1.emit_count!) / result.normal.stats.attackInterval);
  const expected = (atk * (bb['attack@atk_scale_base']! + increment) + t2.atk_addition!
    + t1.prob! * t1.emit_count! * (atk * t1.atk_scale! + t2.atk_addition!)) / bb['attack@cooldown']!;
  expect(at(first + 4, options) - at(first, options)).toBeCloseTo(4 * expected, 7);
  expect(at(first + 4, { 'logos.lockContinuity': -1 })).toBeCloseTo(at(first), 7);
});

it('荒芜拉普兰德只锁一枚时，少算一个开局浮游；重置时第二击不爬升', () => {
  const { tier, run, at } = setup('whitw2', 1);
  const normal = run().normal;
  const interval = normal.stats.attackInterval;
  const trait = tier.trait!.blackboard.nums;
  const drone = normal.stats.atk * trait.init_atk_scale!;
  expect(at(interval) - at(interval, { 'whitw2.droneTargeting': 'one' })).toBeCloseTo(drone, 8);
  expect(at(2 * interval) - at(2 * interval, { 'whitw2.droneTargeting': 'reset' }))
    .toBeCloseTo(2 * normal.stats.atk * trait.delta_atk_scale!, 8);
});

it('蕾缪安未通缉时没有瞄准倍率且不消耗 S2 弹药', () => {
  const { tier, bb, run } = setup('lemuen', 2);
  const plain = run({ 'lemuen.wantedCoverage': -1 });
  const wanted = run();
  const talent = tier.talents[0]!.blackboard.nums;
  expect(plain.skill!.components[0]!.perHit / plain.skill!.stats.atk)
    .toBeCloseTo(wanted.skill!.components[0]!.perHit / wanted.skill!.stats.atk
      / (bb['attack@fin_atk_scale']! * (talent.damage_scale! + (talent.damage_scale_add ?? 0))), 9);
  expect(plain.timeline?.ends).toEqual([]);
});

it('鸿雪可独立关闭打字机命中，近邻减防及本体攻击保持', () => {
  const { run } = setup('bgsnow', 3, { bossId: 'scenario_armor' });
  const on = run(), off = run({ 'bgsnow.machineCoverage': false });
  expect(off.normal.components).not.toContainEqual(expect.objectContaining({ label: '打字机' }));
  expect(off.normal.components[0]!.perHit).toBe(on.normal.components[0]!.perHit);
  const machine = on.normal.components.find(c => c.label === '打字机')!;
  expect(on.normal.dps - off.normal.dps).toBeCloseTo(machine.perHit * machine.hitsPerSec, 7);
});

it('塔露拉同波第二束按 15% 折减，仍按前半段 80 帧结算', () => {
  const { at, level, bb, run } = setup('oxi', 3);
  const first = level.spCost - level.initSp;
  const atk = run().skill!.stats.atk;
  // 初开后的 1 秒尚未叠怒，也未填满灼燃；第二束只增加 15% 的一束秒伤。
  expect(at(first + 1, { 'oxi.sameWaveHits': 2 }) - at(first + 1)).toBeCloseTo(
    atk * bb.heatwave_atk_scale! * bb.same_wave_repeat_damage_scale! / (80 / 30), 8);
});

it('塔露拉 S2 首次受击反击，增攻从此次触发后作用于普攻', () => {
  const { at, bb, run } = setup('oxi', 2);
  const incoming = { 'oxi.retaliationIncoming': true };
  const base = run().normal.stats;
  expect(run(incoming).timeline?.firstCast).toBe(4);
  expect(at(4, incoming) - at(4)).toBeCloseTo(base.atk * bb.retaliate_atk_scale!, 8);
  expect(at(4.5, incoming) - at(4, incoming)).toBeCloseTo(.5 * base.atk * (1 + bb.atk!) / base.attackInterval, 8);
});

it('引星棘刺区域未覆盖时移除减防与区域跳伤，保留技能循环', () => {
  const { at, level, bb, tier, run } = setup('thorn2', 3, { bossId: 'scenario_armor' });
  const first = level.spCost - level.initSp;
  const option = { 'thorn2.triangleCoverage': false };
  const panel = run().normal.stats;
  const throwScale = tier.trait?.blackboard.nums.atk_up ?? 1;
  // 首秒尚无成长层。防御从 100 降为 100×(1+def)，法抗同理。
  const dot = panel.atk * throwScale * bb.atk_scale! * (1 - .4 * (1 + bb.magic_resistance!));
  const def = -100 * bb.def! / panel.attackInterval;
  expect(at(first + 1) - at(first + 1, option)).toBeCloseTo(dot + def, 7);
  expect(run(option).timeline).toEqual(run().timeline);
});

it('史尔特尔 10%/s 治疗在 30 秒开始净掉血，随后再撑 sqrt(600) 秒', () => {
  const { run, at, level } = setup('surtr', 3);
  const first = level.spCost - level.initSp;
  const heal = { 'surtr.twilightHealing': 10 };
  // 满血期间不存下治疗，临界点后净自损仍以原斜率爬升。
  const lethal = 30 + Math.sqrt(600);
  expect(at(first + lethal, heal) - at(first + lethal - 1, heal))
    .toBeCloseTo(run(heal).skill!.components[0]!.dps, 8);
  const sustained = { 'surtr.twilightHealing': 20 };
  expect(at(120, sustained) - at(119, sustained)).toBeCloseTo(run(sustained).skill!.components[0]!.dps, 8);
  expect(at(120) - at(119)).toBe(0);
});

it('仇白无外源停顿且目标免疫束缚时，平时无入隙，S2 自带停顿照常命中', () => {
  const { run } = setup('qiubai', 2, { bossId: 'scenario_armor' });
  const off = run({ 'qiubai.externalSlow': false }), on = run();
  const normal = on.normal.components.find(c => c.label === '入隙天赋')!;
  expect(on.normal.dps - off.normal.dps).toBeCloseTo(normal.perHit * normal.hitsPerSec, 9);
  expect(off.skill!.dps).toBeCloseTo(on.skill!.dps, 9);
});

it('丰川祥子 S3 分流后同批两枚命中；远位普攻以天赋上限计算穿透', () => {
  const { run, tier } = setup('oblvns', 3);
  const split = { 'oblvns.noteTrajectory': 'split' };
  expect(run(split).skill!.dps).toBeCloseTo(run().skill!.dps / 2, 8);
  const armored = setup('oblvns', 3, { bossId: 'scenario_armor' });
  const far = armored.run({ 'oblvns.noteTrajectory': 'far' }).normal;
  const talent = tier.talents[0]!.blackboard.nums;
  const armor = 100 * (1 - talent.max_cnt! * talent.def_penetrate_ratio!);
  expect(far.components[0]!.perHit).toBeCloseTo(far.stats.atk * tier.trait!.blackboard.nums.atk_scale! - armor, 8);
});

it('烛煌 S1 火圈脱靶使首秒少掉一跳等效伤害，灼燃积累为零', () => {
  const { at, run, level, bb } = setup('blaze2', 1);
  const first = level.spCost - level.initSp;
  const off = { 'blaze2.ringHitsBoss': false };
  expect(at(first + 1) - at(first + 1, off)).toBeCloseTo(
    run(off).normal.stats.atk * bb.atk_scale! / bb.interval!, 8);
  expect(run(off).elemental?.perSec).toBe(0);
});
