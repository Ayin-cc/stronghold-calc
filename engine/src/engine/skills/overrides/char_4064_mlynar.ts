import { swiftRenewal } from '../../swift.ts';
import type { SkillOverride } from './index.ts';
import { arcaneOnly, overrideBase, phase } from './shared.ts';
import { ShredClock } from '../../effects/shred-clock.ts';
import { battleEffects } from '../../effects/common.ts';
import { integrate, integrateWithCasts, type Segment } from '../../timeline.ts';
import { bossAttackInterval } from '../../effects/boss-attack.ts';

// https://prts.wiki/w/玛恩纳：游侠只放大攻击倍率，S3预计算真伤不受益；特性倍增的是加算攻击。
export const mlynarOverride: SkillOverride = (context, generic) => {
  const { tier, level, skill } = context;
  const external = generic.battle ?? battleEffects();
  const model = overrideBase(generic);
  const stackedEffects = external.bondStacks && context.effectsAt;
  const stackEventCap = stackedEffects && external.bondStacks ? Math.ceil(external.bondStacks.max / external.bondStacks.perDamage) : 0;
  if (stackedEffects) {
    model.notes = model.notes.filter(note => !note.includes('临时盟约层数尚未逐事件重建'));
    if (external.stacks.length) model.notes.push('近似：装备属性叠层尚未逐事件重建');
  }
  const bb = level.blackboard.nums;
  const trait = tier.trait!.blackboard.nums;
  const initial = tier.talents.find(t => 'init_atk' in t.blackboard.nums)?.blackboard.nums.init_atk ?? 0;
  const talentScale = tier.talents.find(t => 'atk_scale_base' in t.blackboard.nums)!.blackboard.nums.atk_scale_base;
  const second = skill.skillId.endsWith('_2');
  const third = skill.skillId.endsWith('_3');
  const cost = Math.max(external.spCostMin, level.spCost * external.spCostScale);
  const rate = Math.max(0, level.increment + external.spRecovery);
  const wait = (sp: number) => sp <= 0 ? 0 : rate > 0 ? sp / rate : Infinity;
  const firstWait = wait(Math.max(0, cost - level.initSp - external.initSp));
  const recovery = wait(cost);
  const bonus = (idle: number, start: number) => Math.min(trait.atk, start + trait.atk * idle / trait.max_stack_cnt);
  const reflection = context.bossAttackTarget === 'self' ? tier.talents.find(t => 'taunt_level' in t.blackboard.nums) : undefined;
  const reflectInterval = reflection ? bossAttackInterval(context.boss).interval : Infinity;
  const reflect = (effects: typeof external, value: number, elapsed: number, active: boolean) => {
    const result = phase(context, { ...effects, extraHits: [], splash: undefined, atkProc: undefined, weakness: undefined, attackScale: 1 }, {
      type: 'true', active, elapsed, scale: reflection!.blackboard.nums.atk_scale!, fixedInterval: reflectInterval,
      modifiers: [{ stat: 'atk', bucket: 'pct', value, source: 'trait:char_4064_mlynar' }],
    });
    result.components[0]!.label = '无动于衷·反伤';
    result.components[0]!.source = 'talent:mlynar:2';
    return result;
  };
  const idle = (seconds: number, start: number, startingBonus: number): Segment[] => {
    if (!reflection) return [{ duration: seconds, dps: 0 }];
    const capAt = trait.max_stack_cnt * (1 - startingBonus / trait.atk);
    const cuts = [...new Set([0, seconds, capAt, ...external.timedStats.map(s => s.until - start)])]
      .filter(t => t >= 0 && t <= seconds).sort((a, b) => a - b);
    return cuts.slice(1).map((to, i) => {
      const from = cuts[i]!, duration = to - from;
      const dps = reflect(external, bonus(from, startingBonus), start + from, false).dps;
      const endDps = reflect(external, bonus(to, startingBonus), start + from, false).dps;
      return { duration, dps, slope: (endDps - dps) / duration };
    });
  };
  const active = (traitBonus: number, elapsed: number, damageEvents = 0) => {
    // 补剂在一击的全部伤害结算后叠层；部署时的卫戍特质由 effectsAt 保留原快照。
    const effects = damageEvents > 0 ? stackedEffects?.(damageEvents) ?? external : external;
    const modifiers = [{ stat: 'atk' as const, bucket: 'pct' as const, value: traitBonus * (bb.trait_up ?? 1), source: 'trait:char_4064_mlynar' }];
    const options = { active: true, elapsed, damageEvents, modifiers, interval: tier.attributes.baseAttackTime + (bb.base_attack_time ?? 0) };
    // 三个技能均在开技刷新的30秒内结束。仅本体攻敌动作触发盟约，S2双击及S3附伤不另触发。
    const result = phase(context, effects, { ...options, ownerActions: 1, kazimierzActive: true, type: 'physical', scale: bb['attack@atk_scale'] * talentScale, hits: second ? 2 : 1 });
    if (third) {
      // 自身属于卡西米尔；单Boss只触发自身攻击对应的一次附加真伤，不计其他干员输出。
      const extra = phase(context, { ...arcaneOnly(effects), attackScale: 1 }, { ...options, type: 'true', scale: bb.atk_scale });
      const component = extra.components[0];
      component.label = '卡西米尔攻击附加真实伤害';
      component.source = `skill:${skill.skillId}:atk_scale`;
      result.components.push(...extra.components);
      result.dps += extra.dps;
    }
    if (reflection) {
      const extra = reflect(effects, modifiers[0]!.value, elapsed, true);
      result.components.push(...extra.components);
      result.dps += extra.dps;
    }
    return result;
  };
  // 突袭成员首轮休整中途再部署，开技时特性从模组初始值重新爬升。
  const firstRaid = external.raidRedeploy ? Math.min(external.raidRedeploy.idle, firstWait) : 0;
  const firstBonus = bonus(firstWait - firstRaid, initial);
  model.normal = reflection ? reflect(external, firstBonus, firstWait, false) : phase(context, external, { type: 'none' });
  model.skill = active(firstBonus, firstWait);
  model.lifecycle = 'timed'; model.duration = level.duration; model.passive = false; model.burst = false;
  model.caveats.push(reflection ? '玛恩纳按 Boss 基础普攻间隔连续折算真伤反弹；非技能期随特性成长，技能期取锁定面板。'
    : '玛恩纳非技能期不攻击；特性仅在休整时增长，开启技能时锁定，结束后清零；单Boss击杀前无击倒衰减或S2保留，不受击故无反伤。');
  if (reflection) model.notes.push('近似：无动于衷按基础受击频率连续积分，未计反伤触发的外部逐击效果。');
  /**
   * 事件时间轴：队友倒地回技（三人不屈等，技能期间跳过）与突袭再部署。
   * 特性“技能未开启时攻击力逐渐提升，技能结束时重置”；模组“部署后获得 +100%”。
   * 突袭成员休整 raid.idle 秒（或技能先就绪）时保留技力再部署，特性从模组初始值重新爬升（用户确认的实战口径）。
   * 事件之后进入稳定循环：休整 cost/回复速度 秒、技能 duration 秒。
   */
  const eventTimeline = (duration: number, hp: number,
    appendActive: (start: number, traitBonus: number, parts: Segment[]) => void, expiry: number) => {
    const raid = external.raidRedeploy;
    const events = [...(external.allyDefeats?.times ?? [])].filter(t => t >= 0).sort((a, b) => a - b);
    const gain = external.allyDefeats?.sp ?? 0;
    const capacity = cost * Math.max(1, level.maxChargeTime);
    const horizon = Math.max(expiry, events.at(-1) ?? 0);
    const parts: Segment[] = [];
    // 一段休整：从 start 起到开技，返回开技时的特性加攻。
    const rest = (start: number, until: number, startingBonus: number, target: Segment[]) => {
      if (!raid) { target.push(...idle(until - start, start, startingBonus)); return bonus(until - start, startingBonus); }
      const redeploy = Math.min(start + raid.idle, until);
      target.push(...idle(redeploy - start, start, startingBonus), ...idle(until - redeploy, redeploy, initial).filter(x => x.duration > 0));
      return bonus(until - redeploy, initial);
    };
    const cast = (start: number, traitBonus: number, target: Segment[]) => {
      const from = target.length;
      appendActive(start, traitBonus, target);
      if (target[from]) target[from] = { ...target[from], cast: true };
    };
    let time = 0, sp = Math.min(capacity, level.initSp + external.initSp), next = 0, startingBonus = initial;
    let ended = false;
    for (let guard = 0; guard < 10000; guard++) {
      const restStart = time;
      // 回到 cost，期间的倒地事件各加 gain 技力。
      for (;;) {
        const ready = sp >= cost ? time : rate > 0 ? time + (cost - sp) / rate : Infinity;
        const event = events[next] ?? Infinity;
        if (ready <= event) { sp = Math.max(sp, cost); time = ready; break; }
        sp = Math.min(capacity, sp + rate * (event - time) + gain);
        time = event; next++;
      }
      if (!Number.isFinite(time)) { parts.push(...idle(Infinity, restStart, startingBonus)); ended = true; break; }
      const traitBonus = rest(restStart, time, startingBonus, parts);
      sp -= cost;
      cast(time, traitBonus, parts);
      time += level.duration;
      // 技能期间锁技，倒地回技跳过。
      while (next < events.length && events[next]! < time) next++;
      startingBonus = 0;
      if (time >= horizon && next >= events.length && sp <= 1e-9) break;
    }
    const cycle = rate > 0 ? cost / rate : Infinity;
    const repeat: Segment[] = [];
    if (!ended && Number.isFinite(cycle)) {
      const traitBonus = rest(time, time + cycle, 0, repeat);
      cast(time + cycle, traitBonus, repeat);
    }
    const steadyBonus = raid ? bonus(cycle - Math.min(raid.idle, cycle), initial) : bonus(cycle, 0);
    const steady = active(steadyBonus, Math.max(time, expiry)).dps;
    const notes = [
      ...(events.length ? [`队友倒地 ${events.length} 次，每次非技能期回复 ${gain} 技力（技能期间跳过），休整缩短后特性加攻按实际休整时长计算。`] : []),
      ...(raid ? [`突袭再部署：休整 ${raid.idle} 秒（或技能先就绪）时保留技力再部署，特性从模组初始 +${Math.round(initial * 100)}% 重新爬升。`] : []),
    ];
    return { ...integrateWithCasts(parts, repeat, duration, hp),
      cycle: { spRecoverSec: cycle, skillDurationSec: level.duration, avgDps: Number.isFinite(cycle) ? steady * level.duration / (cycle + level.duration) : 0 },
      notes, caveats: ['时间过程按技力足够立即开启、阶段连续DPS积分；非技能期特性爬升不造成伤害。'] };
  };
  if (external.allyDefeats) model.ownsAllyDefeats = true;
  if (external.raidRedeploy) model.notes.push(`近似：突袭再部署按休整 ${external.raidRedeploy.idle} 秒或技能就绪时触发计算，再部署后特性从模组初始值重新爬升。`);
  model.customTimeline = (duration, hp) => {
    const prefix: Segment[] = [];
    const clock = new ShredClock(external, stackEventCap);
    const expiry = Math.max(0, ...external.timedStats.map(t => t.until));
    // 开技分段标记 cast，供时间过程（及装备叠层分段拼接）取开技时刻。
    const appendActive = (start: number, traitBonus: number, parts = prefix) => {
      const from = parts.length;
      appendActiveRaw(start, traitBonus, parts);
      if (parts[from] && Number.isFinite(start)) parts[from] = { ...parts[from], cast: true };
    };
    const appendActiveRaw = (start: number, traitBonus: number, parts: Segment[]) => {
      if (start === Infinity) { clock.append(parts, level.duration, count => active(traitBonus, start, count)); return; }
      const boundaries = [start, ...external.timedStats.map(t => t.until).filter(t => t > start && t < start + level.duration), start + level.duration].sort((a, b) => a - b);
      for (let i = 1; i < boundaries.length; i++) clock.append(parts, boundaries[i] - boundaries[i - 1], count => active(traitBonus, boundaries[i - 1], count));
    };
    const raid = external.raidRedeploy;
    const defeats = external.allyDefeats;
    const swiftBranch = !!(external.skillEndSp && external.skillEndProbability) || clock.cap > 0;
    if ((raid || defeats) && !swiftBranch) return eventTimeline(duration, hp, appendActive, expiry);
    prefix.push(...idle(firstWait, 0, initial));
    if (Number.isFinite(firstWait)) appendActive(firstWait, bonus(firstWait, initial));
    if (external.skillEndSp && external.skillEndProbability || clock.cap > 0 && Number.isFinite(firstWait)) {
      const stages = (seconds: number, elapsed: number) => {
        const parts = idle(seconds, elapsed, 0);
        if (Number.isFinite(seconds)) appendActive(elapsed + seconds, bonus(seconds,0), parts);
        return parts;
      };
      return swiftRenewal({prefix,stock:Math.max(0,level.initSp+external.initSp-cost),cost,maxCharges:level.maxChargeTime,
        reward:external.skillEndSp, probability:external.skillEndProbability, wait, stableAfter:expiry, skillDuration:level.duration,
        segments: stages, counter: clock.cap ? { initial:clock.count, afterCharge:(count, seconds, stock, elapsed) => {
          clock.reset(count);
          const parts = stages(seconds, elapsed);
          return [{ count:clock.count, stock, parts, weight:1 }];
        } } : undefined},duration,hp);
    }
    let elapsed = firstWait + level.duration;
    while (elapsed < expiry && Number.isFinite(recovery)) {
      prefix.push(...idle(recovery, elapsed, 0));
      appendActive(elapsed + recovery, bonus(recovery, 0));
      elapsed += recovery + level.duration;
    }
    const steady = active(bonus(recovery, 0), Math.max(elapsed, expiry)).dps;
    const repeat = Number.isFinite(recovery) ? [...idle(recovery, Math.max(elapsed, expiry), 0), { duration: level.duration, dps: steady, cast: true }] : [];
    return { ...integrateWithCasts(prefix, repeat, duration, hp), cycle: { spRecoverSec: recovery, skillDurationSec: level.duration, avgDps: Number.isFinite(recovery) ? steady * level.duration / (recovery + level.duration) : 0 }, notes: [], caveats: ['时间过程按技力足够立即开启、阶段连续DPS积分；非技能期特性爬升不造成伤害。'] };
  };
  return model;
};
mlynarOverride.handlesAllyDefeats = true;
