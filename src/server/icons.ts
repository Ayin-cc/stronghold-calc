import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bonds, equips } from '../data'

/** 对照图由 scripts/prepare-icons.mjs 生成：构建后在 dist/assets/reference，开发时在引擎素材目录。 */
const candidates = [
  process.env.REFERENCE_DIR,
  ...['../dist/', '../../dist/'].map((path) => join(fileURLToPath(new URL(path, import.meta.url)), 'assets/reference')),
  ...['../', '../../'].map((path) => join(fileURLToPath(new URL(path, import.meta.url)), 'engine/public/assets/reference')),
].filter((path): path is string => !!path)

export const REFERENCE_FILES = { bonds: 'bonds.png', equipment: 'equipment.png' } as const
export type ReferenceKind = keyof typeof REFERENCE_FILES

export function referenceImage(kind: ReferenceKind): Buffer {
  const dir = candidates.find((path) => existsSync(join(path, REFERENCE_FILES[kind])))
  if (!dir) throw new Error('缺少图标对照图：依次运行 npm --prefix engine ci、npm --prefix engine run assets、npm run icons，再重新构建')
  return readFileSync(join(dir, REFERENCE_FILES[kind]))
}

export function referenceNames(kind: ReferenceKind): string[] {
  return kind === 'bonds' ? bonds.map((bond) => bond.name) : [...new Set(equips.map((equip) => equip.name))]
}
