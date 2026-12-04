import type { CalcResult, DamageType, DerivationStep, PhaseResult } from '@engine/types.ts'
import { formatInteger } from '../calc/series'

const TYPE_LABEL: Record<DamageType, string> = {
  physical: '物理', arts: '法术', true: '真实', elemental: '元素', heal: '治疗', none: '—',
} as Record<DamageType, string>

const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'always' })

const STAT_NAMES: Record<string, string> = { atk: '攻击力', attackSpeed: '攻速', attackInterval: '攻击间隔' }
const BUCKET_NAMES: Record<string, string> = { direct: '加值', pct: '百分比', finalAdd: '最终加值', mul: '倍率' }
const SOURCE_NAMES: [RegExp, string][] = [
  [/^skill:/, '技能'], [/^talent:/, '天赋'], [/^bond:/, '盟约'], [/^(equip|chess):/, '装备'],
  [/^uniequip/, '模组'], [/^trait/, '特性'], [/^boss/, 'Boss'], [/^manual/, '手动加成'], [/^potential/, '潜能'],
]

/** 引擎推导标签里夹带的字段名换成中文；无标签的修正（如 atk:pct）按来源命名。 */
export function prettyLabel({ label, source }: Pick<DerivationStep, 'label' | 'source'>) {
  const raw = /^(atk|attackSpeed|attackInterval):(direct|pct|finalAdd|mul)$/.exec(label)
  if (raw) {
    const from = SOURCE_NAMES.find(([pattern]) => pattern.test(source))?.[1] ?? '其他'
    return `${from} · ${STAT_NAMES[raw[1]!]}${BUCKET_NAMES[raw[2]!]}`
  }
  return label.replace(/^基础(atk|attackSpeed|attackInterval)$/, (_, key: string) => `基础${STAT_NAMES[key]}`)
}

function stepValue({ op, value }: DerivationStep) {
  switch (op) {
    case 'add': return (value >= 0 ? '+' : '') + number.format(value)
    case 'pct': return percent.format(value)
    case 'mul': return '×' + number.format(value)
    case 'set': return '= ' + number.format(value)
    default: return number.format(value)
  }
}

function Steps({ title, steps, total }: { title: string; steps: DerivationStep[]; total: string }) {
  return (
    <table className="steps">
      <caption>{title}</caption>
      <tbody>
        {steps.map((step, index) => (
          <tr key={index} data-op={step.op}>
            <th scope="row" title={step.source}>{prettyLabel(step)}</th>
            <td>{stepValue(step)}</td>
          </tr>
        ))}
        <tr className="steps-total"><th scope="row">最终</th><td>{total}</td></tr>
      </tbody>
    </table>
  )
}

function PhaseColumn({ title, phase }: { title: string; phase: PhaseResult }) {
  const parts = phase.components.filter((c) => c.countsTowardDps || c.dps > 0)
  const elemental = phase.components.filter((c) => !c.countsTowardDps && c.damageType === 'elemental')
  return (
    <section className="phase-column" aria-label={title}>
      <h3>{title}</h3>
      <Steps title="攻击力" steps={phase.stats.derivation.atk} total={formatInteger(phase.stats.atk)} />
      <Steps title="攻击间隔（游戏逻辑秒）" steps={phase.stats.derivation.attackInterval}
        total={number.format(phase.stats.attackInterval)} />
      <table className="parts">
        <caption>伤害分项</caption>
        <thead><tr><th scope="col">分项</th><th scope="col">类型</th><th scope="col">单次</th><th scope="col">次/秒</th><th scope="col">DPS</th></tr></thead>
        <tbody>
          {[...parts, ...elemental].map((part, index) => (
            <tr key={`${part.source}-${index}`} data-counted={part.countsTowardDps}>
              <th scope="row" title={part.source}>{part.label}</th>
              <td>{TYPE_LABEL[part.damageType] ?? part.damageType}{part.countsTowardDps ? '' : '损伤'}</td>
              <td>{formatInteger(part.perHit)}</td>
              <td>{number.format(part.hitsPerSec)}</td>
              <td>{part.countsTowardDps ? formatInteger(part.dps) : '—'}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><th scope="row" colSpan={4}>分项合计（开技时快照）</th>
          <td>{formatInteger(parts.reduce((sum, c) => sum + (c.countsTowardDps ? c.dps : 0), 0))}</td></tr></tfoot>
      </table>
    </section>
  )
}

function Notes({ title, items, kind }: { title: string; items: string[]; kind: 'warn' | 'plain' }) {
  if (!items.length) return null
  return (
    <div className="note-group">
      <h3>{title}</h3>
      <ul data-kind={kind}>{items.map((item) => <li key={item}>{item.replace(/^近似：/, '')}</li>)}</ul>
    </div>
  )
}

export function Derivation({ result, speed }: { result: CalcResult; speed: number }) {
  return (
    <details className="result-section derivation">
      <summary>
        <h2>计算过程</h2>
        <span className="secondary">攻击力乘区、伤害分项、假设与近似说明</span>
      </summary>
      <p className="secondary derivation-scope">
        {speed === 1 ? '按游戏逻辑时间（1 倍速）。'
          : `按现实时间（${speed} 倍速）：次/秒与 DPS 已 ×${speed}；攻击力、单次伤害不变，攻击间隔为游戏逻辑秒。`}
      </p>
      <div className="phase-columns">
        <PhaseColumn title="非技能期" phase={result.normal} />
        {result.skill && <PhaseColumn title="技能期" phase={result.skill} />}
      </div>
      {result.elemental && <p className="secondary">元素损伤 {formatInteger(result.elemental.perSec)}/秒（不计入 DPS）：{result.elemental.note}</p>}
      <Notes title="假设" items={result.assumptions ?? []} kind="warn" />
      <Notes title="近似说明" items={result.notes} kind="warn" />
      <Notes title="注意事项" items={result.caveats} kind="plain" />
    </details>
  )
}
