import { init, use } from 'echarts/core'
import { LineChart, type LineSeriesOption } from 'echarts/charts'
import { GridComponent, LegendComponent, TitleComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { Resvg } from '@resvg/resvg-js'
import { runCalculation, resolveWindow } from '../calc/sample'
import { formatInteger, formatSeconds, formatWan, movingDps } from '../calc/series'
import { bondById, bossById, equipById, modeById, modeLabel, operatorById, skills } from '../data'
import { memberBondIds } from '../state/bonds'
import { defaultPinName, METRICS, metricValue, withView } from '../state/compare'
import type { CompareFile } from '../state/compare-file'
import { calculationInput, speedOf, type Config } from '../state/config'

use([GridComponent, LegendComponent, TitleComponent, LineChart, SVGRenderer])

function describeConfig(config: Config) {
  const gear = config.equips.map((id) => {
    const gear = equipById.get(id)!
    return `${gear.name}${gear.tier === 'b' ? '（进阶）' : ''}`
  })
  const bonds = calculationInput(config).bonds.map((bond) => `${bondById.get(bond.bondId)!.name} ${bond.stacks} 层/${bond.activeChars} 人`)
  const skill = skills[config.skillId]?.name
  return `${defaultPinName(config)}${skill ? ` ${skill}` : ''} · ${bossById.get(config.bossId)!.name} · ${modeLabel(modeById.get(config.modeId)!)}\n装备：${gear.join('、') || '无'}。盟约：${bonds.join('、') || '无'}。${config.scenario?.allyDefeatEverySec ? `每 ${config.scenario.allyDefeatEverySec} 秒倒地一人。` : ''}`
}

function loadoutNotes(config: Config) {
  const members = memberBondIds(operatorById.get(config.charId)!, config.equips)
  const active = (id: string) => config.bonds.some((bond) => bond.bondId === id && bond.activeChars >= bondById.get(id)!.activeCount)
  return [
    ...(active('victoriaShip') && members.includes('victoriaShip') && !config.equips.length ? ['维多利亚增伤需要携带装备。'] : []),
    ...(active('arcaneShip') && !members.includes('arcaneShip') ? ['未取得奥术成员身份，按阵容档位计算全场减抗，无成员附加法伤。'] : []),
  ]
}

export function buildReport(file: CompareFile) {
  const select = file.activeIndex ?? 0
  const { speed, durationSec, toKill } = file.view
  const realSpeed = speedOf(file.view)
  const configs = file.items.map(({ config }) => withView(config, { durationSec, speed }))
  const inputs = configs.map(calculationInput)
  const window = resolveWindow(inputs[select]!, { toKill, speed: realSpeed })
  const rows = file.items.map((item, index) => {
    const config = configs[index]!
    const calculation = runCalculation({ ...inputs[index]!, durationSec: window * realSpeed }, { speed: realSpeed })
    const { result } = calculation
    const metrics = Object.fromEntries(METRICS.map(({ key }) => [key, metricValue(calculation, key) ?? null]))
    return {
      name: item.name ?? defaultPinName(config), config, calculation, metrics, detail: describeConfig(config),
      accuracy: result.accuracy, notes: [...new Set([...loadoutNotes(config), ...(result.assumptions ?? []), ...result.notes])],
    }
  })
  const time = `${window} 秒 · ${realSpeed === 2 ? '现实 2×' : '逻辑 1×'}`
  const title = rows.length > 1 ? '卫戍协议 · DPS 对比' : `${rows[0]!.name} · DPS 时间轴`
  const table = ['配置｜循环均伤/秒｜技能/秒｜非技能/秒｜窗口总伤｜击杀', ...rows.map((row) => [row.name,
    ...(['avg', 'skill', 'normal', 'total'] as const).map((key) => row.metrics[key] === null ? '—' : formatInteger(row.metrics[key])),
    row.metrics.kill === null ? '不可击杀' : formatSeconds(row.metrics.kill),
  ].join('｜'))].join('\n')
  const details = rows.map((row) => {
    const timings = METRICS.filter(({ key }) => key === 'first' || key === 'recover' || key === 'duration')
      .flatMap(({ key, label }) => row.metrics[key] === null ? [] : [`${label} ${formatSeconds(row.metrics[key])}`])
    const { skill, normal, timeline } = row.calculation.result
    const components = rows.length === 1 ? (skill ?? normal).components.filter((item) => item.countsTowardDps)
      .map((item) => `${item.label} ${formatInteger(item.perHit)}/次`).join('、') : ''
    return [`${row.name}${row.accuracy === 'approx' ? '（近似）' : ''}：${row.detail}`,
      [...timings, `窗口内开技 ${timeline?.casts.length ?? 0} 次`].join(' · '),
      components && `伤害分项（阶段快照）：${components}`,
      ...row.notes.slice(0, rows.length > 1 ? 2 : 5),
    ].filter(Boolean).join('\n')
  }).join('\n\n')
  return { title, time, window, rows, text: `${title}（${time}）\n${table}\n\n${details}` }
}

const palette = ['#41dbb2', '#8f9dff', '#f2c94c', '#f78c9d', '#5ec4ff', '#c084fc']
const font = process.platform === 'win32' ? 'Microsoft YaHei' : 'Noto Sans CJK SC'

export function renderReport(report: ReturnType<typeof buildReport>) {
  const chart = init(null, undefined, { renderer: 'svg', ssr: true, width: 1040, height: 725 })
  const xAxis = { type: 'value' as const, min: 0, max: report.window, name: '秒', nameGap: 8,
    axisLabel: { color: '#b5bcc9', fontSize: 15 }, axisLine: { lineStyle: { color: '#536479' } } }
  const yAxis = { type: 'value' as const, min: 0, axisLabel: { formatter: formatWan, color: '#b5bcc9', fontSize: 15 },
    splitLine: { lineStyle: { color: '#29394d' } } }
  const labels = report.rows.map((row, index) => `${index + 1} ${Array.from(row.name).slice(0, 18).join('')}`)
  try {
    chart.setOption({
      animation: false, backgroundColor: '#101923', textStyle: { fontFamily: font }, color: palette,
      title: [
        { text: report.title, subtext: report.time, left: 30, top: 17, textStyle: { color: '#edf5f8', fontSize: 25 }, subtextStyle: { color: '#b5bcc9', fontSize: 16 } },
        { text: '累计伤害', left: 30, top: 107, textStyle: { color: '#edf5f8', fontSize: 19 } },
        { text: '10 秒滑动平均 DPS', left: 30, top: 409, textStyle: { color: '#edf5f8', fontSize: 19 } },
      ],
      legend: { data: labels, left: 30, right: 24, top: 76, textStyle: { color: '#edf5f8', fontSize: 16 }, itemGap: 22 },
      grid: [{ left: 95, right: 54, top: 153, height: 222 }, { left: 95, right: 54, top: 455, height: 222 }],
      xAxis: [xAxis, { ...xAxis, gridIndex: 1 }], yAxis: [yAxis, { ...yAxis, gridIndex: 1 }],
      series: report.rows.flatMap(({ calculation }, index): LineSeriesOption[] =>
        [calculation.curve, movingDps(calculation.curve)].map((data, pane) => ({
          type: 'line', name: labels[index], xAxisIndex: pane, yAxisIndex: pane, data, showSymbol: false,
          lineStyle: { width: 2.5, color: palette[index] }, itemStyle: { color: palette[index] },
        }))),
    })
    return new Resvg(chart.renderToSVGString(), { font: { defaultFontFamily: font } }).render().asPng()
  } finally {
    chart.dispose()
  }
}
