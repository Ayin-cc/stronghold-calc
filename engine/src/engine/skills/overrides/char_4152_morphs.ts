import tokensJson from '../../../data/generated/tokens.json' with { type: 'json' };
import { damage } from '../../damage.ts';
import { battleEffects } from '../../effects/common.ts';
import { resolveTokenTier } from '../../operator-state.ts';
import { renewalCurve, stockAfterCast, swiftNote } from '../../swift.ts';
import { endMark, firstSkillAt, phaseSegment, type Segment } from '../../timeline.ts';
import type { DamageComponent, OptionDef, PhaseResult, TokenData } from '../../types.ts';
import type { StatModifier } from '../../stats.ts';
import type { SkillOverride } from './index.ts';
import { overrideBase, phase } from './shared.ts';

const blockedOption = { id: 'morphs.blocked', label: 'Boss 被卡尔顿阻挡', kind: 'toggle', default: true,
  desc: '阻挡时计入卡尔顿普攻，并在装备模组时启用莫菲丝的阻挡攻击倍率。' } as const;
const penOption = { id: 'morphs.penMode', label: '圆舞曲层数', kind: 'select', default: 'ramp',
  choices: [{ value: 'ramp', label: '逐层叠加' }, { value: 'full', label: '始终满层' }, { value: 'none', label: '不叠层' }],
  desc: '逐层叠加时，阻挡 Boss 的卡尔顿每秒贡献一层，每次撞击额外贡献一层。' } satisfies OptionDef;
const killsOption = { id: 'morphs.s1Kills', label: 'S1 每次击倒卡尔顿数', kind: 'int', default: 2, min: 0, max: 4,
  desc: '击倒任意数量会触发一次撞击，并给下一次 S1 留下等量星星。' } as const;
const s3KillsOption = { id: 'morphs.s3Kills', label: 'S3 每次攻击击倒卡尔顿数', kind: 'int', default: 1, min: 0, max: 4,
  desc: '每次攻击的溅射击倒 Boss 附近这么多只卡尔顿，每只都撞向 Boss；0 为不撞击。' } as const;
// PRTS 莫菲丝「碰碰撞圆舞曲」：撞击效果“持续0.5秒，不可叠加”，单 Boss 时同时撞击只刷新一次，默认不叠加。
const stackOption = { id: 'morphs.crashStack', label: '多只撞击叠加计算', kind: 'toggle', default: false,
  desc: '默认按天赋“不可叠加”：同时击倒多只只结算一次撞击。打开后每只各结算一次（上限估算）。' } as const;

export const morphsOverride: SkillOverride = (context, generic) => {
  const { operator, tier, skill, level, boss, operatorOptions } = context;
  const e = generic.battle ?? battleEffects();
  const model = overrideBase(generic);
  const s1 = skill.skillId === 'skchr_morphs_1';
  const s2 = skill.skillId === 'skchr_morphs_2';
  const s3 = skill.skillId === 'skchr_morphs_3';
  const bb = level.blackboard.nums;
  const blocked = typeof operatorOptions?.[blockedOption.id] === 'boolean' ? operatorOptions[blockedOption.id] : blockedOption.default;
  const penMode = operatorOptions?.[penOption.id] ?? penOption.default;
  const kills = operatorOptions?.[killsOption.id];
  const stars = s1 ? Math.min(bb.max_stack_cnt!, typeof kills === 'number' && Number.isInteger(kills)
    ? Math.max(killsOption.min, Math.min(killsOption.max, kills)) : killsOption.default) : 0;
  const s3Kills = !s3 ? 0 : (() => { const v = operatorOptions?.[s3KillsOption.id];
    return typeof v === 'number' && Number.isInteger(v) ? Math.max(s3KillsOption.min, Math.min(s3KillsOption.max, v)) : s3KillsOption.default; })();
  const stack = typeof operatorOptions?.[stackOption.id] === 'boolean' ? operatorOptions[stackOption.id] : stackOption.default;
  const knocked = s1 ? stars : s3Kills;
  // 每次技能攻击结算的撞击次数（叠加时每只一次，否则至多一次）。
  const crashEvents = knocked > 0 ? stack ? knocked : 1 : 0;
  const s3Crash = s3 && crashEvents > 0;
  const crashes = crashEvents > 0;
  const talent = tier.talents.find(t => t.index === 1)!.blackboard.nums;
  const maxStacks = penMode === 'none' ? 0 : talent['morphs_t_2[penetrate].max_stack_cnt']!;
  const initialStacks = penMode === 'full' ? maxStacks : 0;
  const traitScale = blocked ? tier.trait?.blackboard.nums.atk_scale ?? 1 : 1;
  const crashTicks = Math.round(talent.damage_duration! / talent.interval!);
  const skillSource = 'skill:' + skill.skillId;
  const modifiers: StatModifier[] = s1 ? [] : [{ stat: 'atk', bucket: 'pct', value: bb.atk!, source: skillSource }];
  if (s2) modifiers.push({ stat: 'attackSpeed', bucket: 'direct', value: bb.attack_speed!, source: skillSource });

  // PRTS 莫菲丝「特性」「技能」：SOC-X 只放大阻挡目标上的本体攻击。S1 星星乘技能倍率，
  // S2/S3 的多目标和 S3 对其他目标的溅射在单 Boss 口径下都不增加本体伤害。https://prts.wiki/w/莫菲丝
  const baseAttack = phase(context, e).stats.atk;
  const token = (tokensJson as unknown as Record<string, TokenData>)[tier.talents[0]!.tokenKey!]!;
  const tokenTier = resolveTokenTier(token, operator, tier)!;
  const tokenInterval = tokenTier.attributes.baseAttackTime;
  // PRTS 卡尔顿的满级面板取 150 攻击、1 秒间隔（规格的统一场景）。
  // 锁定的 character_table 对卡尔顿注明普攻为法伤。圆舞曲的穿透只给莫菲丝。https://prts.wiki/w/卡尔顿
  const tokenHit = damage({ attack: 150, type: 'arts', target: boss, reductionFixed: e.resReductionFixed,
    modifiers: e.modifiers.filter(m => m.kind === 'fragile' || m.source === 'bond:emptyShip') });
  const tokenComponent: DamageComponent = { label: '卡尔顿', source: 'token:' + token.tokenId, damageType: 'arts',
    perHit: tokenHit.perHit, hitsPerAttack: 1, hitsPerSec: 1 / tokenInterval, dps: tokenHit.perHit / tokenInterval,
    countsTowardDps: true, derivation: tokenHit.derivation };
  const cache = new Map<string, PhaseResult>();
  const panel = (active: boolean, stacks: number, carriedStars = 0): PhaseResult => {
    const key = `${active}/${stacks}/${carriedStars}`;
    const cached = cache.get(key);
    if (cached) return cached;
    const penetration = stacks * talent.pen_per_stack!;
    const scale = !active ? 1 : s1 ? bb.base_atk_scale! * (1 + bb.extra_atk_scale! * carriedStars) : s3 ? bb['attack@atk_scale']! : 1;
    const output = phase(context, e, { active, type: 'arts', ownerActions: 1, scale: traitScale * scale,
      modifiers: active ? modifiers : [], resPenetrationFixed: penetration });
    if (blocked && !(active && s1)) output.components.push(tokenComponent);
    if (active && crashes) {
      // PRTS 莫菲丝「碰碰撞圆舞曲」：卡尔顿被击倒后撞击，不叠加。伤害为“莫菲丝攻击力”的比例，
      // 取撞击发生时的面板（技能期含技能加攻）；一次五跳合并显示，吃莫菲丝的穿透和目标伤判，
      // 独立于 SOC-X 的攻击倍率（特性只放大本体攻击）。https://prts.wiki/w/莫菲丝#天赋
      const hit = damage({ attack: active ? output.stats.atk : baseAttack, type: 'arts', scale: talent.damage_scale!, hits: crashTicks,
        target: boss, reductionFixed: e.resReductionFixed, penetrationFixed: e.resPenetrationFixed + penetration,
        penetrationPct: e.resPenetrationPct, modifiers: e.modifiers });
      const hitsPerSec = crashTicks * crashEvents / output.stats.attackInterval;
      output.components.push({ label: crashEvents > 1 ? `碰碰撞圆舞曲·撞击 ×${crashEvents}` : '碰碰撞圆舞曲·撞击',
        source: 'talent:morphs:2', damageType: 'arts', perHit: hit.perHit,
        hitsPerAttack: crashTicks * crashEvents, hitsPerSec, dps: hit.perHit * hitsPerSec, countsTowardDps: true, derivation: hit.derivation });
      // PRTS 莫菲丝天赋备注：撞击“来源于莫菲丝”的法术普通伤害，因此每跳各触发一次奥术附加法伤，
      // 按撞击时莫菲丝的攻击力计算，同吃圆舞曲穿透；卡尔顿自身的攻击来源是召唤物，不触发。
      for (const extra of e.extraHits.filter(x => x.source === 'bond:arcaneShip')) {
        const arcane = damage({ attack: output.stats.atk, type: extra.type, scale: extra.scale, target: boss,
          reductionFixed: e.resReductionFixed, penetrationFixed: e.resPenetrationFixed + penetration,
          penetrationPct: e.resPenetrationPct, modifiers: e.modifiers });
        const rate = crashTicks * crashEvents * extra.hits / output.stats.attackInterval;
        output.components.push({ label: '撞击·奥术附加', source: extra.source, damageType: arcane.type, perHit: arcane.perHit,
          hitsPerAttack: crashTicks * crashEvents * extra.hits, hitsPerSec: rate, dps: arcane.perHit * rate, countsTowardDps: true,
          derivation: arcane.derivation });
      }
    }
    output.dps = output.components.reduce((sum, component) => sum + component.dps, 0);
    cache.set(key, output);
    return output;
  };

  model.normal = panel(false, initialStacks);
  model.skill = panel(true, initialStacks);
  model.lifecycle = s1 ? 'instant' : 'timed';
  model.duration = s1 ? 0 : level.duration;
  model.passive = false;
  model.burst = s1;
  model.caveats = [...e.caveats, '精建场景：单 Boss 静止于范围内，普攻与持续技能按攻击频率积分。'];
  model.assumptions = [
    blocked ? '【莫菲丝】Boss 由一只卡尔顿阻挡，模组特性按当前模组数据计算。' : '【莫菲丝】Boss 未被卡尔顿阻挡。',
    stack ? '【莫菲丝】撞击按每次 5 跳计算，同时击倒的每只卡尔顿各结算一次（叠加上限估算，天赋原文为不可叠加）。'
      : '【莫菲丝】撞击按每次 5 跳计算，多只卡尔顿同时撞同一 Boss 只计 1 次（天赋：不可叠加）。',
  ];
  if (s3Crash) model.assumptions.push(`【莫菲丝】S3 每次攻击的溅射击倒 Boss 附近 ${s3Kills} 只卡尔顿。`);
  model.notes.push('近似：按阻挡选项取一只卡尔顿的固定输出，未模拟卡尔顿重生位置与 Boss 移动。');
  // PRTS 莫菲丝「闹钟静悄悄」「美梦无尽时」：S2 的噩梦伤害取决于敌人能否沉睡及何时惊醒；
  // S3 的伤害转移与额外召唤影响生存和站位。https://prts.wiki/w/莫菲丝#技能
  if (s2 && !boss.attributes?.immunities.sleepImmune && !boss.attributes?.immunities.sleep) {
    model.notes.push('近似：未计入噩梦惊醒伤害。');
  }
  if (s3) model.assumptions.push('【莫菲丝】S3 的伤害转移只影响生存，DPS 按固定站位计算。');
  if (e.resShred) model.notes.push('近似：圆舞曲穿透逐层结算，外部逐击减抗的联动未纳入此时间轴。');

  const cost = Math.max(e.spCostMin, level.spCost * e.spCostScale);
  const rate = Math.max(0, level.increment + e.spRecovery);
  const wait = (need: number) => need <= 0 ? 0 : rate > 0 ? need / rate : Infinity;
  const stock = Math.min(cost * level.maxChargeTime, Math.max(0, level.initSp + e.initSp));
  const first = wait(cost - stock);
  const sourcePhase = (active: boolean, stacks: number, carriedStars: number) =>
    active ? { ...model, skill: panel(true, stacks, carriedStars) } : { ...model, normal: panel(false, stacks) };
  const round = (recovery: number, start: number, initial: number, carriedStars: number) => {
    const parts: Segment[] = [];
    let count = initial;
    const append = (active: boolean, time: number, length: number) => {
      // PRTS「碰碰撞圆舞曲」：卡尔顿伤害叠永久穿透。规格将一次撞击合并为一层，
      // 把阻挡普攻放在全局每个整秒、S3 撞击放在技能攻击间隔末；同一事件使用叠层前的伤害。
      const step = active && s3Crash ? panel(true, count).stats.attackInterval : Infinity;
      let tokenAt = blocked ? (Math.floor(time / tokenInterval + 1e-9) + 1) * tokenInterval - time : Infinity;
      let crashAt = step;
      let age = 0;
      while (count < maxStacks && Math.min(tokenAt, crashAt) <= length + 1e-9 && Number.isFinite(Math.min(tokenAt, crashAt))) {
        const next = Math.min(tokenAt, crashAt);
        parts.push(phaseSegment(sourcePhase(active, count, carriedStars), active, Math.min(length, next) - age, age));
        age = Math.min(length, next);
        if (tokenAt <= next + 1e-9) { count++; tokenAt += tokenInterval; }
        if (crashAt <= next + 1e-9) { count += crashEvents; crashAt += step; }
        count = Math.min(maxStacks, count);
      }
      if (length > age || age === 0) parts.push(phaseSegment(sourcePhase(active, count, carriedStars), active, length - age, age));
    };
    append(false, start, recovery);
    const atCast = count;
    if (Number.isFinite(recovery)) {
      append(true, start + recovery, model.duration);
      parts.push(endMark());
      if (s1 && crashes) count = Math.min(maxStacks, count + crashEvents);
    }
    return { parts, count, atCast };
  };
  const opening = round(first, 0, initialStacks, 0);
  const probability = e.skillEndSp ? e.skillEndProbability : 0;
  model.customTimeline = (duration, hp) => {
    const changing = initialStacks < maxStacks && (blocked || crashes);
    const curve = renewalCurve({ prefix: opening.parts, stock: stockAfterCast(stock, cost, level.maxChargeTime),
      cost, maxCharges: level.maxChargeTime, probability, reward: e.skillEndSp, wait,
      skillDuration: model.duration, minCycle: s1 ? model.normal.stats.attackInterval : 0,
      segments: (recovery, elapsed) => round(recovery, elapsed, initialStacks, stars).parts,
      stableAfter: changing ? blocked ? maxStacks * tokenInterval : Infinity : 0,
      counter: changing ? { initial: opening.count, afterCharge: (count, recovery, paid, elapsed) => {
        const next = round(recovery, elapsed, count, stars);
        return [{ count: next.count, stock: paid, weight: 1, parts: next.parts }];
      } } : undefined,
    });
    const totalDamage = curve.at(duration);
    const killTimeSec = curve.killTime(hp);
    curve.finishNotes();
    return { totalDamage, killTimeSec, at: curve.at, castsUntil: curve.castsUntil, endsUntil: curve.endsUntil,
      firstSkill: firstSkillAt(first, model.duration),
      phases: { normal: panel(false, opening.atCast), skill: panel(true, opening.atCast) },
      cycle: { ...curve.cycle, skillDurationSec: model.duration, spRecoverSec: probability ? curve.cycle.spRecoverSec : wait(cost) },
      notes: curve.notes.filter(note => probability || note !== swiftNote), caveats: [] };
  };
  return model;
};

morphsOverride.options = skillId => {
  switch (skillId) {
    case 'skchr_morphs_1': return [{ ...blockedOption }, { ...penOption, choices: penOption.choices.map(choice => ({ ...choice })) }, { ...killsOption }, { ...stackOption }];
    case 'skchr_morphs_2': return [{ ...blockedOption }, { ...penOption, choices: penOption.choices.map(choice => ({ ...choice })) }];
    case 'skchr_morphs_3': return [{ ...blockedOption }, { ...penOption, choices: penOption.choices.map(choice => ({ ...choice })) }, { ...s3KillsOption }, { ...stackOption }];
    default: return [];
  }
};
