import { useState } from 'react'
import { equipCoverage } from '@engine/effects/equips.ts'
import { equipById, equips } from '../data'
import { SPECIAL_HAMMERS, hasUltimateHammer, type Config } from '../state/config'
import { ImageTile, Toggle } from './controls'
import { SearchPicker } from './SearchPicker'

const plain = (text: string) => text.replace(/<[^>]*>/g, '')
const baseLevels = new Map<string, number>()
for (const equip of equips) {
  baseLevels.set(equip.name, Math.min(baseLevels.get(equip.name) ?? Infinity, equip.shopLevel))
}

const equipment = equips
  .filter((equip) => !/销毁/.test(equip.desc ?? '') &&
    (equip.giveBondId || equip.name === '天马之盔' || equipCoverage(equip).status !== '与 DPS 无关'))
  .sort((a, b) => baseLevels.get(a.name)! - baseLevels.get(b.name)! ||
    a.name.localeCompare(b.name, 'zh-CN') || a.tier.localeCompare(b.tier))
  .map((equip) => ({
    id: equip.chessId, name: `${equip.name} · ${equip.tier === 'b' ? '进阶' : '普通'}`,
    detail: plain(equip.desc ?? ''), image: equip.image,
  }))

export function EquipmentSettings({ config, slots, updateConfig }: {
  config: Config
  slots: number
  updateConfig: (patch: Partial<Config>) => void
}) {
  const [choosing, setChoosing] = useState<number>()
  const fieldHammers = config.fieldHammers ?? SPECIAL_HAMMERS

  function setEquip(slot: number, id: string) {
    const next = [...config.equips]
    if (id) next[slot] = id
    else next.splice(slot, 1)
    updateConfig({ equips: next.filter(Boolean) })
  }

  return (
    <>
      {slots ? (
        <div className="equip-slots">
          {Array.from({ length: slots }, (_, index) => {
            const equip = equipById.get(config.equips[index])
            const name = equip ? `${equip.name} · ${equip.tier === 'b' ? '进阶' : '普通'}` : '空槽'
            return (
              <button key={index} className="control equip-slot" data-empty={!equip}
                aria-label={`装备槽 ${index + 1}，${name}`} onClick={() => setChoosing(index)}>
                {equip ? <ImageTile className="small-tile" name={equip.name} path={equip.image} /> : <span aria-hidden="true">＋</span>}
                <span>{name}</span>
              </button>
            )
          })}
        </div>
      ) : <p className="secondary">无装备槽</p>}
      {hasUltimateHammer(config.equips) && (
        <div className="field-stack">
          <h3 className="label">场上的维式重锤</h3>
          {SPECIAL_HAMMERS.map((hammer) => (
            <Toggle key={hammer} label={hammer} checked={fieldHammers.includes(hammer)}
              onChange={(checked) => updateConfig({ fieldHammers: checked
                ? [...fieldHammers, hammer] : fieldHammers.filter((name) => name !== hammer) })} />
          ))}
        </div>
      )}
      {choosing !== undefined && <SearchPicker title="装备"
        choices={config.equips[choosing] ? [{ id: '', name: '卸下装备' }, ...equipment] : equipment}
        onDismiss={() => setChoosing(undefined)} onChoose={(id) => setEquip(choosing, id)} />}
    </>
  )
}
