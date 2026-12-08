import { describe, expect, it } from 'vitest';
import { calculate } from '../../calc.ts';
import { expandAllyDefeats, scenarioOptionsSchema } from '../../scenario.ts';

const base = { charId: 'char_4064_mlynar', tier: 'b' as const, skillId: 'skchr_mlynar_3', bossId: 'dummy_zero', modeId: 'mode_multi_abyss', equips: [] as string[], durationSec: 360 };
const kaz = { bondId: 'kazimierzShip', stacks: 0, activeChars: 3 };
const indom = { bondId: 'indomShip', stacks: 0, activeChars: 3 };
// 异构装备赋予突袭身份（成员身份来自所带装备的 giveBondId）。
const raidEquips = ['chess_item_6_03_e_a', 'chess_item_3_10_e_a'];
const raid = { bondId: 'raidShip', stacks: 0, activeChars: 2 };

describe('玛恩纳：队友倒地回技与突袭再部署', () => {
  it('三人不屈时情景里提供“其他地面干员被击倒的时刻”', () => {
    expect(scenarioOptionsSchema({ ...base, bonds: [kaz, indom] }).map(o => o.id)).toContain('allyDefeats');
  });

  it('非技能期每次倒地 +5 技力，技能期间跳过；休整变短后特性叠不满，总伤下降', () => {
    const plain = calculate({ ...base, bonds: [kaz, indom] })!;
    const events = calculate({ ...base, bonds: [kaz, indom], scenario: { allyDefeats: [30, 70, 75, 80, 85, 150, 155, 160, 165] } })!;
    // S3 精锐：初始 20 技力、消耗 45、每秒 1、持续 26 秒。首次 25 秒开技（30 秒倒地在技能期间，跳过）。
    // 51 秒结束后：70→24、75→34、80→44，再 1 秒于 81 秒开技；107 秒结束，150 秒时 43+5≥45 立即开技。
    expect(plain.timeline!.casts).toEqual([25, 96, 167, 238, 309]);
    expect(events.timeline!.casts).toEqual([25, 81, 150, 221, 292]);
    expect(events.totalDamage.value).toBeLessThan(plain.totalDamage.value);
    expect(events.notes.some(n => n.includes('忽略了队友倒地回技'))).toBe(false);
  });

  it('按间隔被击倒：展开为 every、2×every… 并与手填时刻合并，结果与等价的手填时刻一致', () => {
    expect(expandAllyDefeats({ allyDefeatEverySec: 30, allyDefeats: [5] }, 100)).toEqual({ allyDefeats: [5, 30, 60, 90] });
    expect(expandAllyDefeats({ allyDefeatEverySec: 0, allyDefeats: [5] }, 100)).toEqual({ allyDefeats: [5] });
    expect(scenarioOptionsSchema({ ...base, bonds: [kaz, indom] }).map(o => o.id)).toContain('allyDefeatEverySec');
    const every = calculate({ ...base, bonds: [kaz, indom], scenario: { allyDefeatEverySec: 7 } })!;
    const times = Array.from({ length: Math.floor(1800 / 7) }, (_, k) => (k + 1) * 7);
    const listed = calculate({ ...base, bonds: [kaz, indom], scenario: { allyDefeats: times } })!;
    expect(every.totalDamage.value).toBeCloseTo(listed.totalDamage.value);
    expect(every.timeline!.casts).toEqual(listed.timeline!.casts);
    // 频繁倒地时回技快、开技次数多（每次特性叠得少）。
    expect(every.timeline!.casts.length).toBeGreaterThan(calculate({ ...base, bonds: [kaz, indom] })!.timeline!.casts.length);
  });

  it('装备每秒叠层（灵巧涡轮手套）分段拼接后仍给出开技时刻', () => {
    const r = calculate({ ...base, equips: ['chess_item_6_03_e_a', 'chess_item_2_10_e_b'],
      bonds: [kaz, { bondId: 'skillfulShip', stacks: 0, activeChars: 2 }] })!;
    expect(r.timeline!.casts.length).toBeGreaterThan(2);
    expect(r.timeline!.firstCast).toBeCloseTo(25);
  });

  it('突袭再部署后特性从模组初始 +100% 重新爬升：短休整技能循环更强', () => {
    // S1 精锐：消耗 30。不再部署时每轮休整 30 秒，特性 +150%；10 秒再部署后 1+2×20/40 = +200%。
    const s1 = { ...base, skillId: 'skchr_mlynar_1', equips: raidEquips, bonds: [kaz, raid] };
    const on = calculate(s1)!;
    const off = calculate({ ...s1, scenario: { raidBuffQualified: false } })!;
    expect(on.notes.some(n => n.includes('突袭再部署'))).toBe(true);
    // 关掉时同时去掉突袭 +25% 攻击：百分比区约 (1+0.5+0.25+2)/(1+0.5+1.5)=1.25，固定攻击部分稀释后约 1.19；
    // 若不计再部署（只加 25% 攻击）约为 3.25/3≈1.08。
    expect(on.cycle!.avgDps / off.cycle!.avgDps).toBeGreaterThan(1.15);
    expect(on.timeline!.casts).toEqual(off.timeline!.casts);
  });
});
