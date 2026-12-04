import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles/workbench.css'
import './styles/configuration.css'
import './styles/results.css'
import './styles/controls.css'
import './styles/compare.css'
import { App } from './App'
import { syncConfig } from './state/store'

const stopSync = syncConfig()
const root = createRoot(document.getElementById('root')!)
root.render(<StrictMode><App /></StrictMode>)

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    stopSync()
    root.unmount()
  })
}
