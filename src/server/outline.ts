// 出图前把 SVG 里的文字换成矢量路径。
//
// resvg 对每段 <text> 都要做一遍字体匹配和排版，中文字体下一张对比表要几秒、几百 MB 内存，
// 小内存服务器上会拖垮整机。这里用 opentype.js 自己把字形轮廓算成 <path>，resvg 只需光栅化路径。
// 字体只加载一个常规体（粗体用同色描边模拟），闲置一分钟后释放；找不到字体或缺字时保留 <text>，交给 resvg 照旧渲染。
import { existsSync, readFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
import opentype, { type Font, type Glyph, type PathCommand } from 'opentype.js'

/** resvg 渲染剩余 <text> 时用的字体族 */
export const FALLBACK_FAMILY = process.platform === 'win32' ? 'Microsoft YaHei' : 'Noto Sans CJK SC'

const FONT_CANDIDATES = process.env.REPORT_FONT
  ? [process.env.REPORT_FONT]
  : process.platform === 'win32'
    ? ['C:/Windows/Fonts/Deng.ttf', 'C:/Windows/Fonts/simhei.ttf']
    : [
        '/usr/share/fonts/google-noto-cjk/NotoSansCJKsc-Regular.otf',
        '/usr/share/fonts/opentype/noto/NotoSansCJKsc-Regular.otf',
        '/usr/share/fonts/noto-cjk/NotoSansCJKsc-Regular.otf',
      ]
const RELEASE_AFTER_MS = 60_000

type Outliner = { font: Font; ascent: number }
let loaded: Outliner | null | undefined
let releaseTimer: ReturnType<typeof setTimeout> | undefined
let warned = false

function outliner(): Outliner | null {
  if (loaded === undefined) {
    loaded = null
    for (const file of FONT_CANDIDATES) {
      if (!existsSync(file)) continue
      try {
        const bytes = readFileSync(file)
        const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
          ? bytes.buffer as ArrayBuffer : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
        const font = opentype.parse(buffer, { lowMemory: true })
        const up = font.tables.os2?.sTypoAscender ?? font.ascender
        const down = font.tables.os2?.sTypoDescender ?? font.descender
        // 字高按上下伸部归一成 1em，ascent 是基线到顶部的比例（算居中、顶部对齐用）
        loaded = { font, ascent: up / (up - down) }
        break
      } catch (error) {
        console.warn(`出图字体 ${file} 读取失败：${(error as Error).message}`)
      }
    }
    if (!loaded && !warned) {
      warned = true
      console.warn(`没找到出图字体（${FONT_CANDIDATES.join('、')}），图片文字改由 resvg 渲染，会慢很多；可用 REPORT_FONT 指定 TTF/OTF 文件`)
    }
  }
  clearTimeout(releaseTimer)
  releaseTimer = setTimeout(() => { loaded = undefined }, RELEASE_AFTER_MS)
  releaseTimer.unref?.()
  return loaded
}

const TEXT_RE = /<text\b([^>]*)>([^<]*)<\/text>/g
const ATTR_RE = /([\w:-]+)="([^"]*)"/g
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unescapeXml = (text: string) => text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, name: string) =>
  name[0] === '#' ? String.fromCodePoint(name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1))) : ENTITIES[name] ?? whole)
const number = (value: string | undefined, fallback = 0) => {
  const parsed = Number.parseFloat(value ?? '')
  return Number.isFinite(parsed) ? parsed : fallback
}

/**
 * 字宽直接取 hmtx 表。CFF 字形解析轮廓后，opentype.js 会用私有字典的 defaultWidthX / nominalWidthX 改写 glyph.advanceWidth，
 * 思源黑体有的子字典没有这两项，字宽就成了 NaN，后面的字全排不出来。
 */
function advanceOf(font: Font, char: string, glyph: Glyph): number {
  const width = font._hmtxTableData?.[font.charToGlyphIndex(char)]?.advanceWidth ?? glyph.advanceWidth
  return Number.isFinite(width) ? width : font.unitsPerEm / 2
}

const coord = (value: number) => {
  const rounded = Math.round(value * 10) / 10
  return rounded === 0 ? '0' : String(rounded)
}
/**
 * 轮廓命令 → 路径数据，坐标保留一位小数。不用 opentype.js 的 toPathData：它的取整把小数部分拼成字符串再转数字，
 * 遇到 94.00000000000001 这类值会得到 "1.4e-14e+1" → NaN（resvg 读到 NaN 就丢掉后面的笔画），还会无限缓存每个小数。
 */
function pathData(commands: PathCommand[]): string {
  let d = ''
  for (const c of commands) {
    if (c.type === 'M' || c.type === 'L') d += `${c.type}${coord(c.x)} ${coord(c.y)}`
    else if (c.type === 'C') d += `C${coord(c.x1)} ${coord(c.y1)} ${coord(c.x2)} ${coord(c.y2)} ${coord(c.x)} ${coord(c.y)}`
    else if (c.type === 'Q') d += `Q${coord(c.x1)} ${coord(c.y1)} ${coord(c.x)} ${coord(c.y)}`
    else if (c.type === 'Z') d += 'Z'
  }
  return d
}
const KEPT_ATTRS = ['transform', 'fill', 'opacity', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity']

/** SVG 里能转的 <text> 都换成 <path>；没有字体时原样返回 */
export function outlineSvgText(svg: string): string {
  const tool = outliner()
  if (!tool) return svg
  const { font, ascent } = tool
  return svg.replace(TEXT_RE, (whole, rawAttrs: string, rawText: string) => {
    const text = unescapeXml(rawText)
    if (!text.trim()) return ''
    if (Array.from(text).some((char) => char.trim() && font.charToGlyphIndex(char) === 0)) return whole
    const attrs: Record<string, string> = {}
    for (const [, key, value] of rawAttrs.matchAll(ATTR_RE)) attrs[key!] = value!
    for (const rule of (attrs.style ?? '').split(';')) {
      const colon = rule.indexOf(':')
      if (colon > 0) attrs[rule.slice(0, colon).trim()] = rule.slice(colon + 1).trim()
    }
    const size = number(attrs['font-size'], 16)
    const anchor = attrs['text-anchor'] ?? 'start'
    const baseline = attrs['dominant-baseline'] ?? 'auto'
    let x = number(attrs.x)
    let y = number(attrs.y)
    if (baseline === 'central' || baseline === 'middle') y += (ascent - 0.5) * size
    else if (baseline === 'hanging' || baseline === 'text-before-edge') y += ascent * size
    else if (baseline === 'text-after-edge' || baseline === 'ideographic') y -= (1 - ascent) * size
    // 逐字取轮廓、按字宽排开：不走 opentype.js 的整句排版（字距、连字表），中文用不上，那套表又慢又占内存
    const scale = size / font.unitsPerEm
    const glyphs: [Glyph, number][] = []
    let width = 0
    for (const char of text) {
      const glyph = font.charToGlyph(char)
      glyphs.push([glyph, width])
      width += advanceOf(font, char, glyph) * scale
    }
    if (anchor === 'middle' || anchor === 'end') x -= width / (anchor === 'middle' ? 2 : 1)
    const d = glyphs.map(([glyph, offset]) => pathData(glyph.getPath(x + offset, y, size).commands)).join('')
    if (!d) return ''
    const kept = KEPT_ATTRS.filter((key) => attrs[key] !== undefined).map((key) => ` ${key}="${attrs[key]}"`).join('')
    const bold = /bold|[6-9]00/.test(attrs['font-weight'] ?? '') && attrs.stroke === undefined
    const fakeBold = bold ? ` stroke="${attrs.fill ?? '#000'}" stroke-width="${(size * 0.045).toFixed(2)}" stroke-linejoin="round"` : ''
    return `<path d="${d}"${kept}${fakeBold}/>`
  })
}

/** SVG → PNG：先把文字转成路径；全部转完就不让 resvg 加载系统字体 */
export function renderPng(svg: string): Buffer {
  const outlined = outlineSvgText(svg)
  const font = /<text\b/.test(outlined) ? { defaultFontFamily: FALLBACK_FAMILY } : { loadSystemFonts: false }
  return new Resvg(outlined, { font }).render().asPng()
}
