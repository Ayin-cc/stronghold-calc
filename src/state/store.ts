import { create } from 'zustand'
import { decodeConfig, encodeConfig } from './codec'
import { reconcileActive, usePinStore } from './compare'
import { defaultConfig, normalizeConfig, reviseConfig, type Config } from './config'

const STORAGE_KEY = 'stronghold-calc:config'

interface ConfigState {
  config: Config
  /** 用户编辑：同时修改当前选中的对比项。 */
  updateConfig: (patch: Partial<Config>) => void
  /** 整体替换（载入对比项，调用方先选中该项）。 */
  replaceConfig: (config: Config) => void
}

export const useConfigStore = create<ConfigState>((set) => ({
  config: normalizeConfig(defaultConfig),
  updateConfig: (patch) => {
    const config = reviseConfig(useConfigStore.getState().config, patch)
    set({ config })
    const { activeId, update } = usePinStore.getState()
    if (activeId) update(activeId, config)
  },
  replaceConfig: (config) => set({ config: normalizeConfig(config) }),
}))

export function syncConfig() {
  function readStorage() {
    try {
      return decodeConfig(localStorage.getItem(STORAGE_KEY) ?? '')
    } catch {
      return null
    }
  }

  function writeStorage(hash: string) {
    try {
      localStorage.setItem(STORAGE_KEY, hash)
    } catch {
      // The shareable URL still works when browser storage is disabled.
    }
  }

  function restoreConfig(config: Config) {
    const hash = encodeConfig(config)
    if (hash !== location.hash) history.replaceState(history.state, '', hash)
    useConfigStore.setState({ config })
    writeStorage(hash)
    reconcileActive(config)
  }

  restoreConfig(decodeConfig(location.hash) ?? readStorage() ?? normalizeConfig(defaultConfig))
  const unsubscribe = useConfigStore.subscribe(({ config }) => {
    const hash = encodeConfig(config)
    if (hash !== location.hash) history.pushState(history.state, '', hash)
    writeStorage(hash)
  })

  const onHashChange = () => restoreConfig(decodeConfig(location.hash) ?? normalizeConfig(defaultConfig))
  window.addEventListener('hashchange', onHashChange)
  return () => {
    unsubscribe()
    window.removeEventListener('hashchange', onHashChange)
  }
}
