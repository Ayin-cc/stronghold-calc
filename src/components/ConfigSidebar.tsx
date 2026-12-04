import { operatorOptionsSchema, scenarioOptionsSchema } from '@engine/index.ts'
import { lifecycle } from '@engine/skills/generic.ts'
import type { CalcInput, ChessTier, SkillData, SkillLevelData } from '@engine/types.ts'
import { bondById, operatorById, skills } from '../data'
import { memberBondIds } from '../state/bonds'
import { calculationInput, chessTiers, speedOf, TIME_SCALARS, type Config } from '../state/config'
import { OptionField, type OptionValue } from './OptionField'
import { BondSettings } from './BondSettings'
import { BossSettings } from './BossSettings'
import { EquipmentSettings } from './EquipmentSettings'
import { rankLabel } from './OperatorPicker'
import { ImageTile, NumberField, Segments, SidebarSection } from './controls'

const TIERS: ReadonlyArray<{ value: ChessTier; label: string }> = [
  { value: 'a', label: '普通' }, { value: 'b', label: '精锐' },
]
const COSTS = [{ value: 5, label: '5 阶' }, { value: 6, label: '6 阶' }]
const CULTIVATIONS = [
  { value: 1, label: '未精英化' }, { value: 1001, label: '精英一' },
  { value: 2001, label: '精英二' }, { value: 2060, label: '精二 60 级' },
]
const POTENTIALS = Array.from({ length: 6 }, (_, value) => ({ value, label: String(value + 1) }))

function durationLabel(skill: SkillData, level: SkillLevelData) {
  if (skill.durationType === 'AMMO') return '弹药'
  if (level.duration > 0) return `${level.duration} 秒`
  const timing = lifecycle(skill, level)
  if (timing.lifecycle === 'instant') return '瞬发'
  if (timing.lifecycle === 'permanent') return '常驻'
  if (timing.duration > 0) return `${timing.duration} 秒`
  return '—'
}

export function ConfigSidebar({ config, open, onSearch, updateConfig, bossRef }: {
  config: Config
  open: boolean
  onSearch: () => void
  updateConfig: (patch: Partial<Config>) => void
  bossRef: React.Ref<HTMLDetailsElement>
}) {
  const operator = operatorById.get(config.charId)!
  const chess = chessTiers(operator, config.diyShopLevel)[config.tier]
  const cost = operator.diy ? config.diyShopLevel ?? operator.shopLevel : operator.shopLevel
  const modules = operator.uniEquips ?? []
  const moduleId = config.uniEquipId ?? chess.uniEquipId ?? ''
  const hasModule = config.tier === 'b' && chess.uniEquipLevel > 0 && modules.length > 0
  const options = operatorOptionsSchema(config.charId, config.skillId)

  // 时刻列表按界面口径（现实秒）显示上下限。
  const speed = speedOf(config)
  const allScenario = scenarioOptionsSchema(calculationInput(config)).map((option) =>
    option.kind === 'times' ? { ...option, min: option.min / speed, max: option.max / speed }
      : option.kind === 'int' && TIME_SCALARS.includes(option.id) ? { ...option, max: Math.floor(option.max / speed) } : option)
  // 三人不屈时“队友被击倒的时刻”放在不屈盟约里；只因装备（莱塔尼亚小鼓）回技时留在部署情景。
  const indom = config.bonds.find((bond) => bond.bondId === 'indomShip')
  const indomPower = (indom?.activeChars ?? 0) >= (bondById.get('indomShip')?.powerCount ?? Infinity)
  const defeatIds = ['allyDefeats', 'allyDefeatEverySec']
  const scenarioOptions = indomPower ? allScenario.filter((option) => !defeatIds.includes(option.id)) : allScenario
  const defeats = {
    every: allScenario.find((option) => option.id === 'allyDefeatEverySec'),
    times: allScenario.find((option) => option.id === 'allyDefeats'),
    scenario: config.scenario as Record<string, OptionValue> | undefined,
    onChange: setScenario,
  }

  function setOption(id: string, value: OptionValue) {
    if (Array.isArray(value)) return
    updateConfig({ operatorOptions: { ...config.operatorOptions, [id]: value } })
  }

  function setScenario(id: string, value: OptionValue) {
    updateConfig({ scenario: { ...config.scenario, [id]: value } as CalcInput['scenario'] })
  }

  return (
    <aside id="configuration" className="sidebar" data-open={open} aria-label="配置">
      <SidebarSection title="干员">
        <button className="operator-row" aria-label={`选择干员，当前${operator.name}`} onClick={onSearch}>
          <ImageTile name={operator.name} path={operator.images.avatar} />
          <span className="operator-info">
            <span className="operator-name">{operator.name}</span>
            <span className="chip-row">
              <span className="neutral-chip">{rankLabel(cost)}</span>
              {operator.diy && <span className="neutral-chip">自选</span>}
              {memberBondIds(operator, config.equips).map((id) => (
                <span className="neutral-chip" key={id}>{bondById.get(id)?.name ?? id}</span>
              ))}
            </span>
          </span>
          <span className="disclosure-mark" aria-hidden="true">›</span>
        </button>
      </SidebarSection>

      <SidebarSection title="阶级">
        <Segments label="棋子阶级" value={config.tier} options={TIERS}
          onChange={(tier) => updateConfig({ tier })} />
        {operator.diy && (
          <div className="labeled-control"><span className="field-label">自选费用阶</span>
            <Segments label="自选费用阶" value={cost} options={COSTS}
              onChange={(diyShopLevel) => updateConfig({ diyShopLevel })} />
          </div>
        )}
      </SidebarSection>

      <SidebarSection title="技能">
        <div className="skill-list" role="group" aria-label="技能">
          {operator.skillIds.map((id, index) => {
            const skill = skills[id]
            const level = skill?.levels[chess.skillLevel]
            return (
              <button className="skill-row" key={id} disabled={!level} aria-pressed={config.skillId === id}
                onClick={() => updateConfig({ skillId: id })}>
                <span className="skill-index">S{index + 1}</span>
                <span className="skill-name">{skill?.name ?? id}</span>
                {level && <span className="skill-stats" title="初始 / 消耗 SP · 持续">{level.initSp}/{level.spCost} SP · {durationLabel(skill, level)}</span>}
              </button>
            )
          })}
        </div>
      </SidebarSection>

      <SidebarSection title="模组">
        <select className="control" aria-label="模组" value={hasModule ? moduleId : ''} disabled={!hasModule}
          onChange={(event) => updateConfig({ uniEquipId: event.currentTarget.value === chess.uniEquipId ? null : event.currentTarget.value })}>
          {!hasModule && <option value="">{config.tier === 'a' ? '精锐可用' : '无可用模组'}</option>}
          {hasModule && !chess.uniEquipId && <option value="">棋子默认</option>}
          {hasModule && modules.map((module) => (
            <option key={module.uniEquipId} value={module.uniEquipId}>
              {module.typeIcon} · {module.name} · {chess.uniEquipLevel} 级{module.attrOnly ? '（仅属性）' : ''}
            </option>
          ))}
        </select>
      </SidebarSection>

      <SidebarSection title="练度">
        <Segments label="练度" value={config.cultivation ?? 2060} options={CULTIVATIONS}
          onChange={(cultivation) => updateConfig({ cultivation })} />
      </SidebarSection>

      <SidebarSection title="潜能">
        <Segments label="潜能" value={config.potential ?? 5} options={POTENTIALS}
          onChange={(potential) => updateConfig({ potential })} />
      </SidebarSection>

      <SidebarSection title="手动加成">
        <NumberField label="固定攻击力" value={config.flatAtk ?? 0} onChange={(flatAtk) => updateConfig({ flatAtk })} />
        <NumberField label="攻速" value={config.flatAttackSpeed ?? 0} onChange={(flatAttackSpeed) => updateConfig({ flatAttackSpeed })} />
      </SidebarSection>

      <SidebarSection title="装备">
        <EquipmentSettings config={config} slots={chess.equipSlotNum} updateConfig={updateConfig} />
      </SidebarSection>

      <SidebarSection title="盟约">
        <BondSettings operator={operator} config={config} updateConfig={updateConfig} defeats={defeats} />
      </SidebarSection>

      <SidebarSection title="Boss 与难度" sectionRef={bossRef}>
        <BossSettings config={config} updateConfig={updateConfig} />
      </SidebarSection>

      {scenarioOptions.length > 0 && (
        <SidebarSection title="部署情景">
          {scenarioOptions.map((option) => (
            <OptionField key={option.id} option={option}
              value={(config.scenario as Record<string, OptionValue> | undefined)?.[option.id]}
              onChange={(value) => setScenario(option.id, value)} />
          ))}
        </SidebarSection>
      )}

      {options.length > 0 && (
        <SidebarSection title="干员专属选项">
          {options.map((option) => (
            <OptionField key={option.id} option={option} value={config.operatorOptions?.[option.id]}
              onChange={(value) => setOption(option.id, value)} />
          ))}
        </SidebarSection>
      )}
    </aside>
  )
}
