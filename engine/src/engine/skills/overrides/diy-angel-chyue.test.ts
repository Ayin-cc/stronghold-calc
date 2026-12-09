import { describe, expect, it } from 'vitest';
import { calculate } from '../../calc.ts';
import { operatorOptionsSchema } from './index.ts';
import type { CalcInput } from '../../types.ts';

const run = (charId: string, skillId: string, extra: Partial<CalcInput> = {}) => calculate({
  charId, skillId, tier: 'b', bossId: 'dummy_zero', modeId: 'mode_single_10', equips: [], bonds: [], durationSec: 180, ...extra,
});
const part = (phase: { components: { label: string; perHit: number; hitsPerAttack: number }[] } | null, label: string) =>
  phase!.components.find(c => c.label === label)!;

describe('重岳', () => {
  it('我无攻击回复：万象为宾每次开技回复1点；第五次开启后普攻二连击、每次多回复1点技力', () => {
    const r = run('char_2024_chyue', 'skchr_chyue_3');
    const interval = 1 / r.normal.components[0]!.hitsPerSec;
    const casts = r.timeline!.casts;
    expect(casts[0]).toBeCloseTo(10 * interval, 6);
    // 消耗10点、回复1点后还需9次攻击。
    for (let i = 1; i < 5; i++) expect(casts[i]! - casts[i - 1]!).toBeCloseTo(9 * interval, 6);
    // 变身后每次攻击回复2点：需 ceil(9 / 2) = 5 次攻击。
    expect(casts[5]! - casts[4]!).toBeCloseTo(5 * interval, 6);
    expect(r.notes.some(n => n.includes('变身'))).toBe(true);
  });
  it('拂尘对浮空免疫的 Boss 只结算第一段', () => {
    const r = run('char_2024_chyue', 'skchr_chyue_2', { bossId: 'boss_1' });
    expect(r.notes.some(n => n.includes('免疫浮空'))).toBe(true);
  });
  it('止戈只提高伤害：同一窗口总伤高于不含增伤的逐击下限', () => {
    const r = run('char_2024_chyue', 'skchr_chyue_1');
    const normal = part(r.normal, '普攻').perHit, cast = part(r.skill, '技能攻击').perHit;
    const attacks = Math.floor(180 * r.normal.components[0]!.hitsPerSec + 1e-9);
    const casts = r.timeline!.casts.filter(t => t <= 180).length;
    expect(r.totalDamage.value).toBeGreaterThan(attacks * normal + casts * cast);
    expect(r.totalDamage.value).toBeLessThan(1.65 * (attacks * normal + casts * cast));
  });
});

describe('新约能天使', () => {
  it('使命必达：每次攻击5连击、消耗5发，50发打10次；火力电台按每发弹药期望计入', () => {
    const r = run('char_1041_angel2', 'skchr_angel2_3');
    expect(part(r.skill, '技能攻击').hitsPerAttack).toBe(5);
    expect(part(r.skill, '火力电台轰炸（期望）').hitsPerAttack).toBeCloseTo(5 * 0.35, 9);
    expect(r.notes.some(n => n.includes('弹药 50 发') && n.includes('共 10 次攻击'))).toBe(true);
    const off = run('char_1041_angel2', 'skchr_angel2_3', { operatorOptions: { 'angel2.selfRadio': false, 'angel2.cannon': false } });
    expect(off.skill!.components.some(c => c.label.startsWith('火力电台'))).toBe(false);
    expect(off.totalDamage.value).toBeLessThan(r.totalDamage.value);
  });
  it('开火成瘾症偷取成功时额外装填5发并获得攻速', () => {
    const on = run('char_1041_angel2', 'skchr_angel2_2');
    const off = run('char_1041_angel2', 'skchr_angel2_2', { operatorOptions: { 'angel2.steal': false } });
    expect(on.notes.some(n => n.includes('弹药 40 发'))).toBe(true);
    expect(off.notes.some(n => n.includes('弹药 35 发'))).toBe(true);
    expect(on.skill!.components[0]!.hitsPerSec).toBeGreaterThan(off.skill!.components[0]!.hitsPerSec);
    expect(operatorOptionsSchema('char_1041_angel2', 'skchr_angel2_2').map(o => o.id)).toEqual(['angel2.selfRadio', 'angel2.steal']);
  });
});

describe('能天使', () => {
  it.each([['skchr_angel_1', 3, 1.21], ['skchr_angel_2', 4, 1.1], ['skchr_angel_3', 5, 1]] as const)('%s 连射段数与倍率', (skillId, hits, scale) => {
    const r = run('char_103_angel', skillId);
    const skill = part(r.skill, '技能攻击');
    expect(skill.hitsPerAttack).toBe(hits);
    expect(skill.perHit / part(r.normal, '普攻').perHit).toBeCloseTo(scale, 2);
  });
  it('过载模式缩短攻击间隔', () => {
    const r = run('char_103_angel', 'skchr_angel_3');
    expect(1 / r.skill!.components[0]!.hitsPerSec * 5).toBeLessThan(1 / r.normal.components[0]!.hitsPerSec);
  });
});
