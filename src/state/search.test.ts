import { describe, expect, it } from 'vitest'
import { operators } from '../data'
import { anyMatches } from './search'

describe('拼音搜索', () => {
  it('全拼、首字母、混写、中段与多音字都能命中', () => {
    for (const q of ['莫菲', 'mfs', 'mofeisi', 'mofs', 'feisi', 'MFS', 'mo fei si']) expect(anyMatches(['莫菲丝'], q), q).toBe(true)
    expect(anyMatches(['重岳'], 'chongyue')).toBe(true)
    expect(anyMatches(['重岳'], 'cy')).toBe(true)
    expect(anyMatches(['维什戴尔'], 'weishi')).toBe(true)
  })
  it('不连续、不相干的不命中；空查询全部命中', () => {
    expect(anyMatches(['莫菲丝'], 'mfx')).toBe(false)
    expect(anyMatches(['精准狙击镜'], 'jjj')).toBe(true) // 狙击镜 ju ji jing 连续
    expect(anyMatches(['莫菲丝'], 'msf')).toBe(false) // 顺序不对
    expect(anyMatches(['精准狙击镜'], 'jzjing')).toBe(false) // 跳过“狙击”不连续
    expect(anyMatches(['莫菲丝'], '')).toBe(true)
  })
  it('干员列表里按 mfs 找到莫菲丝', () => {
    const hits = operators.filter((op) => anyMatches([op.name, op.appellation, op.charId], 'mfs')).map((op) => op.name)
    expect(hits).toContain('莫菲丝')
  })
})
