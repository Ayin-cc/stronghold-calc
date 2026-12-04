import type { CalcInput, CalcJob, Calculation, RunOptions, WorkerRequest, WorkerResponse } from './types'

type Payload = CalcJob | { batch: CalcJob[] }

interface Pending {
  message: WorkerRequest
  finish: (response: WorkerResponse | Error) => void
  cancel: () => void
}

let nextId = 0

/**
 * 一个常驻 Worker：只保留最新一次请求（旧请求以 AbortError 拒绝，不终止线程）；
 * 线程出错时下次请求重建。当前配置与对比项各用一个，互不取消。
 */
function createRunner() {
  let worker: Worker | undefined
  let inFlight: number | undefined
  let latest: Pending | undefined

  function dispatch() {
    if (!latest || inFlight !== undefined) return
    try {
      worker ??= createWorker()
      worker.postMessage(latest.message)
      inFlight = latest.message.id
    } catch (error) {
      latest.finish(error instanceof Error ? error : new Error(String(error)))
    }
  }

  function createWorker() {
    const instance = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })

    instance.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      if (worker !== instance || data.id !== inFlight) return
      inFlight = undefined
      if (latest?.message.id === data.id) latest.finish(data)
      dispatch()
    }

    function fail(message: string) {
      if (worker !== instance) return
      instance.terminate()
      worker = undefined
      inFlight = undefined
      latest?.finish(new Error(message))
    }

    instance.onerror = (event) => {
      event.preventDefault()
      fail(event.message || '计算线程运行失败')
    }
    instance.onmessageerror = () => fail('无法读取计算结果')
    return instance
  }

  return function send<T>(payload: Payload, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason)
    latest?.cancel()

    return new Promise<T>((resolve, reject) => {
      const message = { id: ++nextId, ...payload } as WorkerRequest

      function clear() {
        latest = undefined
        signal?.removeEventListener('abort', cancel)
      }

      function cancel() {
        clear()
        reject(signal?.reason ?? new DOMException('计算已取消', 'AbortError'))
      }

      function finish(response: WorkerResponse | Error) {
        clear()
        if (response instanceof Error) reject(response)
        else if (response.type === 'success') resolve(response.value as T)
        else reject(new Error(response.message))
      }

      latest = { message, cancel, finish }
      signal?.addEventListener('abort', cancel, { once: true })
      dispatch()
    })
  }
}

const current = createRunner()
const comparisons = createRunner()

export function run(input: CalcInput, { signal, ...options }: { signal?: AbortSignal } & RunOptions = {}): Promise<Calculation> {
  return current<Calculation>({ input, options }, signal)
}

/** 一次算一批对比项；新一批会取消尚未开始的旧批。 */
export function runBatch(jobs: CalcJob[], { signal }: { signal?: AbortSignal } = {}): Promise<Calculation[]> {
  return comparisons<Calculation[]>({ batch: jobs }, signal)
}
