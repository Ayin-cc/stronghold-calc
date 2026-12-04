import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { enginePatch, engineStamp, engineSubmodule, patchFingerprint, preparedEngine, projectRoot } from './engine-paths.mjs'

const files = [
  '.gitignore', 'LICENSE', 'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts',
  'docs/data-report.md', 'docs/engine-coverage.md', 'src/data/generated', 'src/engine', 'tools',
  'src/ui/lib/bondTiers.ts', 'src/ui/lib/bondTiers.test.ts', 'src/ui/lib/headline.ts',
  'src/ui/lib/richtext.ts', 'src/ui/lib/template.ts',
]

function git(cwd, args, input) {
  return execFileSync('git', args, { cwd, input })
}

function prepare() {
  if (!existsSync(join(engineSubmodule, '.git'))) {
    throw new Error('引擎子模块未初始化，请先运行 git submodule update --init --recursive')
  }
  const base = /^# Base: ([a-f0-9]{40})\r?\n/.exec(readFileSync(enginePatch, 'utf8'))?.[1]
  const head = git(engineSubmodule, ['rev-parse', 'HEAD']).toString().trim()
  if (base !== head) throw new Error(`引擎子模块应检出 ${base}，当前为 ${head}`)

  const key = patchFingerprint()
  const stamp = join(preparedEngine, engineStamp)
  if (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === key) return

  git(engineSubmodule, ['diff', '--cached', '--quiet', 'HEAD', '--'])
  const cache = dirname(preparedEngine)
  mkdirSync(cache, { recursive: true })
  const next = mkdtempSync(join(cache, 'stronghold-engine-next-'))
  const prefix = next.replaceAll('\\', '/') + '/'
  const tracked = git(engineSubmodule, ['ls-files', '-z', '--', ...files])
  git(engineSubmodule, ['-c', 'core.autocrlf=false', 'checkout-index', `--prefix=${prefix}`, '-z', '--stdin'], tracked)
  const folder = relative(projectRoot, next).replaceAll('\\', '/')
  git(projectRoot, ['apply', '--whitespace=nowarn', `--directory=${folder}`, enginePatch])

  const assets = join(preparedEngine, 'public/assets')
  if (existsSync(assets)) cpSync(assets, join(next, 'public/assets'), { recursive: true })
  writeFileSync(join(next, engineStamp), key + '\n')

  const previous = existsSync(preparedEngine) ? mkdtempSync(join(cache, 'stronghold-engine-previous-')) : undefined
  const backup = previous && join(previous, 'snapshot')
  if (backup) renameSync(preparedEngine, backup)
  try {
    renameSync(next, preparedEngine)
  } catch (error) {
    if (backup) renameSync(backup, preparedEngine)
    throw error
  }
}

prepare()
console.log('引擎已准备到 .cache/stronghold-engine')
