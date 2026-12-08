// 生成截图导入用的图标对照图：盟约（三种界面主题配色）与装备图标，各带名称。
// 依赖引擎素材（npm --prefix engine run assets）与其中的 sharp 解码 webp；
// 输出到引擎素材目录的 assets/reference/，网页构建时随素材复制到 dist/assets/reference/。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import { resolveEngine } from './engine-paths.mjs'

const { engineRoot } = resolveEngine()
const assets = join(engineRoot, 'public')
const output = join(assets, 'assets/reference')
const read = (name) => JSON.parse(readFileSync(join(engineRoot, 'src/data/generated', name), 'utf8'))

let sharp
try {
  sharp = createRequire(join(engineRoot, 'package.json'))('sharp')
} catch {
  throw new Error('缺少 sharp：先运行 npm --prefix engine ci')
}

const font = process.platform === 'win32' ? 'Microsoft YaHei' : 'Noto Sans CJK SC'
const escape = (text) => text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char])

async function png(path, negate = false) {
  const file = join(assets, path)
  if (!existsSync(file)) throw new Error(`缺少素材 ${path}：先运行 npm --prefix engine run assets`)
  let image = sharp(readFileSync(file))
  if (negate) image = image.negate({ alpha: false })
  return `data:image/png;base64,${(await image.png().toBuffer()).toString('base64')}`
}

function render(width, height, body) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<rect width="100%" height="100%" fill="#101418"/>${body}</svg>`
  return new Resvg(svg, { font: { defaultFontFamily: font } }).render().asPng()
}

// 三种终端主题（PRTS「卫戍协议/终端主题一览」预览图）：卫戍协议终端（默认，绿底黑图案，结算界面同样配色）、
// “全能的”可露希尔（付费主题包，蓝底白图案）、乌萨斯齐心团（功勋兑换累消报酬，深灰底白图案）。
const themes = [
  { name: '默认/结算', fill: '#22d3a6', ring: '#22d3a6', dark: true },
  { name: '可露希尔', fill: '#1b2a6b', ring: '#3d64ff', dark: false },
  { name: '乌萨斯', fill: '#3a3a3c', ring: '#d6d6d6', dark: false },
]

async function bondSheet() {
  const bonds = read('bonds.json')
  const columns = 5, cellWidth = 270, cellHeight = 140, size = 84
  const rows = Math.ceil(bonds.length / columns)
  let body = `<text x="16" y="30" font-size="20" fill="#e8eef2">每格从左到右：${themes.map((theme) => theme.name).join('　')}主题</text>`
  for (const [index, bond] of bonds.entries()) {
    const x = (index % columns) * cellWidth + 12, y = Math.floor(index / columns) * cellHeight + 48
    const [dark, light] = await Promise.all([png(bond.image, true), png(bond.image)])
    for (const [i, theme] of themes.entries()) {
      const cx = x + 42 + i * size
      body += `<circle cx="${cx}" cy="${y + 42}" r="38" fill="${theme.fill}" stroke="${theme.ring}" stroke-width="5"/>` +
        `<image x="${cx - 30}" y="${y + 15}" width="60" height="54" href="${theme.dark ? dark : light}"/>`
    }
    body += `<text x="${x + 42 + size}" y="${y + 112}" font-size="20" fill="#ffffff" text-anchor="middle">${escape(bond.name)}</text>`
  }
  return render(columns * cellWidth + 10, rows * cellHeight + 52, body)
}

async function equipmentSheet() {
  const icons = new Map()
  for (const equip of read('equips.json')) if (!icons.has(equip.image)) icons.set(equip.image, equip.name)
  const columns = 10, cellWidth = 124, cellHeight = 124
  const rows = Math.ceil(icons.size / columns)
  let body = `<text x="16" y="30" font-size="20" fill="#e8eef2">装备图标（普通与进阶共用同一图标）</text>`
  for (const [index, [image, name]] of [...icons].entries()) {
    const x = (index % columns) * cellWidth + 8, y = Math.floor(index / columns) * cellHeight + 46
    body += `<rect x="${x + 18}" y="${y}" width="80" height="80" rx="4" fill="#4b4d52" stroke="#d9d9d9" stroke-width="2"/>` +
      `<image x="${x + 22}" y="${y + 4}" width="72" height="72" href="${await png(image)}"/>` +
      `<text x="${x + 58}" y="${y + 104}" font-size="16" fill="#ffffff" text-anchor="middle">${escape(name)}</text>`
  }
  return render(columns * cellWidth + 16, rows * cellHeight + 52, body)
}

mkdirSync(output, { recursive: true })
writeFileSync(join(output, 'bonds.png'), await bondSheet())
writeFileSync(join(output, 'equipment.png'), await equipmentSheet())
console.log(`图标对照图已生成到 ${output}`)
