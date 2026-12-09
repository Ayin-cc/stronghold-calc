import { actionModel, duelAttack } from './duel-attack.ts';
import { duelClock } from './duel-clock.ts';
import { actionDamage } from './shared.ts';
import { swiftSucceeds } from '../../swift.ts';
import type { BattleEffects } from '../../effects/common.ts';

// https://prts.wiki/w/重岳 ：
// - 止戈于普通攻击每次造成伤害时独立判定，重复施加只刷新持续时间；期间重岳对该目标的一切伤害提升。
// - 拂尘第二段仅对处于浮空状态的敌人生效；浮空免疫的 Boss 只受第一段。
// - 我无第五次开启时变身：普攻变为二连击，每次普攻额外回复 1 点技力，此后每次技能多造成一次伤害。
// - 万象为宾：未击倒敌人时回复 1 点技力（仅精锐阶有该条）。
export const chyueOverride = actionModel(['止戈按固定序列逐段判定，判定成功的那一段之后才享受增伤。'], (ctx, model) => {
  const b = ctx.level.blackboard.nums, e = model.battle!;
  const s = ctx.operator.skillIds.indexOf(ctx.skill.skillId) + 1;
  const zhige = ctx.tier.talents.find(t => t.blackboard.nums.up_duration !== undefined)?.blackboard.nums ?? {};
  const refund = ctx.tier.talents.filter(t => t.blackboard.nums.sp !== undefined).at(-1)?.blackboard.nums.sp ?? 0;
  // 只有未击倒分支（第二条 sp）适用于 Boss；普通阶只有击倒回技，不回复。
  const missSp = ctx.tier.talents.filter(t => t.blackboard.nums.sp !== undefined).length > 1 ? refund : 0;
  const boosted: BattleEffects = { ...e, modifiers: [...e.modifiers, { group: 'chyue-zhige', kind: 'increase', value: (zhige.damage_scale ?? 1) - 1,
    source: 'talent:char_2024_chyue:止戈' }] };
  const panel = (effects: BattleEffects, active: boolean, scale?: number) => duelAttack(ctx, effects, active, 'physical', 0, 0, { scale });
  const hit = [panel(e, false), panel(boosted, false)].map(actionDamage);
  const normal = panel(e, false);
  const twin = duelAttack(ctx, e, false, 'physical', 0, 0, { hits: 2 });
  const skillScale = b.atk_scale ?? 1;
  const skillHit = [panel(e, true, skillScale), panel(boosted, true, skillScale)].map(actionDamage);
  const floats = !ctx.boss.attributes?.immunities?.levitateImmune;
  const downHit = s === 2 && floats ? actionDamage(panel(boosted, true, b.atk_scale_down)) : 0;
  const skill = panel(e, true, skillScale);
  const transformAt = s === 3 ? b.cast_cnt ?? 5 : Infinity;
  const cost = Math.max(e.spCostMin, ctx.level.spCost * e.spCostScale);
  const capacity = cost * Math.max(1, ctx.level.maxChargeTime);
  let until = -Infinity, hits = 0, casts = 0;
  const transformed = () => casts >= transformAt;
  model.lifecycle = 'instant';
  const result = duelClock(ctx, model, { normal, skill, length: () => 0,
    panel: () => transformed() ? twin : normal,
    shot: state => {
      let dealt = 0;
      for (let n = transformed() ? 2 : 1; n > 0; n--) {
        dealt += hit[Number(state.time < until - 1e-9)]!;
        if (swiftSucceeds(hits++, zhige.prob ?? 0, 3)) until = state.time + (zhige.up_duration ?? 0);
      }
      if (transformed()) state.sp = Math.min(capacity, state.sp + 1);
      return dealt;
    },
    onCast: state => {
      casts++;
      const up = Number(state.time < until - 1e-9);
      const times = casts > transformAt ? 2 : 1;
      state.sp = Math.min(capacity, state.sp + missSp);
      if (s === 2 && floats) until = state.time + (zhige.up_duration ?? 0);
      return times * skillHit[up]! + downHit;
    } });
  if (s === 1) result.notes.push('近似：冲盈有一层充能即释放，每次消耗一层、造成一次伤害；与攒满三层一次打出的总伤相同。');
  if (s === 2 && !floats) result.notes.push('近似：Boss 免疫浮空，拂尘只造成第一段伤害，不触发落地段与必定止戈。');
  if (s === 3) result.notes.push(`近似：第 ${transformAt} 次开启后变身，普攻按两段同刻结算；第 ${transformAt + 1} 次起每次技能造成两次伤害。未计入技能打断二连击第二段。`);
  if (missSp) result.notes.push(`近似：万象为宾按未击倒敌人，每次开技回复 ${missSp} 点技力。`);
  return result;
});
