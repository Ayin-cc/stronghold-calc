import { actionModel, duelAttack } from './duel-attack.ts';
import { duelClock } from './duel-clock.ts';
import { extra } from './single-boss.ts';
import { actionDamage } from './shared.ts';
import { optionValue } from './options.ts';
import type { OptionDef } from '../../types.ts';

const selfRadio = { id: 'angel2.selfRadio', kind: 'toggle', default: true, label: '自身弹药触发火力电台',
  desc: '每消耗 1 发自身弹药按概率召唤一次轰炸（按期望计入）。关闭时只计技能攻击本身。' } as const satisfies OptionDef;
const steal = { id: 'angel2.steal', kind: 'toggle', default: true, label: '开火成瘾症偷取成功',
  desc: '攻击范围内有友方干员：自身获得偷取的攻击速度并额外装填 5 发弹药。' } as const satisfies OptionDef;
const cannon = { id: 'angel2.cannon', kind: 'toggle', default: true, label: '投递坐标位于 Boss 处',
  desc: '每次部署的首次“使命必达！”对投递坐标炮击一次，按命中 Boss 计入。' } as const satisfies OptionDef;

// https://prts.wiki/w/新约能天使 ：弹药技能每次攻击消耗弹药（S3 每次 5 发），火力电台按消耗的弹药数逐发判定。
// 自身生命流失、屏障与生命值高于 80% 时的技力回复不改变对单 Boss 的伤害模型，按未触发处理。
export const angel2Override = Object.assign(actionModel(['Boss 为地面单位；生命流失由火力电台与外部治疗抵消，不撤退；模组的高血量技力回复按未触发计。'], (ctx, model) => {
  const b = ctx.level.blackboard.nums, e = model.battle!;
  const s = ctx.operator.skillIds.indexOf(ctx.skill.skillId) + 1;
  const radio = ctx.tier.talents.find(t => t.blackboard.nums.aoe_atk_scale !== undefined)?.blackboard.nums ?? {};
  const pact = ctx.tier.talents.find(t => t.blackboard.nums.mult !== undefined)?.blackboard.nums ?? {};
  // 铳弹协约：自身携带弹药类技能，享受攻击力加成；本体并非【拉特兰】干员，不翻倍。
  const atk = pact.atk ?? 0;
  const useRadio = optionValue(ctx.operatorOptions, selfRadio);
  const stolen = s === 2 && optionValue(ctx.operatorOptions, steal);
  const normal = duelAttack(ctx, e, false, 'physical', atk);
  const ammoPerAttack = s === 3 ? 5 : 1;
  const ammo = (b['attack@trigger_time'] ?? 0) + (stolen ? b.addtional_ammo_each ?? 5 : 0);
  const attacks = Math.ceil(ammo / ammoPerAttack);
  const base = ctx.tier.attributes.baseAttackTime;
  let skill = s === 1 ? duelAttack(ctx, e, true, 'physical', atk, 0, { scale: b['attack@atk_scale'] })
    : s === 2 ? duelAttack(ctx, e, true, 'physical', atk, stolen ? b.steal ?? 0 : 0, { scale: b['attack@atk_scale'], interval: base + (b.base_attack_time ?? 0) })
    : duelAttack(ctx, e, true, 'physical', atk + (b.atk ?? 0), 0, { scale: b['attack@atk_scale'], hits: 5 });
  if (useRadio && radio.prob) {
    // 期望：每次攻击 ammoPerAttack 发 × 概率 × 轰炸伤害。
    const bomb = extra(ctx, e, skill, { label: '火力电台轰炸（期望）', type: 'physical', scale: radio.aoe_atk_scale, hits: ammoPerAttack * radio.prob, independent: true });
    skill = bomb;
  }
  const cannonHit = s === 3 && optionValue(ctx.operatorOptions, cannon)
    ? extra(ctx, e, skill, { label: '投递坐标炮击', type: 'physical', scale: b['attack@cannon_atk_scale'], independent: true }).components.at(-1)!.perHit : 0;
  model.lifecycle = 'ammo';
  let shots = 0;
  const interval = skill.stats.attackInterval;
  const result = duelClock(ctx, model, { normal, skill, length: () => (attacks + 1) * interval,
    panel: state => state.active ? skill : normal,
    shot: (state, p) => actionDamage(p),
    endAfterShot: () => ++shots >= attacks,
    onCast: state => { shots = 0; return state.cast === 1 ? cannonHit : 0; } });
  result.notes.push(`近似：弹药 ${ammo} 发、每次攻击消耗 ${ammoPerAttack} 发，共 ${attacks} 次攻击后结束；火力电台轰炸${useRadio ? '按概率期望并入每次攻击' : '未计入'}。`);
  if (s === 3) result.notes.push('近似：投递坐标每次部署一个，' + (cannonHit ? '首次开技时炮击 Boss 一次；' : '不计炮击；') + '被投递干员的部署与技力不计入本干员伤害。');
  return result;
}), { options: (skillId: string): OptionDef[] => skillId === 'skchr_angel2_2' ? [selfRadio, steal]
  : skillId === 'skchr_angel2_3' ? [selfRadio, cannon] : skillId === 'skchr_angel2_1' ? [selfRadio] : [] });
