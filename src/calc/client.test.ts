import { afterEach, expect, it, vi } from 'vitest'
import { defaultConfig } from '../state/config'
import type { Calculation, WorkerRequest, WorkerResponse } from './types'

class TestWorker {
  static instances: TestWorker[] = []
  onmessage?: (event: { data: WorkerResponse }) => void
  onerror?: (event: { message: string; preventDefault: () => void }) => void
  postMessage = vi.fn<(message: WorkerRequest) => void>()
  terminate = vi.fn()

  constructor() {
    TestWorker.instances.push(this)
  }

  respond(id: number, value: Calculation) {
    this.onmessage?.({ data: { id, type: 'success', value } })
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
  TestWorker.instances = []
})

it('连续快速请求只返回最后一次，且复用同一个 Worker', async () => {
  vi.stubGlobal('Worker', TestWorker)
  const { run } = await import('./client')
  const first = expect(run(defaultConfig)).rejects.toMatchObject({ name: 'AbortError' })
  const second = expect(run({ ...defaultConfig, flatAtk: 10 })).rejects.toMatchObject({ name: 'AbortError' })
  const last = run({ ...defaultConfig, flatAtk: 20 })
  const [worker] = TestWorker.instances
  const firstId = worker.postMessage.mock.calls[0][0].id
  const firstResult = { curve: [[0, 0]] } as Calculation
  const lastResult = { curve: [[0, 0], [1, 100]] } as Calculation

  worker.respond(firstId, firstResult)
  const lastRequest = worker.postMessage.mock.calls[1][0]
  expect(lastRequest.id).toBeGreaterThan(firstId)
  expect('input' in lastRequest && lastRequest.input.flatAtk).toBe(20)
  worker.respond(firstId, firstResult)
  worker.respond(lastRequest.id, lastResult)

  await Promise.all([first, second, expect(last).resolves.toBe(lastResult)])
  expect(TestWorker.instances).toHaveLength(1)
  expect(worker.terminate).not.toHaveBeenCalled()
})

it('主动取消保持线程常驻，线程错误后下次请求重建', async () => {
  vi.stubGlobal('Worker', TestWorker)
  const { run } = await import('./client')
  const controller = new AbortController()
  const canceled = expect(run(defaultConfig, { signal: controller.signal })).rejects.toBe('aborted')
  const [worker] = TestWorker.instances
  controller.abort('aborted')
  await canceled
  expect(worker.terminate).not.toHaveBeenCalled()

  const failed = expect(run(defaultConfig)).rejects.toThrow('broken')
  worker.onerror?.({ message: 'broken', preventDefault() {} })
  await failed
  expect(worker.terminate).toHaveBeenCalledOnce()

  const retry = run(defaultConfig)
  const replacement = TestWorker.instances[1]
  const result = { curve: [[0, 0]] } as Calculation
  replacement.respond(replacement.postMessage.mock.calls[0][0].id, result)
  await expect(retry).resolves.toBe(result)
})

it('对比批量计算使用独立 Worker，不会取消当前配置的计算', async () => {
  vi.stubGlobal('Worker', TestWorker)
  const { run, runBatch } = await import('./client')
  const single = run(defaultConfig)
  const batch = runBatch([{ input: defaultConfig }, { input: { ...defaultConfig, flatAtk: 5 } }])
  expect(TestWorker.instances).toHaveLength(2)
  const [main, compare] = TestWorker.instances
  const request = compare.postMessage.mock.calls[0][0]
  expect('batch' in request && request.batch).toHaveLength(2)
  const results = [{ curve: [] }, { curve: [] }] as unknown as Calculation[]
  compare.onmessage?.({ data: { id: request.id, type: 'success', value: results } })
  const one = { curve: [[0, 0]] } as Calculation
  main.respond(main.postMessage.mock.calls[0][0].id, one)
  await expect(batch).resolves.toBe(results)
  await expect(single).resolves.toBe(one)
})
