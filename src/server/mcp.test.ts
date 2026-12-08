import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { decodeConfig } from '../state/codec'
import { referenceImage } from './icons'
import { createCalculatorMcp } from './mcp'

type Part = { type: string; text?: string; mimeType?: string; data?: string }
let client: Client
const call = async (name: string, args: Record<string, unknown>) => {
  const result = await client.callTool({ name, arguments: args }) as CallToolResult
  return { ...result, parts: result.content as Part[], text: (result.content as Part[]).filter((p) => p.type === 'text').map((p) => p.text).join('\n') }
}
const images = (parts: Part[]) => parts.filter((part) => part.type === 'image' && part.mimeType === 'image/png')

beforeAll(async () => {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await createCalculatorMcp({ siteUrl: 'http://127.0.0.1:9999/' }).connect(serverSide)
  client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(clientSide)
})

const hasReference = (() => { try { referenceImage('bonds'); return true } catch { return false } })()

describe('MCP', () => {
  it('列出工具与截图导入提示', async () => {
    expect((await client.listTools()).tools.map((tool) => tool.name).sort()).toEqual(['calculate', 'compare', 'icon_reference', 'import_loadout'])
    const prompt = await client.getPrompt({ name: 'screenshot_import', arguments: {} })
    expect(JSON.stringify(prompt.messages)).toContain('icon_reference')
  })

  it('compare 一次传入多套配置：对比表图片与曲线都包含每一项', async () => {
    const result = await call('compare', { configs: [
      { operator: '玛恩纳', bonds: { 卡西米尔: 200 }, name: '玛恩纳' },
      { operator: '玛恩纳', bonds: { 卡西米尔: 200 }, transfer: '突袭', name: '转职突袭' },
      { operator: '逻各斯', bonds: { 奥术: 200 } },
    ], selected: 2, seconds: 60 })
    expect(result.isError).toBeFalsy()
    expect(images(result.parts)).toHaveLength(2)
    const rows = (result.structuredContent as { rows: { name: string; config: { equips: string[] } }[] }).rows
    expect(rows.map((row) => row.name)).toEqual(['玛恩纳', '转职突袭', '逻各斯 S3 · 精锐'])
    expect(rows[1]!.config.equips).toHaveLength(2)
    expect(result.text).toContain('60 秒')
  })

  it('触发限伤时文字、结构化结果都说明', async () => {
    const result = await call('calculate', { operator: '锏', skill: 3, bonds: { 卡西米尔: 999, 谢拉格: 999, 莱塔尼亚: 999 } })
    expect(result.text).toMatch(/⚠ 触发限伤/)
    expect((result.structuredContent as { rows: { hitLimit?: string }[] }).rows[0]!.hitLimit).toMatch(/^【限伤】/)
    const free = await call('calculate', { operator: '锏', skill: 3, bonds: { 卡西米尔: 999, 谢拉格: 999, 莱塔尼亚: 999 }, hitLimit: false })
    expect(free.text).not.toContain('限伤')
  })

  it('import_loadout 返回匹配表与可打开的配置链接', async () => {
    const result = await call('import_loadout', { bonds: [{ name: '萨尔供', stacks: 120, tier: 1 }, { name: '???', stacks: 3 }], equipment: [{ name: '变形同构体' }], transfer: '突袭' })
    expect(result.isError).toBeFalsy()
    expect(result.text).toContain('按同音匹配')
    expect(result.text).toContain('未识别')
    const link = (result.structuredContent as { link: string }).link
    expect(link.startsWith('http://127.0.0.1:9999/#v1.')).toBe(true)
    const config = decodeConfig(link.slice(link.indexOf('#')))!
    expect(config.bonds).toContainEqual({ bondId: 'sargonShip', stacks: 120, activeChars: 3 })
    expect(config.equips).toHaveLength(2)
    const merged = await call('import_loadout', { base: link, bonds: [{ name: '灵巧', stacks: 10 }], operator: '玛恩纳' })
    expect(images(merged.parts)).toHaveLength(1)
    const structured = merged.structuredContent as { matches: { input: string }[]; rows: { name: string }[] }
    expect(structured.matches.map((row) => row.input)).toEqual(['灵巧'])
    expect(structured.rows).toHaveLength(1)
    const next = decodeConfig((merged.structuredContent as { link: string }).link.split('9999/')[1]!)!
    expect(next.charId).toBe('char_4064_mlynar')
    expect(next.bonds.map((bond) => bond.bondId)).toEqual(expect.arrayContaining(['sargonShip', 'raidShip', 'skillfulShip']))
  })

  it.skipIf(!hasReference)('icon_reference 返回带名称的对照图', async () => {
    const result = await call('icon_reference', {})
    expect(images(result.parts)).toHaveLength(2)
    expect(result.text).toContain('奥术')
  })
})
