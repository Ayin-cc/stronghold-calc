import { useEffect, useMemo, useRef, useState } from 'react'
import { calculationInput } from '../state/config'
import { comparableKey, withView, type Pin } from '../state/compare'
import { runBatch } from './client'
import type { CalcJob, Calculation } from './types'

interface View { window: number; speed: number }

const configKeys = new WeakMap<Pin['config'], string>()
/** 缓存键含配置本身：选中项被编辑后旧结果自然失效。 */
function keyOf(pin: Pin, view: View) {
  let config = configKeys.get(pin.config)
  if (config === undefined) configKeys.set(pin.config, config = comparableKey(pin.config))
  return `${pin.id}|${config}|${view.window}|${view.speed}`
}

/** 对比项按当前视图（窗口、倍速）计算的输入；窗口可能是“到击杀”得出的非整数秒，绕过配置的整数窗口。 */
export function comparisonJob(pin: Pin, view: View): CalcJob {
  const speed = view.speed === 1 ? 1 : 2
  const input = calculationInput(withView(pin.config, { durationSec: 60, toKill: undefined, speed: speed === 1 ? 1 : undefined }))
  return { input: { ...input, durationSec: view.window * speed }, options: { speed } }
}

/**
 * 钉住项的计算结果（按 pin.id），与当前视图对齐。选中项直接复用当前配置的结果并写入缓存，
 * 这样切换到别的项后，刚离开的那一项无需重算。
 */
export function useComparisons(pins: Pin[], selected: Pin | undefined, calculation: Calculation | undefined, pending: boolean) {
  const [cache, setCache] = useState<Record<string, Calculation>>({})
  const [failed, setFailed] = useState<Record<string, string>>({})
  const pinIds = useRef<string[]>([])
  // 仍在用的“项|配置”前缀；编辑过的旧配置结果在下次写缓存时丢弃。
  pinIds.current = pins.map((pin) => keyOf(pin, { window: 0, speed: 0 }).split('|').slice(0, 2).join('|'))
  const view = calculation && { window: calculation.window, speed: calculation.speed }

  // 选中项的结果是最新的（非 pending）时放入缓存。
  useEffect(() => {
    if (!selected || !calculation || pending) return
    const key = keyOf(selected, { window: calculation.window, speed: calculation.speed })
    setCache((prev) => prev[key] === calculation ? prev : { ...prev, [key]: calculation })
  }, [selected, calculation, pending])

  const missing = view ? pins.filter((pin) => pin.id !== selected?.id && !cache[keyOf(pin, view)] && !failed[keyOf(pin, view)]) : []
  const missingKey = view ? missing.map((pin) => keyOf(pin, view)).join(',') : ''

  useEffect(() => {
    if (!view || !missing.length) return
    const controller = new AbortController()
    const keys = missing.map((pin) => keyOf(pin, view))
    const timer = window.setTimeout(() => {
      runBatch(missing.map((pin) => comparisonJob(pin, view)), { signal: controller.signal }).then(
        (results) => {
          if (controller.signal.aborted) return
          setCache((prev) => {
            // 只保留仍在用的钉住项，避免缓存无限增长。
            const live = new Set(pinIds.current)
            const next = Object.fromEntries(Object.entries(prev).filter(([key]) => live.has(key.split('|').slice(0, 2).join('|'))))
            keys.forEach((key, index) => { next[key] = results[index]! })
            return next
          })
        },
        (error: unknown) => {
          if (controller.signal.aborted) return
          const message = error instanceof Error ? error.message : '计算失败'
          setFailed((prev) => ({ ...prev, ...Object.fromEntries(keys.map((key) => [key, message])) }))
        },
      )
    }, 150)
    return () => { window.clearTimeout(timer); controller.abort() }
    // missingKey 汇总了 pins、视图与缓存状态。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingKey])

  return useMemo(() => {
    const results: Record<string, Calculation | undefined> = {}
    const errors: Record<string, string | undefined> = {}
    if (view) for (const pin of pins) {
      results[pin.id] = cache[keyOf(pin, view)]
      errors[pin.id] = failed[keyOf(pin, view)]
    }
    return { results, errors }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pins, cache, failed, view?.window, view?.speed])
}
