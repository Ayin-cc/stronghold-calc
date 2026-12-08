import operators from '../../data/generated/operators.json' with { type: 'json' };
import type { CalcInput, CalcResult } from '../types.ts';

export function* baselineInputs(): Generator<[string, CalcInput]> {
  for (const operator of operators) {
    for (const diyShopLevel of operator.diy ? [5, 6] : [undefined]) {
      for (const tier of ['a', 'b'] as const) {
        for (const skillId of operator.skillIds) {
          for (const equipped of [false, true]) {
            const key = [operator.charId, diyShopLevel ?? '-', tier, skillId, equipped ? 'raid+blade' : 'base'].join('/');
            yield [key, {
              charId: operator.charId, tier, skillId, diyShopLevel, bossId: 'boss_1', modeId: 'mode_single_10',
              equips: equipped ? ['chess_item_3_03_e_a'] : [],
              bonds: equipped ? [{ bondId: 'raidShip', activeChars: 3, stacks: 50 }] : [],
            }];
          }
        }
      }
    }
  }
}

export function baselineMetrics(result: CalcResult) {
  return {
    totalDamage: result.totalDamage,
    killTimeSec: result.killTimeSec === Infinity ? 'Infinity' : result.killTimeSec,
    normalDps: result.normal.dps,
    skillDps: result.skill?.dps ?? null,
    timeline: result.timeline ?? null,
  };
}
