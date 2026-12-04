import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { type CompareFile } from '../state/compare-file'
import { makeOperatorConfig, mlynarExample, selectComparison } from './configs'
import { buildReport, renderReport } from './report'

function reportResult(buildFile: () => CompareFile): CallToolResult {
  try {
    const report = buildReport(buildFile())
    const png = renderReport(report)
    return {
      content: [{ type: 'text', text: report.text }, { type: 'image', mimeType: 'image/png', data: png.toString('base64') }],
      structuredContent: {
        seconds: report.window,
        rows: report.rows.map(({ name, config, calculation, metrics, detail, accuracy, notes }) => ({
          name, config, metrics, detail, accuracy, notes, casts: calculation.timeline?.casts ?? [],
          normal: calculation.result.normal, skill: calculation.result.skill,
        })),
      },
    }
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : '计算失败' }] }
  }
}

const names = mlynarExample.items.map(({ name }) => name).join('、')
const stacks = z.number().int().min(0).max(999)
const text = z.string().trim().min(1).max(100)
const readOnly = { readOnlyHint: true, openWorldHint: false }

export function createCalculatorMcp() {
  const server = new McpServer({ name: 'stronghold-dps', version: '1.0.0' })
  server.registerTool('compare', {
    description: `对比 2–6 套卫戍协议配置，返回逐项数据与 PNG 曲线。现有预设：${names}。在 presets 中按所需顺序提供名称，或在 file 中提供网页导出的 JSON 对象。`,
    annotations: readOnly,
    inputSchema: { presets: z.array(text).min(2).max(6).optional(), file: z.record(z.string(), z.unknown()).optional() },
  }, ({ presets, file }) => reportResult(() => selectComparison(presets, file)))

  server.registerTool('calculate', {
    description: '计算卫戍协议单个干员的 DPS、伤害分项、技能周期和 PNG 曲线。bonds 用盟约名做键、层数做数字值，例如 {"维多利亚":100,"奥术":200,"精准":200,"灵巧":100}。精确人数可传 {stacks,activeChars}。默认精锐、干员默认技能、无装备、测试木桩、联合模拟终极、现实 2 倍速、180 秒。只传用户实际指定的选项。',
    annotations: readOnly,
    inputSchema: {
      operator: text, bonds: z.record(text, z.union([stacks, z.object({ stacks, activeChars: z.number().int().min(0).max(60).optional() })])).optional(),
      skill: z.number().int().min(1).max(3).optional(), tier: z.enum(['a', 'b']).optional(), equipment: z.array(text).max(6).optional(),
      boss: text.optional(), modeId: text.optional(), seconds: z.number().int().min(1).max(600).optional(), speed: z.union([z.literal(1), z.literal(2)]).optional(),
    },
  }, (request) => reportResult(() => {
    const config = makeOperatorConfig(request)
    return { format: 'stronghold-calc/compare', version: 1, items: [{ config }], view: config }
  }))
  return server
}
