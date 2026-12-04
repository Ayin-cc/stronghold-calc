/// <reference lib="webworker" />

import { runCalculation } from './sample'
import type { WorkerRequest, WorkerResponse } from './types'

const worker = self as DedicatedWorkerGlobalScope

worker.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  const { id } = data
  let response: WorkerResponse
  try {
    const value = 'batch' in data
      ? data.batch.map((job) => runCalculation(job.input, job.options))
      : runCalculation(data.input, data.options)
    response = { id, type: 'success', value }
  } catch (error) {
    response = { id, type: 'error', message: error instanceof Error ? error.message : String(error) }
  }
  worker.postMessage(response)
}
