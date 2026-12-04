import { defaultConfig, isRecord, normalizeConfig, type Config } from './config'

const VERSION = 'v1'
const keys = {
  charId: 'c',
  tier: 't',
  skillId: 's',
  uniEquipId: 'u',
  cultivation: 'l',
  potential: 'p',
  flatAtk: 'a',
  flatAttackSpeed: 'q',
  equips: 'e',
  bonds: 'b',
  bossId: 'g',
  modeId: 'm',
  bossMechanics: 'h',
  operatorOptions: 'o',
  durationSec: 'd',
  diyShopLevel: 'y',
  moduleChoices: 'u2',
  bossMechanicsById: 'h2',
  fieldHammers: 'f',
  scenario: 'x',
  toKill: 'k',
  speed: 'v',
} satisfies Record<keyof Config, string>
const fields = Object.keys(keys) as (keyof Config)[]
const defaults: Config = defaultConfig

export function encodeConfig(config: Config): string {
  const diff = Object.fromEntries(fields
    .filter((field) => JSON.stringify(config[field]) !== JSON.stringify(defaults[field]))
    .map((field) => [keys[field], config[field]]))
  const bytes = new TextEncoder().encode(JSON.stringify(diff))
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')
  const payload = btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  return `#${VERSION}.${payload}`
}

export function decodeConfig(hash: string): Config | null {
  const match = /^#(v\d+)\.([A-Za-z0-9_-]+)$/.exec(hash)
  if (!match || match[1] !== VERSION) return null
  try {
    const binary = atob(match[2].replaceAll('-', '+').replaceAll('_', '/'))
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    const diff: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    if (!isRecord(diff)) return null

    const config = Object.fromEntries(fields
      .filter((field) => Object.hasOwn(diff, keys[field]))
      .map((field) => [field, diff[keys[field]]]))
    return normalizeConfig(config)
  } catch {
    return null
  }
}
