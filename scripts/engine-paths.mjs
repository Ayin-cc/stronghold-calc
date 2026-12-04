import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const projectRoot = fileURLToPath(new URL('../', import.meta.url))
export const engineSubmodule = join(projectRoot, 'vendor/stronghold-dps-calculator')
export const enginePatch = join(projectRoot, 'patches/stronghold-engine.patch')
export const preparedEngine = join(projectRoot, '.cache/stronghold-engine')
export const engineStamp = '.patch-sha256'

export function patchFingerprint() {
  return createHash('sha256').update(readFileSync(enginePatch)).digest('hex')
}

export function resolveEngine() {
  const override = process.env.ENGINE_ROOT
  const engineRoot = override ? resolve(projectRoot, override) : preparedEngine
  const stamp = join(preparedEngine, engineStamp)
  if (!override && (!existsSync(stamp) || readFileSync(stamp, 'utf8').trim() !== patchFingerprint())) {
    throw new Error('请先运行 git submodule update --init --recursive 和 npm run engine:prepare')
  }
  const engineAliases = {
    '@engine': join(engineRoot, 'src/engine'),
    '@engine-ui': join(engineRoot, 'src/ui/lib'),
    '@gamedata': join(engineRoot, 'src/data/generated'),
  }
  return { engineRoot, engineAliases }
}
