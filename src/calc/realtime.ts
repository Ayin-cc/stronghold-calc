import type { CalcResult, PhaseResult } from '@engine/types.ts'

/**
 * 卫戍协议战斗固定 2 倍速：引擎按游戏逻辑秒计算，界面按现实秒展示。
 * 换算：时刻与时长 ÷ 倍速，每秒量（DPS、次/秒）× 倍速；单次伤害、攻击力等不变。
 * 攻击间隔等游戏数据（stats 与推导步骤）保留逻辑秒，界面另行标注。
 */
export const DEFAULT_SPEED = 2
export type Speed = 1 | 2

function phase(p: PhaseResult, speed: number): PhaseResult {
  return {
    ...p,
    dps: p.dps * speed,
    components: p.components.map((c) => ({ ...c, dps: c.dps * speed, hitsPerSec: c.hitsPerSec * speed })),
  }
}

export function toRealTime(result: CalcResult, speed: number): CalcResult {
  if (speed === 1) return result
  const t = (x: number) => x / speed
  return {
    ...result,
    normal: phase(result.normal, speed),
    skill: result.skill && phase(result.skill, speed),
    cycle: result.cycle && {
      spRecoverSec: t(result.cycle.spRecoverSec),
      skillDurationSec: t(result.cycle.skillDurationSec),
      avgDps: result.cycle.avgDps * speed,
    },
    timeline: result.timeline && {
      casts: result.timeline.casts.map(t), ends: result.timeline.ends.map(t),
      firstCast: result.timeline.firstCast === null ? null : t(result.timeline.firstCast),
      window: t(result.timeline.window),
    },
    totalDamage: { durationSec: t(result.totalDamage.durationSec), value: result.totalDamage.value },
    killTimeSec: t(result.killTimeSec),
    elemental: result.elemental && { ...result.elemental, perSec: result.elemental.perSec * speed },
  }
}
