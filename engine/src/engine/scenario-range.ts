import { isDotSource } from './effects/skill-bonds.ts';
import type { GenericModel } from './skills/generic.ts';
import type { PhaseResult, ScenarioOptions } from './types.ts';

export function inBossRange(coverage: ScenarioOptions['bossCoverage'], active: boolean) {
  return coverage !== 'normal' && coverage !== 'skill' || active === (coverage === 'skill');
}

export function outsideBossRange(phase: PhaseResult, alreadyHit: boolean): PhaseResult {
  const components = alreadyHit ? phase.components.filter(c => isDotSource(c.source)) : [];
  return { ...phase, components, dps: components.reduce((sum, part) => sum + part.dps, 0) };
}

export function restrictSharedPhases(model: GenericModel, coverage: ScenarioOptions['bossCoverage']): GenericModel {
  if (!coverage || model.customTimeline) return model;
  const restrict = (current: GenericModel): GenericModel => ({ ...current,
    normal: inBossRange(coverage, false) ? current.normal : outsideBossRange(current.normal, false),
    skill: !current.skill || inBossRange(coverage, true) ? current.skill : outsideBossRange(current.skill, true),
  });
  const rebuild = model.rebuild;
  return { ...restrict(model), rebuild: rebuild && ((...args) => restrict(rebuild(...args))) };
}
