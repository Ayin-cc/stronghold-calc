import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { encodeConfig } from '../state/codec'
import { MAX_PINS } from '../state/compare'
import { type CompareFile } from '../state/compare-file'
import { defaultConfig, type Config } from '../state/config'
import { configFromLink, makeOperatorConfig, mlynarExample, selectComparison, withOperator } from './configs'
import { referenceImage, referenceNames, type ReferenceKind } from './icons'
import { importLoadout } from './loadout'
import { buildReport, renderReport, renderTable } from './report'

type Content = CallToolResult['content']

function reportContent(file: CompareFile): { content: Content; structuredContent: Record<string, unknown> } {
  const report = buildReport(file)
  const content: Content = [{ type: 'text', text: report.text }]
  if (report.rows.length > 1) content.push({ type: 'image', mimeType: 'image/png', data: renderTable(report).toString('base64') })
  content.push({ type: 'image', mimeType: 'image/png', data: renderReport(report).toString('base64') })
  return {
    content,
    structuredContent: {
      seconds: report.window,
      rows: report.rows.map(({ name, config, calculation, metrics, detail, accuracy, notes, hitLimit }) => ({
        name, config, metrics, detail, accuracy, notes, hitLimit, casts: calculation.timeline?.casts ?? [],
        normal: calculation.result.normal, skill: calculation.result.skill,
      })),
    },
  }
}

function attempt(run: () => CallToolResult): CallToolResult {
  try {
    return run()
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : '计算失败' }] }
  }
}

const single = (config: Config): CompareFile => ({ format: 'stronghold-calc/compare', version: 1, items: [{ config }], view: config })

const names = mlynarExample.items.map(({ name }) => name).join('、')
const stacks = z.number().int().min(0).max(999)
const text = z.string().trim().min(1).max(100)
const link = z.string().trim().min(1).max(4000)
const readOnly = { readOnlyHint: true, openWorldHint: false }
const calcShape = {
  operator: text, bonds: z.record(text, z.union([stacks, z.object({ stacks, activeChars: z.number().int().min(0).max(60).optional() })])).optional(),
  skill: z.number().int().min(1).max(3).optional(), tier: z.enum(['a', 'b']).optional(), equipment: z.array(text).max(6).optional(),
  transfer: text.optional().describe('转职目标盟约，如“突袭”：装备变形同构体与该盟约的转职道具'),
  boss: text.optional(), modeId: text.optional(), seconds: z.number().int().min(1).max(600).optional(), speed: z.union([z.literal(1), z.literal(2)]).optional(),
  hitLimit: z.boolean().optional().describe('false 时不按限伤计算'),
}

const bondEntry = z.object({
  name: text.describe('盟约名；只有图标时按对照图认出的名称'),
  stacks: stacks.optional().describe('图标下方的层数'),
  tier: z.number().int().min(0).max(3).optional().describe('图标上方的罗马数字档位（I=1、II=2）；结算界面没有就不填'),
  activeChars: z.number().int().min(0).max(60).optional().describe('确知在场人数时填写，优先于 tier'),
})
const equipEntry = z.object({
  name: text.describe('装备名；名称后带“+”表示进阶'),
  tier: z.enum(['a', 'b']).optional().describe('a 普通、b 进阶；不确定就不填'),
  effect: z.string().max(300).optional().describe('截图中可见的效果文字，用于区分普通/进阶'),
})

const importGuide = `从游戏截图导入盟约和装备，生成计算器配置。干员不识别，由用户在网页或参数里指定。
1. 调用 icon_reference 取盟约和装备的图标对照图。
2. 盟约：局内准备界面的图标下有名称、层数，上方罗马数字是档位，灰色且 0 层的是未激活，跳过；结算界面只有图标和层数（默认主题配色）；按对照图中与截图主题相同的那一列认图标，盟约栏右侧有 ▶ 时说明还有未显示的盟约，请用户补截图。
3. 装备：结算界面每张干员卡下方两个小图标即该干员的装备，按对照图认；有多张卡时按“第几行第几张”列出各卡装备，问用户导入哪一张，不要猜干员。普通与进阶图标相同，看不出就不填 tier。
4. 没把握的图标或数字不要硬猜：写出前两个候选或标“看不清”，先问用户。
5. 调用 import_loadout 传入结果；用户给了网页链接时放进 base，在其上合并。把返回的匹配表、未识别项和配置链接告诉用户。`

export function createCalculatorMcp(options: { siteUrl?: string } = {}) {
  const siteUrl = options.siteUrl ?? 'http://127.0.0.1:8787/'
  const linkOf = (config: Config) => `${siteUrl.replace(/#.*$/, '')}${encodeConfig(config)}`
  const server = new McpServer({ name: 'stronghold-dps', version: '1.1.0' })

  server.registerTool('compare', {
    description: `对比 2–${MAX_PINS} 套卫戍协议配置，返回对比表图片、逐项数据与叠在一起的 PNG 曲线。要对比多套配置时用本工具一次传入，不要分别调用 calculate（那样每张图只有一个干员）。四选一：configs 每项与 calculate 参数相同；links 网页配置链接（地址栏中带 #v1. 的地址）；presets 预设名称（现有：${names}）；file 网页导出的对比 JSON。selected 为涨跌基准项的序号（从 1 起）。`,
    annotations: readOnly,
    inputSchema: {
      configs: z.array(z.object({ ...calcShape, name: z.string().trim().min(1).max(40).optional() })).min(2).max(MAX_PINS).optional(),
      links: z.array(link).min(2).max(MAX_PINS).optional(), names: z.array(z.string().max(40)).max(MAX_PINS).optional().describe('links 各项的显示名称'),
      presets: z.array(text).min(2).max(MAX_PINS).optional(), file: z.record(z.string(), z.unknown()).optional(),
      selected: z.number().int().min(1).max(MAX_PINS).optional(),
      seconds: z.number().int().min(1).max(600).optional(), toKill: z.boolean().optional().describe('窗口取到选中项击杀为止'),
    },
  }, ({ configs, presets, file, links, names: labels, selected, seconds, toKill }) => attempt(() => {
    if ([configs, links, presets ?? file].filter(Boolean).length > 1) throw new Error('configs、links、presets/file 只能选一种')
    const items = configs ? configs.map(({ name, ...request }) => ({ config: makeOperatorConfig(request), ...(name ? { name } : {}) }))
      : links?.map((value, index) => ({ config: configFromLink(value), ...(labels?.[index] ? { name: labels[index] } : {}) }))
    const compare: CompareFile = items ? { format: 'stronghold-calc/compare', version: 1, items, view: items[0]!.config } : selectComparison(presets, file)
    if (selected !== undefined && selected > compare.items.length) throw new Error(`selected 超出对比项数量 ${compare.items.length}`)
    return reportContent({ ...compare, ...(selected ? { activeIndex: selected - 1 } : {}),
      view: { ...compare.view, ...(seconds ? { durationSec: seconds } : {}), ...(toKill !== undefined ? { toKill } : {}) } })
  }))

  server.registerTool('calculate', {
    description: '计算卫戍协议单个干员的 DPS、伤害分项、技能周期和 PNG 曲线。bonds 用盟约名做键、层数做数字值，例如 {"维多利亚":100,"奥术":200}；精确人数可传 {stacks,activeChars}。transfer 填盟约名即“转职”：自动装备变形同构体与该盟约的转职道具（受装备槽限制）。默认精锐、干员默认技能、无装备、测试木桩、联合模拟终极、现实 2 倍速、180 秒，并按限伤（单次伤害达到 300000 整次作废）计算。只传用户实际指定的选项。',
    annotations: readOnly,
    inputSchema: calcShape,
  }, (request) => attempt(() => {
    const config = makeOperatorConfig(request)
    const result = reportContent(single(config))
    result.content.push({ type: 'text', text: `网页配置：${linkOf(config)}` })
    return result
  }))

  server.registerTool('icon_reference', {
    description: '返回盟约或装备的图标对照图（带名称），用于从游戏截图认出只显示图标的盟约和装备。盟约图每格依次为三种终端主题的配色：卫戍协议终端（默认，绿底黑图案，结算界面也用）、“全能的”可露希尔（蓝底白图案）、乌萨斯齐心团（深灰底白图案）。',
    annotations: readOnly,
    inputSchema: { kind: z.enum(['bonds', 'equipment', 'all']).optional().describe('缺省 all') },
  }, ({ kind = 'all' }) => attempt(() => {
    const kinds: ReferenceKind[] = kind === 'all' ? ['bonds', 'equipment'] : [kind]
    return {
      content: kinds.flatMap((item): Content => [
        { type: 'text', text: `${item === 'bonds' ? '盟约' : '装备'}对照（按图中顺序）：${referenceNames(item).join('、')}` },
        { type: 'image', mimeType: 'image/png', data: referenceImage(item).toString('base64') },
      ]),
    }
  }))

  server.registerTool('import_loadout', {
    description: '把从截图读出的盟约和装备套进计算器配置，返回匹配表、未识别项（附候选）和网页配置链接。名称支持简称、同音和形近字容错；识别不了的不报错。可用 transfer 转职。传 operator 时同时计算。',
    annotations: readOnly,
    inputSchema: {
      bonds: z.array(bondEntry).max(30).optional(), equipment: z.array(equipEntry).max(6).optional(),
      transfer: text.optional().describe('转职目标盟约：装备变形同构体与该盟约的转职道具'),
      transferTier: z.enum(['a', 'b']).optional().describe('转职道具的阶，缺省进阶'),
      base: link.optional().describe('在这个网页配置链接上合并；缺省用计算器默认配置'),
      replace: z.boolean().optional().describe('true 时清空 base 原有的盟约和装备'),
      operator: text.optional(), skill: z.number().int().min(1).max(3).optional(), tier: z.enum(['a', 'b']).optional(),
    },
  }, (request) => attempt(() => {
    const base = withOperator(request.base ? configFromLink(request.base) : defaultConfig, request)
    const result = importLoadout(base, request)
    const lines = [
      '导入结果（截图 → 计算器）：',
      ...result.rows.map((row) => `- ${row.kind}「${row.input}」→ ${row.result}${row.note ? `（${row.note}）` : ''}`),
      ...result.unmatched.map((item) => `- ${item.kind}「${item.input}」未识别${item.candidates.length ? `，候选：${item.candidates.join('、')}` : ''}`),
      ...result.warnings.map((warning) => `注意：${warning}`),
      `网页配置：${linkOf(result.config)}`,
      request.operator ? '' : '干员沿用链接或默认配置，打开链接后在网页中更换干员。',
    ].filter(Boolean)
    // 匹配表放在 matches：传 operator 时 rows 是计算结果，两者不互相覆盖。
    const structuredContent = { link: linkOf(result.config), config: result.config, matches: result.rows, unmatched: result.unmatched, warnings: result.warnings }
    if (!request.operator) return { content: [{ type: 'text', text: lines.join('\n') }], structuredContent }
    const report = reportContent(single(result.config))
    return { content: [{ type: 'text', text: lines.join('\n') }, ...report.content], structuredContent: { ...structuredContent, ...report.structuredContent } }
  }))

  server.registerPrompt('screenshot_import', {
    title: '截图导入配置',
    description: '按步骤从局内或结算截图读出盟约与装备并导入计算器',
    argsSchema: { base: z.string().optional().describe('要合并的网页配置链接') },
  }, ({ base }) => ({
    messages: [{ role: 'user', content: { type: 'text', text: importGuide + (base ? `\n合并到：${base}` : '') } }],
  }))
  return server
}
