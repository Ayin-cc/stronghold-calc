import operatorsJson from '../data/generated/operators.json' with { type: 'json' };
import skillsJson from '../data/generated/skills.json' with { type: 'json' };
import bondsJson from '../data/generated/bonds.json' with { type: 'json' };
import equipsJson from '../data/generated/equips.json' with { type: 'json' };
import { memberBondIds } from './effects/bonds.ts';
import { combineEquips } from './effects/equips.ts';
import { resolveOperatorState } from './operator-state.ts';
import type { BondData, BondSetting, CalcInput, EquipData, OperatorData, OptionDef, ScenarioOptions, SkillData } from './types.ts';
import { overrides } from './skills/overrides/index.ts';

const operators = new Map((operatorsJson as unknown as OperatorData[]).map(op => [op.charId, op]));
const skills = skillsJson as unknown as Record<string, SkillData>;
const equips = equipsJson as EquipData[];
const dataBonds = bondsJson as BondData[];
const indom = dataBonds.find(bond => bond.bondId === 'indomShip')!;
const raid = dataBonds.find(bond => bond.bondId === 'raidShip')!;
const eventMax = 720;
const received = new Set([
  'char_1042_phatm2', 'char_2026_yu', 'char_347_jaksel', 'char_381_bubble', 'char_4047_pianst', 'char_4065_judge',
  'char_4064_mlynar', 'char_4169_caledo', 'char_4198_christ', 'char_4202_haruka', 'char_4204_mantra', 'char_420_flamtl',
  'char_4230_mcnist', 'char_4244_tocka', 'char_4247_oxi',
]);
const receivedSkills: Record<string, number[]> = {
  char_2026_yu: [1], char_381_bubble: [2], char_4202_haruka: [3], char_4230_mcnist: [2],
  char_4244_tocka: [1], char_4247_oxi: [2],
};

export function activeIndom(settings: BondSetting[]) {
  return settings.filter(setting => setting.bondId === indom.bondId).at(-1)?.activeChars ?? 0;
}

export function allyDefeatGain(settings: BondSetting[], selected: EquipData[]) {
  return (activeIndom(settings) >= indom.powerCount! ? indom.buffs[0]!.blackboard.nums.sp! : 0)
    + selected.filter(item => item.name === '莱塔尼亚小鼓').reduce((total, item) => total + item.buffs[0]!.blackboard.nums.sp!, 0);
}

/** 按间隔展开的倒地时刻可超过手填上限（击杀探测窗口更长）。 */
const scheduleMax = 3600;
export function scenarioTimes(times: number[] | undefined, field: string, max = eventMax): number[] {
  if (times === undefined) return [];
  if (!Array.isArray(times) || times.some(time => !Number.isFinite(time) || time < 0 || time > max)) {
    throw new RangeError(field + ' 必须为 0 至 ' + max + ' 秒的时刻列表');
  }
  return [...times].sort((a, b) => a - b);
}

/** 把“每隔 N 秒被击倒”展开成时刻并与手填时刻合并（至 horizon 秒）。 */
export function expandAllyDefeats(scenario: ScenarioOptions | undefined, horizon: number): ScenarioOptions | undefined {
  const every = scenario?.allyDefeatEverySec;
  if (!scenario || every === undefined) return scenario;
  const { allyDefeatEverySec: _every, ...rest } = scenario;
  if (!Number.isFinite(every) || every < 0) throw new RangeError('allyDefeatEverySec 必须为非负数');
  if (every === 0) return rest;
  const end = Math.min(scheduleMax, Math.max(0, horizon));
  const periodic: number[] = [];
  for (let k = 1; k * every <= end + 1e-9; k++) periodic.push(k * every);
  return { ...rest, allyDefeats: [...scenarioTimes(rest.allyDefeats, 'allyDefeats'), ...periodic].sort((a, b) => a - b) };
}

export function scenarioOptionsSchema(input: Partial<CalcInput> = {}): OptionDef[] {
  const operator = input.charId && operators.get(input.charId);
  if (!operator || !input.skillId || !operator.skillIds.includes(input.skillId)) return [];
  const tierName = input.tier ?? 'b';
  const { tier } = resolveOperatorState(operator, { ...input, tier: tierName });
  const level = skills[input.skillId]?.levels[tier.skillLevel];
  const settings = input.bonds ?? [];
  const selected = combineEquips((input.equips ?? []).slice(0, tier.equipSlotNum).flatMap(id => equips.find(item => item.chessId === id) ?? [])).equips;
  const ids = memberBondIds(operator, selected.map(item => item.chessId), selected);
  const options: OptionDef[] = [];
  const override = overrides[operator.charId];
  const sharedClock = !override || override.usesSharedScenarioClock || tierName === 'b' && tier.uniEquipId === 'uniequip_003_dusk'
    || /^skchr_pasngr_3$/.test(input.skillId);
  const skillNumber = operator.skillIds.indexOf(input.skillId) + 1;
  const stead = settings.filter(setting => setting.bondId === 'steadShip').at(-1);
  const steadPower = dataBonds.find(bond => bond.bondId === 'steadShip')!.powerCount!;
  if (level?.spType === 'ON_DEFEND' || (stead?.activeChars ?? 0) >= steadPower
      || received.has(operator.charId) && (receivedSkills[operator.charId]?.includes(skillNumber) ?? true)) {
    options.push({ id: 'bossAttackTarget', kind: 'select', default: 'model', label: 'Boss 的攻击目标',
      desc: '按普通攻击时钟改变受击回复、反击和相关触发。',
      choices: [{ value: 'model', label: '沿用模型' }, { value: 'self', label: '该干员' },
        { value: 'other', label: '其他单位' }, { value: 'none', label: '无人' }] });
  }
  if (ids.includes(raid.bondId) && (settings.filter(setting => setting.bondId === raid.bondId).at(-1)?.activeChars ?? 0) >= raid.activeCount) {
    options.push({ id: 'raidBuffQualified', kind: 'toggle', default: true, label: '获得突袭再部署加攻',
      desc: '只影响成员的再部署加攻。' });
  }
  if (operator.position !== 'RANGED' && activeIndom(settings) >= indom.activeCount) {
    options.push({ id: 'selfDefeatAtSec', kind: 'times', default: [], min: 0, max: eventMax, label: '被击倒并重新部署的时刻',
      desc: '填写已成功触发不屈的时刻（秒）。按立即重新部署并重新计算初动。' });
  }
  if ((sharedClock || override?.handlesAllyDefeats) && level && level.spType !== 'PASSIVE' && allyDefeatGain(settings, selected) > 0) {
    options.push({ id: 'allyDefeats', kind: 'times', default: [], min: 0, max: eventMax, label: '其他地面干员被击倒的时刻',
      desc: '范围内队友倒地时按三人不屈和莱塔尼亚小鼓回复技力，技能锁技时跳过。' });
    options.push({ id: 'allyDefeatEverySec', kind: 'int', default: 0, min: 0, max: 600, label: '每隔多少秒有地面干员被击倒',
      desc: '按固定间隔重复（第一次在该秒数时），与上面的时刻合并；0 为不计。' });
  }
  if (sharedClock && (operator.profession !== 'MEDIC' || operator.subProfessionId === 'incantationmedic')) {
    options.push({ id: 'bossCoverage', kind: 'select', default: 'always', label: 'Boss 在攻击范围的时段',
      desc: '在共用时间轴内，脱靶阶段不会直接命中 Boss 或获得攻击技力。',
      choices: [{ value: 'always', label: '全程' }, { value: 'skill', label: '仅技能期' }, { value: 'normal', label: '仅非技能期' }] });
  }
  options.push({ id: 'hitLimit', kind: 'toggle', default: true, label: '按限伤计算',
    desc: '对 Boss 的单次伤害达到 300000 时整次作废（记 0，不截断）。' });
  return options;
}
