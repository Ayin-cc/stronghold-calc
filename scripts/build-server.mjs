import { copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'vite'
import { projectRoot, resolveEngine } from './engine-paths.mjs'

const { engineAliases } = resolveEngine()

await build({
  configFile: false,
  root: projectRoot,
  resolve: { alias: engineAliases },
  build: { ssr: join(projectRoot, 'src/server/index.ts'), outDir: 'dist-server', target: 'node22', copyPublicDir: false },
})

const licenseName = 'stronghold-dps-calculator.LICENSE.txt'
await copyFile(join(projectRoot, 'public/third-party', licenseName), join(projectRoot, 'dist-server', licenseName))
