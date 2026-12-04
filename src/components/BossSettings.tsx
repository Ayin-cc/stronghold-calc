import { useEffect, useId, useRef } from 'react'
import { TEST_DUMMY_ID } from '@engine/synthetic-bosses.ts'
import { bosses, bossById, modes } from '../data'
import type { Config } from '../state/config'
import { ImageTile, Segments, Toggle } from './controls'

const SINGLE = modes.filter((mode) => mode.modeId.startsWith('mode_single_'))
const MULTI = modes.filter((mode) => mode.modeId.startsWith('mode_multi_'))
const KINDS = [{ value: 'single', label: '个人模拟' }, { value: 'multi', label: '联合模拟' }] as const

export function BossSettings({ config, updateConfig }: {
  config: Config
  updateConfig: (patch: Partial<Config>) => void
}) {
  const boss = bossById.get(config.bossId)!
  const kind = config.modeId.startsWith('mode_multi_') ? 'multi' : 'single'
  const lastMode = useRef({ single: SINGLE[9].modeId, multi: MULTI[0].modeId })
  const levelId = useId()
  const level = SINGLE.findIndex((mode) => mode.modeId === config.modeId) + 1

  useEffect(() => { lastMode.current[kind] = config.modeId }, [kind, config.modeId])

  return (
    <>
      <div className="boss-grid" role="group" aria-label="Boss">
        {bosses.map((entry) => {
          const synthetic = entry.bossId === TEST_DUMMY_ID
          const label = entry.hidden ? `${entry.name} · 隐秘核心`
            : synthetic ? `${entry.name}（非游戏数据：0 防 / 0 法抗 / 0 元素抗性，血量同假想敌：胄）` : entry.name
          return (
            <button key={entry.bossId} className="boss-choice" aria-label={label} title={label}
              aria-pressed={entry.bossId === boss.bossId} onClick={() => updateConfig({ bossId: entry.bossId })}>
              <ImageTile className="boss-image" name={entry.name} path={entry.image} />
              <span className="boss-name">{entry.name.replace('假想敌：', '')}</span>
              {entry.hidden && <small>隐秘</small>}
            </button>
          )
        })}
      </div>
      <Segments label="模拟模式" value={kind} options={KINDS}
        onChange={(value) => updateConfig({ modeId: lastMode.current[value] })} />
      {kind === 'single' ? (
        <div className="level-control">
          <div><label htmlFor={levelId} className="field-label">规程等级</label><output htmlFor={levelId}>{level}</output></div>
          <input id={levelId} type="range" min={1} max={20} value={level}
            onChange={(event) => updateConfig({ modeId: SINGLE[event.currentTarget.valueAsNumber - 1].modeId })} />
        </div>
      ) : (
        <Segments label="联合模拟难度" value={config.modeId}
          options={MULTI.map((mode) => ({ value: mode.modeId, label: mode.name.replace('模拟', '') }))}
          onChange={(modeId) => updateConfig({ modeId })} />
      )}
      {boss.mechanics?.length ? (
        <div className="field-stack">
          <h3 className="label">Boss 机制</h3>
          {boss.mechanics.map((mechanic) => mechanic.effect ? (
            <Toggle key={mechanic.id} label={mechanic.name} description={mechanic.desc}
              checked={config.bossMechanics?.[mechanic.id] ?? mechanic.defaultOn}
              onChange={(value) => updateConfig({ bossMechanics: { ...config.bossMechanics, [mechanic.id]: value } })} />
          ) : (
            <div key={mechanic.id} className="toggle-row secondary" tabIndex={0} aria-describedby={`mechanic-${mechanic.id}`}>
              <span>{mechanic.name}</span><span>仅说明</span>
              <span className="control-tooltip" id={`mechanic-${mechanic.id}`} role="tooltip">{mechanic.desc}</span>
            </div>
          ))}
        </div>
      ) : null}
    </>
  )
}
