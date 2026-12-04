import type {
  BondData, BossData, EquipData, GameDataMeta, ModeData, OperatorData, SkillData,
} from '@engine/types.ts'
import operatorsJson from '@gamedata/operators.json'
import skillsJson from '@gamedata/skills.json'
import bondsJson from '@gamedata/bonds.json'
import equipsJson from '@gamedata/equips.json'
import bossesJson from '@gamedata/bosses.json'
import modesJson from '@gamedata/modes.json'
import metaJson from '@gamedata/meta.json'
import { syntheticBosses } from '@engine/synthetic-bosses.ts'

export const operators = operatorsJson as unknown as OperatorData[]
export const skills = skillsJson as unknown as Record<string, SkillData>
export const bonds = bondsJson as unknown as BondData[]
export const equips = equipsJson as unknown as EquipData[]
/** 合成目标（测试木桩，非游戏数据）排在最前。 */
export const bosses = [...syntheticBosses, ...bossesJson as BossData[]]
export const meta = metaJson satisfies GameDataMeta

const allModes = new Map<string, ModeData>(modesJson.map((mode) => [mode.modeId, mode]))
const singleModes = Array.from({ length: 20 }, (_, index) => `mode_single_${index + 1}`)
const multiModes = ['mode_multi_funny', 'mode_multi_normal', 'mode_multi_hard', 'mode_multi_abyss']
export const modes = [...singleModes, ...multiModes]
  .map((id) => allModes.get(id))
  .filter((mode) => mode !== undefined)

export const operatorById = new Map(operators.map((operator) => [operator.charId, operator]))
export const bondById = new Map(bonds.map((bond) => [bond.bondId, bond]))
export const equipById = new Map(equips.map((equip) => [equip.chessId, equip]))
export const bossById = new Map(bosses.map((boss) => [boss.bossId, boss]))
export const modeById = new Map(modes.map((mode) => [mode.modeId, mode]))

export function modeLabel(mode: ModeData) {
  const singleIndex = singleModes.indexOf(mode.modeId)
  return singleIndex < 0 ? `联合模拟 · ${mode.name}` : `个人模拟 ${singleIndex + 1}`
}
