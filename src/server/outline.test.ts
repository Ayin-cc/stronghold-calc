import { describe, expect, it } from 'vitest'
import { outlineSvgText, renderPng } from './outline'

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60">${body}</svg>`
const hasFont = !outlineSvgText(svg('<text x="0" y="20">字</text>')).includes('<text')

describe.skipIf(!hasFont)('出图文字转路径', () => {
  it('文字换成路径，保留颜色和变换，粗体加同色描边', () => {
    const out = outlineSvgText(svg('<text x="10" y="30" font-size="18" font-weight="bold" fill="#41dbb2">配置 A&amp;B</text>' +
      '<text dominant-baseline="central" text-anchor="end" style="font-size:15px;font-family:X;" transform="translate(148 65)" fill="#b5bcc9">3万</text>'))
    expect(out).not.toContain('<text')
    expect(out).toMatch(/<path d="M[^"]+" fill="#41dbb2" stroke="#41dbb2" stroke-width="0\.81"/)
    expect(out).toMatch(/<path d="M[^"]+" transform="translate\(148 65\)" fill="#b5bcc9"\/>/)
  })

  it('右对齐和居中按字宽平移', () => {
    const start = Number(/d="M([\d.-]+)/.exec(outlineSvgText(svg('<text x="100" y="30">123</text>')))![1])
    const end = Number(/d="M([\d.-]+)/.exec(outlineSvgText(svg('<text x="100" y="30" text-anchor="end">123</text>')))![1])
    const middle = Number(/d="M([\d.-]+)/.exec(outlineSvgText(svg('<text x="100" y="30" text-anchor="middle">123</text>')))![1])
    expect(end).toBeLessThan(middle)
    expect(middle).toBeLessThan(start)
    expect(start - middle).toBeCloseTo(middle - end, 0)
  })

  it('坐标里不出 NaN', () => {
    const text = '1 突袭玛恩纳 180 秒 · 现实 2× 鑫鑿'
    for (let round = 0; round < 2; round++) {
      expect(outlineSvgText(svg(`<text style="font-size:16px" xml:space="preserve" x="30" y="7">${text}</text>`))).not.toMatch(/NaN|undefined/)
      expect(outlineSvgText(svg(`<text text-anchor="end" x="300" y="7">${text}</text>`))).not.toMatch(/NaN|undefined/)
    }
    // 「实」落在 x=94.00000000000001：opentype.js 的 toPathData 在这里会输出 NaN
    expect(outlineSvgText(svg('<text style="font-size:16px" y="7">180 秒 · 现实 2×</text>'))).not.toMatch(/NaN/)
  })

  it('字体里没有的字保留 <text>，交给 resvg', () => {
    const out = outlineSvgText(svg('<text x="0" y="20">\u{1F600}</text><text x="0" y="40">好</text>'))
    expect(out.match(/<text/g)).toHaveLength(1)
    expect(out).toContain('<path')
  })

  it('渲染出 PNG', () => {
    const png = renderPng(svg('<rect width="100%" height="100%" fill="#000"/><text x="10" y="30" fill="#fff">对比 12.3%</text>'))
    expect(png.subarray(1, 4).toString()).toBe('PNG')
  })
})
