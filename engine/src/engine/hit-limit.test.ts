import { describe, expect, it } from 'vitest';
import { calculate } from './calc.ts';
import { BOSS_HIT_LIMIT, damage, limitedPerHit, unlimited, withHitLimit, withHitScale } from './damage.ts';
import { scaledCurve } from './equip-curve.ts';
import { firstCrossing } from './swift.ts';
import { TEST_DUMMY_ID } from './synthetic-bosses.ts';
import type { CalcInput } from './types.ts';

describe('限伤：对 Boss 的单次伤害达到 300000 整次作废', () => {
  const hit = (attack: number) => withHitLimit(BOSS_HIT_LIMIT, () => damage({ attack, type: 'true' }));

  it('向上取整后达到 300000 记 0，不截断；未达到的照常结算', () => {
    expect(hit(299999).value.perHit).toBe(299999);
    expect(hit(299999).cancelled).toBeUndefined();
    // 299999.2 向上取整为 300000。
    expect(hit(299999.2).value.perHit).toBe(0);
    const big = hit(450000);
    expect(big.value).toMatchObject({ perHit: 0, total: 0 });
    expect(big.cancelled).toEqual({ count: 1, max: 450000 });
    expect(big.value.derivation.at(-1)?.source).toBe('rule:boss-hit-limit');
  });

  it('不在限伤范围内调用时不作废', () => {
    expect(damage({ attack: 450000, type: 'true' }).perHit).toBe(450000);
    expect(limitedPerHit(450000)).toBe(450000);
    expect(withHitLimit(BOSS_HIT_LIMIT, () => limitedPerHit(450000)).value).toBe(0);
  });

  it('概率提升攻击力的两个分支各自判定，再按成功占比加权', () => {
    // 未提升 200000 照常，提升 ×2 后 400000 作废：期望 = 0.75 × 200000。
    const { value } = withHitLimit(BOSS_HIT_LIMIT, () =>
      damage({ attack: 200000, type: 'true', proc: { probability: .25, scale: 2, source: 'test' } }));
    expect(value.perHit).toBeCloseTo(150000, 6);
  });

  it('弱点伤害先按未作废的伤害取较高类型，选定后再判定', () => {
    // 物理 400000（目标 0 防御）高于法术 200000（50 法抗）：取物理，随后整次作废，而不是退回法术。
    const target = { attributes: { def: 0, magicResistance: 50 } } as never;
    const { value } = withHitLimit(BOSS_HIT_LIMIT, () =>
      damage({ attack: 400000, type: 'physical', target, weakness: { source: 'test' } }));
    expect(value).toMatchObject({ perHit: 0, type: 'physical' });
  });

  it('结算后还要乘的倍率先计入再判定，unlimited 内不判定', () => {
    // 200000 ×1.6 = 320000 达到限伤：返回未放大的 0，作废记录写放大后的值。
    const scaled = withHitLimit(BOSS_HIT_LIMIT, () => withHitScale(() => 1.6, () => damage({ attack: 200000, type: 'true' })));
    expect(scaled.value.perHit).toBe(0);
    expect(scaled.cancelled?.max).toBeCloseTo(320000, 6);
    // 只放大法术时，真实伤害不受影响。
    const typed = withHitLimit(BOSS_HIT_LIMIT, () => withHitScale(t => t === 'arts' ? 2 : 1, () => damage({ attack: 200000, type: 'true' })));
    expect(typed.value.perHit).toBe(200000);
    expect(withHitLimit(BOSS_HIT_LIMIT, () => unlimited(() => damage({ attack: 450000, type: 'true' }).perHit)).value).toBe(450000);
  });

  it('倍率曲线扣掉放大后作废的命中再放大', () => {
    // 第 0、1、2… 秒各命中一次 200000；前 10 秒的 10 次 ×1.6 后全部作废。
    const at = (t: number) => t < 0 ? 0 : (Math.floor(t + 1e-9) + 1) * 200000;
    const steps = [{ from: 0, until: 10, scale: 1.6, source: 'test' }];
    const lost = Object.assign(() => at, { max: () => 0 });
    expect(scaledCurve(at, steps)(10)).toBeCloseTo(3400000, -3);
    // 只剩第 10–12 秒的三次。
    expect(scaledCurve(at, steps, lost)(12)).toBeCloseTo(600000, -3);
  });

  it('卡西米尔竞技旗放大后达到限伤的命中整次作废', () => {
    const input: CalcInput = { charId: 'char_4116_blkkgt', tier: 'b', skillId: 'skchr_blkkgt_1', equips: ['chess_item_4_04_e_b'], bossId: TEST_DUMMY_ID,
      modeId: 'mode_single_10', durationSec: 15, bonds: [{ bondId: 'kazimierzShip', stacks: 999, activeChars: 6 },
        { bondId: 'kjeragShip', stacks: 300, activeChars: 6 }, { bondId: 'lethaniaShip', stacks: 999, activeChars: 6 }] };
    const plain = calculate({ ...input, equips: [] });
    // 不带旗时最高单次约 21.5 万，不触发限伤。
    expect(plain.assumptions?.some(a => a.startsWith('【限伤】'))).toBe(false);
    const flag = calculate(input);
    const free = calculate({ ...input, scenario: { hitLimit: false } });
    expect(free.totalDamage.value / plain.totalDamage.value).toBeCloseTo(1.6, 3);
    expect(flag.totalDamage.value / plain.totalDamage.value).toBeLessThan(1.59);
    expect(flag.assumptions?.some(a => a.startsWith('【限伤】'))).toBe(true);
  });

  it('两面竞技旗按合计倍率判定限伤', () => {
    const input: CalcInput = { charId: 'char_4116_blkkgt', tier: 'b', skillId: 'skchr_blkkgt_1', equips: ['chess_item_4_04_e_b', 'chess_item_4_04_e_b'],
      bossId: TEST_DUMMY_ID, modeId: 'mode_single_10', durationSec: 15, bonds: [{ bondId: 'kazimierzShip', stacks: 999, activeChars: 6 },
        { bondId: 'kjeragShip', stacks: 300, activeChars: 6 }, { bondId: 'lethaniaShip', stacks: 200, activeChars: 6 }] };
    const plain = calculate({ ...input, equips: [] }).totalDamage.value;
    // 一面旗 ×1.6 不触发限伤，两面叠乘 ×2.56 才触发。
    expect(calculate({ ...input, equips: ['chess_item_4_04_e_b'] }).totalDamage.value / plain).toBeCloseTo(1.6, 3);
    const two = calculate(input);
    expect(two.totalDamage.value / plain).toBeLessThan(2.55);
    expect(two.assumptions?.some(a => a.startsWith('【限伤】'))).toBe(true);
    expect(two.notes.some(n => n.includes('竞技旗放大后达到限伤'))).toBe(true);
  });

  it('灼燃锁条减抗放大后可能达到限伤时，结果说明锁条期间未判限伤', () => {
    // 法抗 50 的 Boss，锁条期间 -20 法抗：约 23 万的单段法伤放大后可能超过限伤。
    const input: CalcInput = { charId: 'char_180_amgoat', skillId: 'skchr_amgoat_3', tier: 'b', equips: ['chess_item_4_05_e_b'],
      bossId: 'boss_3', modeId: 'mode_single_10', durationSec: 60, flatAtk: 380000, bonds: [] };
    expect(calculate(input).notes.some(n => n.includes('放大后的单段伤害未判限伤'))).toBe(true);
    expect(calculate({ ...input, flatAtk: 0 }).notes.some(n => n.includes('放大后的单段伤害未判限伤'))).toBe(false);
    expect(calculate({ ...input, scenario: { hitLimit: false } }).notes.some(n => n.includes('放大后的单段伤害未判限伤'))).toBe(false);
  });

  it('竞技旗与灼燃减抗叠乘后可能达到限伤时，同样给出说明', () => {
    // 单段约 16 万：单乘锁条减抗约 22.5 万、单乘竞技旗约 25.7 万都不到限伤，两者叠乘约 36 万。
    const input: CalcInput = { charId: 'char_180_amgoat', skillId: 'skchr_amgoat_3', tier: 'b', equips: ['chess_item_4_05_e_b'],
      bossId: 'boss_3', modeId: 'mode_single_10', durationSec: 60, flatAtk: 320000, bonds: [] };
    const noted = (r: ReturnType<typeof calculate>) => r.notes.some(n => n.includes('放大后的单段伤害未判限伤'));
    expect(noted(calculate(input))).toBe(false);
    expect(noted(calculate({ ...input, equips: ['chess_item_4_05_e_b', 'chess_item_4_04_e_b'] }))).toBe(true);
  });

  it('灼燃锁条期间累计伤害不会随时间倒退', () => {
    // 斥罪 S2 每跳约 25 万，锁条减抗后超过限伤。
    const input: CalcInput = { charId: 'char_4065_judge', skillId: 'skchr_judge_2', tier: 'b', equips: ['chess_item_4_05_e_b'],
      bossId: 'boss_6', modeId: 'mode_single_10', durationSec: 22, flatAtk: 285000, bonds: [], scenario: { bossAttackTarget: 'other' } };
    let last = 0;
    for (let t = 16; t <= 40; t++) {
      const total = calculate({ ...input, durationSec: t }).totalDamage.value;
      expect(total).toBeGreaterThanOrEqual(last - 1e-6);
      last = total;
    }
  });

  it('妮芙的击杀模拟在叠层后命中全部作废时会结束', () => {
    // 首秒普攻略低于限伤，队友凋亡触发「窥心钥」叠层后全部命中达到限伤。
    const result = calculate({ charId: 'char_4146_nymph', skillId: 'skchr_nymph_3', tier: 'b', equips: [], bonds: [], bossId: 'boss_2',
      modeId: 'mode_multi_abyss', durationSec: 60, flatAtk: 749220, cultivation: 2060, potential: 0, uniEquipId: 'uniequip_002_nymph',
      operatorOptions: { 'nymph.externalNecrosis': 2000 } });
    expect(result.killTimeSec).toBe(Infinity);
  });

  it('烛煌普攻全部作废、火圈仍有伤害时，击杀用时与显示窗口无关', () => {
    const input: CalcInput = { charId: 'char_1040_blaze2', skillId: 'skchr_blaze2_1', tier: 'a', equips: [], bonds: [], bossId: TEST_DUMMY_ID,
      modeId: 'mode_multi_abyss', durationSec: 60, flatAtk: 320000, cultivation: 2060, potential: 0 };
    const short = calculate(input).killTimeSec;
    expect(Number.isFinite(short)).toBe(true);
    expect(calculate({ ...input, durationSec: 120 }).killTimeSec).toBeCloseTo(short, 6);
  });

  it('逻各斯 S2 爬升段在单段伤害越过限伤之前照常计伤', () => {
    // 19 秒开技，20 秒窗口内只爬升 1 秒，单段远低于限伤；满层约 30.7 万会作废，但不应影响爬升初段。
    const input: CalcInput = { charId: 'char_4133_logos', skillId: 'skchr_logos_2', tier: 'a', equips: [], bonds: [], bossId: TEST_DUMMY_ID,
      modeId: 'mode_single_10', durationSec: 20, flatAtk: 292000, cultivation: 2060, potential: 0 };
    expect(calculate(input).totalDamage.value).toBeCloseTo(calculate({ ...input, scenario: { hitLimit: false } }).totalDamage.value, 6);
    // 满层之后确实作废：长窗口下限伤更低。
    expect(calculate({ ...input, durationSec: 40 }).totalDamage.value)
      .toBeLessThan(calculate({ ...input, durationSec: 40, scenario: { hitLimit: false } }).totalDamage.value);
  });

  it('直接伤害全部作废时，叠加的裁度真伤把血量压到处决线下仍按处决击杀', () => {
    const input: CalcInput = { charId: 'char_4133_logos', skillId: 'skchr_logos_1', tier: 'a', equips: ['chess_item_6_03_e_a', 'chess_item_3_01_e_a'],
      bonds: [{ bondId: 'siracusaShip', stacks: 999, activeChars: 6, bandId: 'band_siracusa' }], bossId: TEST_DUMMY_ID, modeId: 'mode_single_10',
      durationSec: 120, flatAtk: 1200000, cultivation: 2060, potential: 0 };
    // 74 秒开技时剩余血量已低于处决线。
    expect(calculate(input).killTimeSec).toBeCloseTo(74, 3);
  });

  describe('精锐逻各斯 CCR-Y 带进阶竞技旗', () => {
    const base: CalcInput = { charId: 'char_4133_logos', skillId: 'skchr_logos_2', tier: 'b', equips: ['chess_item_4_04_e_b'], bonds: [],
      bossId: TEST_DUMMY_ID, modeId: 'mode_multi_abyss', durationSec: 12, flatAtk: 170000, cultivation: 2060, potential: 0, uniEquipId: 'uniequip_003_logos' };
    it('S2 爬升段按竞技旗放大后的单段伤害判限伤', () => {
      // 约 10.5 秒起旗内主伤害放大后达到限伤，12 秒时约少 100 万。
      const input: CalcInput = { ...base, operatorOptions: { 'logos.lockContinuity': 5 } };
      const limited = calculate(input).totalDamage.value, free = calculate({ ...input, scenario: { hitLimit: false } }).totalDamage.value;
      expect(free - limited).toBeGreaterThan(900000);
    });
    it('竞技旗作废前期命中、推迟击杀后，S1 处决仍生效', () => {
      // 原轴约 23 秒靠普攻击杀；旗期命中全部作废后，32 秒开技、约 39.17 秒剩余血量降到处决线下。
      expect(calculate({ ...base, skillId: 'skchr_logos_1', durationSec: 60, flatAtk: 294000 }).killTimeSec).toBeCloseTo(39.17, 1);
    });
  });

  it('所有命中都作废时，塔露拉的击杀模拟会结束并判定无法击杀', () => {
    const result = calculate({ charId: 'char_4247_oxi', skillId: 'skchr_oxi_2', tier: 'b', equips: [], bonds: [], bossId: TEST_DUMMY_ID,
      modeId: 'mode_single_10', durationSec: 60, flatAtk: 400000, scenario: { bossAttackTarget: 'self' } });
    expect(result.totalDamage.value).toBe(0);
    expect(result.killTimeSec).toBe(Infinity);
  });

  it('计算结果默认按限伤，并在假设中说明；情景选项可关闭', () => {
    const input: CalcInput = { charId: 'char_4116_blkkgt', tier: 'b', skillId: 'skchr_blkkgt_3', equips: [], bossId: TEST_DUMMY_ID,
      modeId: 'mode_single_10', durationSec: 120,
      bonds: ['kazimierzShip', 'kjeragShip', 'lethaniaShip'].map(bondId => ({ bondId, stacks: 999, activeChars: 6 })) };
    const limited = calculate(input);
    const free = calculate({ ...input, scenario: { hitLimit: false } });
    expect(limited.assumptions?.some(a => a.startsWith('【限伤】'))).toBe(true);
    expect(free.assumptions?.some(a => a.startsWith('【限伤】'))).toBe(false);
    expect(limited.totalDamage.value).toBeLessThan(free.totalDamage.value);
    const parts = (r: typeof limited) => [r.normal, r.skill].flatMap(p => p?.components ?? []);
    expect(parts(limited).every(c => Math.ceil(c.perHit) < BOSS_HIT_LIMIT)).toBe(true);
    expect(parts(free).some(c => Math.ceil(c.perHit) >= BOSS_HIT_LIMIT)).toBe(true);
  });

  it('伤害停止增长时击杀判定为无法击杀，而不是模拟到极远处', () => {
    let calls = 0;
    const flat = (t: number) => { calls++; return Math.min(t, 100) * 10; };
    expect(firstCrossing(flat, 1e9, 50)).toBe(Infinity);
    expect(calls).toBeLessThan(20);
    // 持续增长的曲线不受影响。
    expect(firstCrossing(t => t * 10, 1e6, 1)).toBeCloseTo(1e5, 6);
  });
});
