import type { CalcResult } from '@engine/types.ts'
import { formatSeconds, type Interval } from '../calc/series'
import { CHART_GRID } from './DamageChart'

export interface Lane {
  id: string
  name: string
  /** 选中项用强调色，其余对比项用调色板颜色。 */
  color?: string
  selected?: boolean
  /** 非选中的对比项弱化显示。 */
  muted?: boolean
  result: CalcResult
  intervals: Interval[]
}

/** 块宽度小于该像素比例时不写块内文字（按 800px 轨道估算的百分比）。 */
const LABEL_MIN = 7

const compact = (seconds: number) => `${Number(seconds.toFixed(1))} 秒`

function LaneTrack({ lane, window }: { lane: Lane; window: number }) {
  const { result, intervals } = lane
  const pct = (t: number) => `${(t / window) * 100}%`
  if (!intervals.length) {
    const text = result.lifecycle === 'permanent' && result.skill ? '常驻：技能效果全程生效'
      : result.skill ? '窗口内未开技' : '无技能'
    return <div className="lane-track"><div className="lane-whole" data-kind={result.skill ? 'skill' : 'none'}>{text}</div></div>
  }
  const gaps: Interval[] = []
  let cursor = 0
  for (const { start, end } of intervals) {
    if (start > cursor) gaps.push({ start: cursor, end: start })
    cursor = Math.max(cursor, end)
  }
  if (cursor < window) gaps.push({ start: cursor, end: window })
  const first = intervals[0]!.start
  return (
    <div className="lane-track">
      {gaps.map(({ start, end }) => {
        const width = (end - start) / window * 100
        return (
          <div key={`g${start}`} className="lane-block lane-recover" style={{ left: pct(start), width: `${width}%` }}
            title={`回技力 ${formatSeconds(end - start)}（${compact(start)}–${compact(end)}）`}>
            {width >= LABEL_MIN && <span>回技力 {compact(end - start)}</span>}
          </div>
        )
      })}
      {intervals.map(({ start, end }, index) => {
        const width = (end - start) / window * 100
        return (
          <div key={`s${index}`} className="lane-block lane-skill" style={{ left: pct(start), width: `max(2px, ${width}%)` }}
            title={`第 ${index + 1} 次技能 ${compact(start)}–${compact(end)}`}>
            {width >= LABEL_MIN && <span>技能 {compact(end - start)}</span>}
          </div>
        )
      })}
      <span className="lane-first" style={{ left: pct(first) }}>初动 {compact(first)}</span>
    </div>
  )
}

export function CycleLanes({ lanes, window }: { lanes: Lane[]; window: number }) {
  return (
    <div className="lanes" style={{ '--lane-inset-left': `${CHART_GRID.left}px`, '--lane-inset-right': `${CHART_GRID.right}px` } as React.CSSProperties}>
      {lanes.map((lane) => (
        <div className="lane" key={lane.id} data-selected={lane.selected} data-muted={lane.muted}
          style={lane.color ? { '--lane-color': lane.color } as React.CSSProperties : undefined}>
          <span className="lane-name" title={lane.name}>{lane.name}
            {lane.intervals[0] && <span className="lane-timing">初动 {compact(lane.intervals[0].start)}</span>}
          </span>
          <LaneTrack lane={lane} window={window} />
        </div>
      ))}
      <div className="lane-axis" aria-hidden="true"><span>0</span><span>{window} 秒</span></div>
    </div>
  )
}
