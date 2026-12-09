import { actionModel, duelAttack } from './duel-attack.ts';
import { duelClock } from './duel-clock.ts';

// https://prts.wiki/w/能天使 ：连射每发独立结算；过载模式的攻击间隔为直接加算（秒）。
// 模组特性“攻击空中单位时攻击力提升”在地面 Boss 上不生效；天使的祝福赋予友方的部分不计入本体。
export const angelOverride = actionModel(['Boss 为地面单位，模组对空增伤不生效；天使的祝福只计本体攻击力。'], (ctx, model) => {
  const b = ctx.level.blackboard.nums, e = model.battle!;
  const s = ctx.operator.skillIds.indexOf(ctx.skill.skillId) + 1;
  const talent = (key: string) => ctx.tier.talents.find(t => t.blackboard.nums[key] !== undefined)?.blackboard.nums[key] ?? 0;
  const speed = talent('attack_speed'), atk = talent('atk');
  const normal = duelAttack(ctx, e, false, 'physical', atk, speed);
  const skill = s === 1
    ? duelAttack(ctx, e, true, 'physical', atk, speed, { hits: b.times, scale: b.atk_scale })
    : duelAttack(ctx, e, true, 'physical', atk, speed, { hits: b['attack@times'], scale: b['attack@atk_scale'] ?? 1,
      interval: ctx.tier.attributes.baseAttackTime + (s === 3 ? b.base_attack_time ?? 0 : 0) });
  model.lifecycle = s === 1 ? 'instant' : 'timed';
  return duelClock(ctx, model, { normal, skill, length: () => Math.max(0, ctx.level.duration), nextAttack: s === 1,
    panel: state => state.active ? skill : normal });
});
