import { useState } from 'react'
import type { BondData, BondSetting, OperatorData, OptionDef } from '@engine/types.ts'
import { ATK_MAX, STACK_MAX, bondTiers, currentTier, hasStacks, teamTiers, tierSelected } from '@engine-ui/bondTiers.ts'
import { bondById, bonds as allBonds } from '../data'
import { CORE_BONDS, TEAM_BONDS, TEAM_EFFECTS, memberBondIds, resolveBonds, shownMemberBonds, upsertBond } from '../state/bonds'
import type { Config } from '../state/config'
import { ImageTile, NumberField, Segments, Toggle } from './controls'
import { OptionField, type OptionValue } from './OptionField'
import { SearchPicker } from './SearchPicker'

const PRESETS = [0, 50, 100, 200, 400, 999]

/** 不屈 3 人档的“地面干员被击倒”时刻：存在部署情景里，由引擎按共用时间轴结算。 */
export interface DefeatField {
  /** 每隔多少秒被击倒（主输入）。 */
  every?: OptionDef
  /** 手填时刻：只在已有值时显示，避免隐藏的旧值仍参与计算。 */
  times?: OptionDef
  scenario: Record<string, OptionValue> | undefined
  onChange: (id: string, value: OptionValue) => void
}

function BondRow({ bond, setting, member, onChange, onRemove, defeats }: {
  bond: BondData
  setting: BondSetting
  member: boolean
  onChange: (setting: BondSetting) => void
  onRemove?: () => void
  defeats?: DefeatField
}) {
  const tiers = !member && TEAM_BONDS.includes(bond.bondId) ? teamTiers(bond) : bondTiers(bond)
  const tier = currentTier(tiers, setting.activeChars)
  const tierIndex = tiers.findIndex((option) => tierSelected(tiers, option, tier, setting.bandId))
  const variant = bond.variants?.find((option) => option.bandId === tiers[tierIndex]?.bandId)

  return (
    <div className="bond-row" role="group" aria-label={bond.name}>
      <div className="bond-heading">
        <ImageTile className="small-tile" name={bond.name} path={bond.image} />
        <strong>{bond.name}</strong>
        {onRemove && <button className="icon-control" aria-label={`移除${bond.name}`} onClick={onRemove}>×</button>}
      </div>
      {bond.bondId === 'maniShip' ? (
        <p className="secondary">{tier ? '干员在场即生效' : '未激活'}</p>
      ) : (
        <Segments label={`${bond.name}档位`} value={tierIndex}
          options={tiers.map((option, index) => ({ value: index, label: option.label }))}
          onChange={(index) => onChange({ ...setting, activeChars: tiers[index].value, bandId: tiers[index].bandId })} />
      )}
      {hasStacks(bond) && (
        <>
          <NumberField label={`${bond.name}层数`} value={setting.stacks} max={STACK_MAX}
            onChange={(stacks) => onChange({ ...setting, stacks })}
            alongside={<input type="range" min={0} max={STACK_MAX} value={setting.stacks}
              aria-label={`${bond.name}层数滑条`}
              onChange={(event) => onChange({ ...setting, stacks: event.currentTarget.valueAsNumber })} />} />
          <div className="chip-row presets" role="group" aria-label={`${bond.name}层数快捷档`}>
            {PRESETS.map((stacks) => (
              <button key={stacks} className="filter-chip" aria-pressed={setting.stacks === stacks}
                onClick={() => onChange({ ...setting, stacks })}>{stacks}</button>
            ))}
          </div>
        </>
      )}
      {bond.bondId === 'skillfulShip' && !member && tier > 0 && (
        <Toggle label="本干员在灵巧覆盖范围内" checked={setting.inRange ?? true}
          onChange={(inRange) => onChange({ ...setting, inRange })} />
      )}
      {bond.bondId === 'egirShip' && tier > 0 && (
        <NumberField label="吞噬干员基础攻击力之和" max={ATK_MAX} value={setting.devouredAtk ?? 0}
          onChange={(devouredAtk) => onChange({ ...setting, devouredAtk })} />
      )}
      {bond.bondId === 'kazimierzShip' && member && tier > 0 && (() => {
        const n = bond.buffs[0]!.blackboard.nums
        const cap = Math.min(n.max_atk_when_born_max ?? Infinity, n.base_max_atk_when_born + n.max_atk_when_born_per_stack * setting.stacks)
        const born = setting.bornCount
        const pct = (value: number) => `${Math.round(value * 100)}%`
        const full = Math.ceil(cap / n.atk_when_born - 1e-9)
        return <>
          <Segments label="卡西米尔部署加攻" value={born === undefined ? 'cap' : 'count'}
            options={[{ value: 'cap', label: `按层数上限 +${pct(cap)}` }, { value: 'count', label: '按部署人次' }]}
            onChange={(mode) => onChange({ ...setting, bornCount: mode === 'cap' ? undefined : born ?? full })} />
          {born !== undefined && (
            <NumberField label="部署人次" min={1} max={60} value={born}
              description={`每有一名干员部署（含自己、再部署）攻击力 +${pct(n.atk_when_born)}，上限 ${pct(cap)}（${full} 人次叠满）。` +
                `当前 +${pct(Math.min(cap, born * n.atk_when_born))}${born < full ? `，比按上限少 ${pct(cap - born * n.atk_when_born)}` : ''}。`}
              onChange={(bornCount) => onChange({ ...setting, bornCount: Math.max(1, bornCount) })} />
          )}
        </>
      })()}
      {!member && TEAM_EFFECTS[bond.bondId] && <p className="secondary">非成员，只计全场效果：{TEAM_EFFECTS[bond.bondId]}</p>}
      {!member && !TEAM_EFFECTS[bond.bondId] && <p className="secondary">本干员不是成员；该盟约对本干员的伤害没有全场效果。</p>}
      {bond.bondId === 'indomShip' && bond.powerCount !== null && setting.activeChars >= bond.powerCount && defeats && (
        defeats.every ? <>
          <OptionField option={{ ...defeats.every, label: '每隔多少秒有地面干员被击倒',
            desc: '第一次在该秒数时，之后按间隔重复；每次非技能期所有干员技力 +5，技能期间不加。0 为不计。' }}
            value={defeats.scenario?.allyDefeatEverySec} onChange={(value) => defeats.onChange('allyDefeatEverySec', value)} />
          {defeats.times && Array.isArray(defeats.scenario?.allyDefeats) && (
            <OptionField option={{ ...defeats.times, label: '另外手填的被击倒时刻' }} value={defeats.scenario?.allyDefeats}
              onChange={(value) => defeats.onChange('allyDefeats', value)} />
          )}
        </> : <p className="secondary">当前技能不按技力循环（或该干员的独立时间轴未接入倒地事件），倒地回技力不计入。</p>
      )}
      {variant && <p className="secondary">{variant.desc.replace(/<[^>]*>/g, '')}</p>}
    </div>
  )
}

export function BondSettings({ operator, config, updateConfig, defeats }: {
  operator: OperatorData
  config: Config
  updateConfig: (patch: Partial<Config>) => void
  defeats?: DefeatField
}) {
  const [adding, setAdding] = useState(false)
  const memberIds = memberBondIds(operator, config.equips)
  const ownIds = shownMemberBonds(memberIds, operator.charId)
  const settings = resolveBonds(operator, config.equips, config.bonds)
  const settingsById = new Map(settings.map((setting) => [setting.bondId, setting]))
  const harmony = (settingsById.get('maniShip')?.activeChars ?? 0) > 0 && memberIds.includes('maniShip')
  const isMember = (id: string) => memberIds.includes(id) || harmony && CORE_BONDS.includes(id)
  const otherSettings = settings.filter(({ bondId }) => !ownIds.includes(bondId))
  // 所有盟约都可以添加：成员按成员效果计算，非成员只计全场效果。
  const addable = allBonds.map((bond) => bond.bondId).filter((id) => !settingsById.has(id))

  function setBond(setting: BondSetting) {
    updateConfig({ bonds: upsertBond(config.bonds, setting) })
  }

  return (
    <>
      {ownIds.length > 0 && (
        <div className="chip-row" aria-label="干员自带盟约">
          {ownIds.map((id) => <span className="neutral-chip" key={id}>{bondById.get(id)!.name}</span>)}
        </div>
      )}
      {ownIds.map((id) => (
        <BondRow key={id} bond={bondById.get(id)!} setting={settingsById.get(id)!} member onChange={setBond} defeats={defeats} />
      ))}
      {otherSettings.map((setting) => (
        <BondRow key={setting.bondId} bond={bondById.get(setting.bondId)!} setting={setting} member={isMember(setting.bondId)}
          defeats={defeats} onChange={setBond} onRemove={() => updateConfig({
            bonds: config.bonds.filter((bond) => bond.bondId !== setting.bondId),
          })} />
      ))}
      <button className="control add-control" disabled={!addable.length} onClick={() => setAdding(true)}>＋ 添加盟约</button>
      {adding && <SearchPicker title="盟约" choices={addable.map((id) => {
        const bond = bondById.get(id)!
        const detail = isMember(id) ? '成员' : TEAM_EFFECTS[id] ? `全场：${TEAM_EFFECTS[id]}` : '非成员：对本干员无伤害效果'
        return { id, name: bond.name, image: bond.image, detail }
      })} onDismiss={() => setAdding(false)} onChoose={(id) => {
        const bond = bondById.get(id)!
        const tiers = !isMember(id) && TEAM_BONDS.includes(id) ? teamTiers(bond) : bondTiers(bond)
        // 默认选最高档（全场效果大多在满档）。
        const tier = tiers.at(-1)!
        setBond({ bondId: id, stacks: 0, activeChars: tier.value, ...(tier.bandId ? { bandId: tier.bandId } : {}) })
      }} />}
    </>
  )
}
