import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const projectRoot = fileURLToPath(new URL('../', import.meta.url))
export const engineDir = join(projectRoot, 'engine')

export function resolveEngine() {
  const override = process.env.ENGINE_ROOT
  const engineRoot = override ? resolve(projectRoot, override) : engineDir
  const engineAliases = {
    '@engine': join(engineRoot, 'src/engine'),
    '@engine-ui': join(engineRoot, 'src/ui/lib'),
    '@gamedata': join(engineRoot, 'src/data/generated'),
  }
  return { engineRoot, engineAliases }
}
