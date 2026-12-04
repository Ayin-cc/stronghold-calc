import type { CalcInput, CalcResult } from '@engine/types.ts'

export type { CalcInput, CalcResult }
export const DEFAULT_DURATION_SEC = 180

export type CurvePoint = [time: number, damage: number]

export interface Calculation {
  result: CalcResult
  curve: CurvePoint[]
  timeline: CalcResult['timeline']
  /** 实际计算的时间窗口（现实秒）；“到击杀”时由击杀用时推出。 */
  window: number
  /** 换算所用倍速；result、curve、timeline 均已换算为现实时间。 */
  speed: number
}

export interface RunOptions {
  /** 窗口取到击杀（多留 5%），无法击杀时退回 600 秒。 */
  toKill?: boolean
  /** 战斗倍速：输入的 durationSec 已是逻辑秒；输出按现实秒（逻辑秒 ÷ 倍速）。缺省 1。 */
  speed?: number
}

export interface CalcJob {
  input: CalcInput
  options?: RunOptions
}

/** 单个请求（当前配置）或一批（对比项）；同一 Worker 内按序处理。 */
export type WorkerRequest = { id: number } & (CalcJob | { batch: CalcJob[] })

export type WorkerResponse = { id: number } & (
  | { type: 'success'; value: Calculation | Calculation[] }
  | { type: 'error'; message: string }
)
