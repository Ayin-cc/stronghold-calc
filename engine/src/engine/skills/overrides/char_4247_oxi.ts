import { swiftLockNote, swiftNote } from '../../swift.ts';
import { artsFraction, unlimited, withHitScale } from '../../damage.ts';
import { swiftRecovery } from './swift.ts';
import { isDotSource } from '../../effects/skill-bonds.ts';
import type { DamageComponent, PhaseResult } from '../../types.ts';
import { battleEffects } from '../../effects/common.ts';
import { advanceBurning, artsContribution, burningProfile } from '../../effects/elemental.ts';
import { arcaneOnly, overrideBase, phase } from './shared.ts';
import { ShredClock } from '../../effects/shred-clock.ts';
import type { SkillOverride } from './index.ts';
import { bossAttackInterval } from '../../effects/boss-attack.ts';
import { optionValue } from './options.ts';

const sameWave = { id: 'oxi.sameWaveHits', kind: 'int', default: 1, min: 0, max: 3, label: '每波命中 Boss 的簇火数',
  desc: '相邻行爆点也覆盖 Boss 时，第二束起按技能黑板的同波折减倍率。' } as const;
const retaliation = { id: 'oxi.retaliationIncoming', kind: 'toggle', default: false, label: 'Boss 普攻触发反击',
  desc: '按 Boss 基础普攻周期触发 S2，逐次消费充能及刷新攻防层。' } as const;

// https://prts.wiki/w/塔露拉：非技能普攻才衰减怒火；簇火固定80/60帧，过载占后半段。
export const oxiOverride: SkillOverride = (context, generic) => {
  const { tier, level, skill, boss } = context;
  const base = overrideBase(generic);
  const external = generic.battle ?? battleEffects();
  const bb = level.blackboard.nums;
  const talent = tier.talents[0]!.blackboard.nums;
  const profile = burningProfile(boss, external);
  const buildupRatio = talent.ep_damage_ratio! + (external.burning?.ratio ?? 0);
  const s3 = skill.skillId === 'skchr_oxi_3';
  const s2 = skill.skillId === 'skchr_oxi_2';
  const waveHits = s3 ? optionValue(context.operatorOptions, sameWave) : 1;
  const receiving = s2 && (context.bossAttackTarget === 'self' || context.bossAttackTarget === undefined && optionValue(context.operatorOptions, retaliation));
  const cost = Math.max(external.spCostMin, level.spCost * external.spCostScale);
  const rate = Math.max(0, level.increment + external.spRecovery);
  const refund = external.skillEndProbability===1 && !s2 ? external.skillEndSp : 0;
  const needAfter = Math.max(0,cost-refund);
  const zeroLoop = refund>0 && needAfter===0 && !s3;
  // 回技足以立即续开零时长技能时，两次施放至少间隔一个攻击间隔（模型假设）。
  const lock = generic.normal.stats.attackInterval;
  const recovery = zeroLoop ? lock : needAfter<=0 ? 0 : rate>0 ? needAfter/rate : Infinity;
  // 迅捷：每次技能真实结束（S1 瞬发、S3 持续结束）按固定判定序列判定一次回技。
  const swift = !s2 && external.skillEndSp > 0 && external.skillEndProbability > 0;
  const afterEnd = swiftRecovery(external, cost, rate, lock, !s3);
  const firstWait = Math.max(0, cost - level.initSp - external.initSp) === 0 ? 0
    : rate > 0 ? Math.max(0, cost - level.initSp - external.initSp) / rate : Infinity;
  const notes = [...base.notes,
    '近似：未确认静止Boss脚下足迹的生成/刷新，未计第二天赋足迹伤害；来源：https://prts.wiki/w/塔露拉',
    '近似：按连续伤害率积累灼燃，忽略逐帧攻击与弹道延迟；爆条在达到阈值时结算。',
  ];
  if (!boss.levelType) notes.push('近似：Boss身份缺失，灼燃阈值暂按领袖2000。');
  if (s3) notes.push(waveHits === 1 ? '近似：单Boss每波只计直接碰撞的一束簇火；缺少地图位置，未计其他行溅射。停止普攻后3秒开始每0.5秒叠怒火，忽略末次普攻相位。'
    : '近似：同波命中簇火合并结算；停止普攻后3秒开始每0.5秒叠怒火，忽略末次普攻相位。');
  if (s3 && (external.extraHits.some(hit => hit.source !== 'bond:arcaneShip') || external.attackScale !== 1)) notes.push('近似：簇火采用缓存攻击力，不触发普攻装备；奥术按独立本体伤害触发。');
  const caveats = [...base.caveats, receiving
    ? 'S2 按 Boss 基础普攻到达时刻触发，攻击叠层作用于后续伤害；庇护与治疗不推算生存。'
    : '塔露拉S2要求受击才触发：满血不受击场景下不触发反击、治疗、庇护或攻防叠层。'];

  const rawPhase = (active: boolean, rage: number, burning: boolean, overload: boolean, elapsed: number, damageEvents = 0, stacks = 0) => {
    const e = active && (s3 || s2) ? { ...arcaneOnly(external), attackScale: 1 } : external;
    const source = `skill:${skill.skillId}`;
    const p = phase(context, e, { ownerActions: active && (s3 || s2) ? 0 : 1, active, elapsed, damageEvents,
      modifiers: active && s3 || s2 && stacks ? [{ stat: 'atk', bucket: 'pct', value: s3 ? bb.atk! : stacks * bb.atk!, source }] : [],
      type: active && s3 && burning ? 'elemental' : 'arts',
      scale: active ? s3 ? bb.heatwave_atk_scale! : s2 ? bb.retaliate_atk_scale! : bb.atk_scale! : 1,
      fixedInterval: active && s3 ? overload ? bb.overload_interval! : 80 / 30 : undefined,
      resReductionFixed: burning ? profile.resistanceReduction : 0,
    });
    if (s3 && active && waveHits !== 1) {
      if (!waveHits) p.components = [];
      else {
        const extra = phase(context, e, { active, elapsed, damageEvents, type: burning ? 'elemental' : 'arts',
          modifiers: [{ stat: 'atk', bucket: 'pct', value: bb.atk!, source }],
          scale: bb.heatwave_atk_scale! * bb.same_wave_repeat_damage_scale!, hits: waveHits - 1,
          fixedInterval: p.stats.attackInterval, resReductionFixed: burning ? profile.resistanceReduction : 0 });
        p.components.push(...extra.components.map(c => ({ ...c, label: '同波后续簇火', source: c.source + ':repeat' })));
      }
    }
    // 簇火是场地固定频率，攻速和攻击间隔修正均不改变生成频率。
    const rageScale = 1 + rage * talent.arcane_step!;
    p.components = p.components.map(c => {
      // 概率分支类型不同时（如普通分支法术、触发分支物理），只放大其中的法术部分。
      const share = artsFraction(c);
      const factor = c.damageType === 'elemental' ? rageScale : 1 + (rageScale - 1) * share;
      // 法伤占比随之更新，灼燃积累按放大后的法伤计。
      const derivation = share > 0 && share < 1 && factor !== 1 ? c.derivation.map(step => step.source === 'formula:artsFraction'
        ? { ...step, value: share * rageScale / factor } : step) : c.derivation;
      return { ...c, perHit: c.perHit * factor, dps: c.dps * factor, derivation };
    });
    p.dps = p.components.reduce((n, c) => n + (c.countsTowardDps ? c.dps : 0), 0);
    return p;
  };
  // 怒火倍率乘在结算后的单次伤害上：限伤按乘完后的单次伤害判定，概率分支各自判定。
  const makePhase: typeof rawPhase = (...args) => {
    const rageScale = 1 + args[1] * talent.arcane_step!;
    return withHitScale(type => type === 'arts' || type === 'elemental' ? rageScale : 1, () => rawPhase(...args));
  };
  const maxStacks = Math.round(talent.arcane_max! / talent.arcane_step!);
  // 只用来判断后续是否还会造成伤害：按未作废的伤害判断，避免满怒火试算整段作废而提前结束模拟。
  const steadyDamage = unlimited(() => makePhase(false, maxStacks, false, false, Infinity).dps + (s2 ? 0
    : makePhase(true, maxStacks, false, true, Infinity).dps + makePhase(true, maxStacks, true, true, Infinity).dps));
  const STALL_SEC = 1800;
  type Stage = { duration: number; active: boolean; rage: number; overload?: boolean; burst?: boolean; stacks?: number };
  const incoming = receiving ? bossAttackInterval(boss).interval : Infinity;
  const firstRetaliation = Number.isFinite(incoming) ? Math.max(incoming, Math.ceil(firstWait / incoming - 1e-9) * incoming) : Infinity;
  function* stages(now: () => number): Generator<Stage> {
    if (s2) {
      if (!Number.isFinite(firstRetaliation)) { yield { duration: Infinity, active: false, rage: 0 }; return; }
      const capacity = cost * bb.max_stack_cnt!;
      let sp = Math.min(capacity, level.initSp + external.initSp);
      let time = 0, hit = 1, stacks = 0, expiry = Infinity, lockUntil = 0;
      while (true) {
        const attackAt = hit * incoming;
        const next = Math.min(attackAt, expiry);
        yield { duration: next - time, active: false, rage: 0, stacks };
        sp = Math.min(capacity, sp + Math.max(0, next - Math.max(time, lockUntil)) * rate);
        time = next;
        if (expiry <= time) { stacks--; expiry = stacks ? time + bb.stack_duration! : Infinity; }
        if (attackAt > time) continue;
        hit++;
        if (sp < cost - 1e-9 || time < lockUntil - 1e-9) continue;
        yield { duration: 0, active: true, burst: true, rage: 0, stacks };
        sp -= cost;
        lockUntil = time + bb.skill_duration!;
        stacks = Math.min(bb.max_stack_cnt!, stacks + 1);
        expiry = time + bb.stack_duration!;
      }
    }
    yield { duration: firstWait, active: false, rage: 0 };
    let ends = 0;
    while (true) {
      if (s3) {
        yield { duration: talent.arcane_idle_delay!, active: true, rage: 0 };
        for (let rage = 0; rage < maxStacks; rage++) yield { duration: talent.arcane_step_interval!, active: true, rage };
        yield { duration: level.duration / 2 - talent.arcane_idle_delay! - maxStacks * talent.arcane_step_interval!, active: true, rage: maxStacks };
        yield { duration: level.duration / 2, active: true, rage: maxStacks, overload: true };
        let left = afterEnd(ends++, now());
        for (let rage = maxStacks; rage > 0 && left > 0; rage--) {
          const duration = Math.min(left, makePhase(false, rage, false, false, 0).stats.attackInterval);
          yield { duration, active: false, rage };
          left -= duration;
        }
        yield { duration: left, active: false, rage: 0 };
      } else {
        yield { duration: 0, active: true, rage: 0, burst: true };
        yield { duration: afterEnd(ends++, now()), active: false, rage: 0 };
      }
    }
  }
  const run = (duration: number, hp: number, collect = false) => {
    const state = { buildup: 0, remaining: 0 };
    let time = 0, total = 0, dealt = 0, kill = hp <= 0 ? 0 : Infinity, lastHit = 0;
    const clock = new ShredClock(external);
    let skillDamage = 0, cycleDamage = 0;
    const parts = new Map<string, DamageComponent>();
    const firstEnd = firstWait + (s3 ? level.duration : 0);
    const cycleEnd = firstEnd + recovery + (s3 ? level.duration : 0);
    const add = (amount: number, seconds: number, components: DamageComponent[], active: boolean) => {
      if (time <= duration) total += amount * (seconds > 0 ? Math.min(seconds, duration - time) / seconds : 1);
      if (kill === Infinity && amount > 0 && dealt + amount >= hp) kill = time + seconds * (hp - dealt) / amount;
      dealt += amount;
      if (amount > 0) lastHit = time;
      if (collect && active && time < firstEnd) {
        skillDamage += amount;
        for (const c of components) {
          const key = `${c.source}:${c.damageType}`;
          const old = parts.get(key);
          parts.set(key, { ...c, dps: (old?.dps ?? 0) + c.dps * seconds });
        }
      }
      if (collect && time >= firstEnd && time < cycleEnd) cycleDamage += amount;
    };
    const casts: number[] = [];
    let wasActive = false;
    for (const stage of stages(() => time)) {
      // 由非技能阶段进入技能阶段即一次开技（S1 每次瞬发各算一次）。
      if (stage.active && (!wasActive || stage.burst) && time <= duration) casts.push(time);
      wasActive = stage.active;
      if (time >= duration && steadyDamage === 0 && !external.timedStats.some(x => x.until > time)) break;
      // 限伤可能让所有命中都作废：窗口之后连续 1800 秒没有伤害即停止，按无法击杀处理。
      if (time >= duration && time - lastHit > STALL_SEC) break;
      if (time >= duration && (kill !== Infinity || !Number.isFinite(hp)) && stage.duration > 0) break;
      let left = stage.duration;
      if (stage.burst) {
        const p = makePhase(true, stage.rage, state.remaining > 0, false, time, clock.count, stage.stacks);
        // 持续伤害按独立的每秒时钟由普攻阶段连续计入，瞬发只结算本次动作。
        p.components = p.components.filter(c => !isDotSource(c.source));
        clock.burst(p.components);
        const amount = p.components.reduce((n, c) => n + c.perHit * c.hitsPerAttack, 0);
        add(amount, 0, [], true);
        if (state.remaining === 0) state.buildup += artsContribution(p.components, true) * buildupRatio * profile.buildupMultiplier;
        const instant = advanceBurning(state, profile, 0, 0);
        if (instant.burst) { add(instant.burst, 0, [], true); clock.count++; }
      }
      do {
        if (time >= duration && (kill !== Infinity || !Number.isFinite(hp))) break;
        const p = makePhase(stage.active && !stage.burst, stage.rage, state.remaining > 0, stage.overload ?? false, time, clock.count, stage.stacks);
        const buildup = artsContribution(p.components) * buildupRatio;
        const expiry = Math.min(...external.timedStats.filter(x => x.until > time).map(x => x.until - time));
        const tick = clock.step(p.components);
        const stop = Math.min(left, expiry, tick.seconds, time < duration ? duration - time : Infinity,
          collect && time < firstEnd ? firstEnd - time : Infinity, collect && time < cycleEnd ? cycleEnd - time : Infinity);
        if (stop === Infinity && p.dps === 0 && buildup === 0) return { total, kill, skillDamage, cycleDamage, parts, casts };
        const step = advanceBurning(state, profile, buildup, stop);
        const seconds = step.seconds;
        tick.advance(seconds);
        if (!Number.isFinite(seconds)) {
          add(p.dps * Math.max(duration - time, hp / Math.max(p.dps, 1)), Math.max(duration - time, hp / Math.max(p.dps, 1)), p.components, stage.active);
          return { total, kill, skillDamage, cycleDamage, parts, casts };
        }
        add(p.dps * seconds, seconds, p.components, stage.active);
        time += seconds;
        left -= seconds;
        if (step.burst) {
          clock.count++;
          const c: DamageComponent = { label: '灼燃爆发', source: 'elemental:burning', damageType: 'elemental', perHit: step.burst, hitsPerAttack: 1, hitsPerSec: 0, dps: 0, countsTowardDps: true, derivation: profile.derivation };
          add(step.burst, 0, [], stage.active);
          if (collect && stage.active && time <= firstEnd) parts.set(c.source, { ...c, dps: (parts.get(c.source)?.dps ?? 0) + step.burst });
        }
        if (seconds === 0 && !step.burst) break;
      } while (left > 1e-9);
      // 窗口在本阶段中途结束：后续阶段（含下一次瞬发）尚未发生。
      if (left > 1e-9 && time >= duration && (kill !== Infinity || !Number.isFinite(hp))) break;
    }
    return { total, kill, skillDamage, cycleDamage, parts, casts };
  };
  const normal = makePhase(false, 0, false, false, 0);
  const accumulation = artsContribution(normal.components) * buildupRatio * profile.buildupMultiplier;
  const normalCycle = accumulation > 0 ? profile.threshold / accumulation + profile.duration : Infinity;
  const burningNormal = makePhase(false, 0, true, false, 0);
  const burnShare = profile.duration / normalCycle;
  normal.components = normal.components.map((c, i) => ({ ...c,
    perHit: c.perHit * (1 - burnShare) + burningNormal.components[i]!.perHit * burnShare,
    dps: c.dps * (1 - burnShare) + burningNormal.components[i]!.dps * burnShare,
  }));
  normal.components.push({ label: '灼燃爆发周期平均', source: 'elemental:burning', damageType: 'elemental', perHit: profile.burstDamage, hitsPerAttack: 1, hitsPerSec: 1 / normalCycle, dps: profile.burstDamage / normalCycle, countsTowardDps: true, derivation: profile.derivation });
  normal.dps = normal.components.reduce((n, c) => n + (c.countsTowardDps ? c.dps : 0), 0);
  let active: PhaseResult | null = s2 && !receiving ? null : makePhase(true, 0, false, false, s2 ? firstRetaliation : firstWait);
  const previewEnd = firstWait + (s3 ? level.duration * 2 : 0) + recovery;
  const preview = Number.isFinite(previewEnd) ? run(previewEnd, Infinity, true) : null;
  if (s3 && active && preview) {
    active = { ...active, dps: preview.skillDamage / level.duration,
      components: [...preview.parts.values()].map(c => ({ ...c, perHit: c.dps / level.duration, hitsPerSec: 1, dps: c.dps / level.duration })) };
  }
  return { ...base, normal, skill: active, lifecycle: s2 && !receiving ? 'permanent' : s3 ? 'timed' : 'instant',
    duration: s3 ? level.duration : receiving ? bb.skill_duration! : 0,
    burst: !s3 && (!s2 || receiving), passive: s2 && !receiving, notes, caveats,
    elemental: { perSec: accumulation, note: '非技能期、未爆发时的灼燃积累速率；爆发冷却期间不积累。' },
    customTimeline: (duration, hp) => {
      const swiftNotes:string[]=[];
      if (swift) swiftNotes.push(swiftNote);
      if (swift && !s3) swiftNotes.push(swiftLockNote);
      const result = run(duration, hp);
      return { totalDamage: result.total, killTimeSec: result.kill,
        firstSkill: receiving ? { start: firstRetaliation, end: firstRetaliation + bb.skill_duration! } : undefined,
        castsUntil: s2 && !receiving ? undefined : (t: number) => run(t, Infinity).casts,
        cycle: s2 || !preview ? null : { spRecoverSec: recovery, skillDurationSec: s3 ? level.duration : 0, avgDps: preview.cycleDamage / (recovery + (s3 ? level.duration : 0)) },
        notes: [...swiftNotes,'近似：技能期DPS为首轮技能平均；循环DPS为首轮技能结束后的一个完整循环，灼燃相位可令后续循环不同。'], caveats: [] };
    },
  };
};
oxiOverride.options = skillId => skillId === 'skchr_oxi_2' ? [retaliation] : skillId === 'skchr_oxi_3' ? [sameWave] : [];
