import { match } from 'pinyin-pro'

const HAN = /[㐀-鿿]/

/** 规范化查询：去空白、转小写。 */
export function normalizeQuery(query: string) {
  return query.replace(/\s+/g, '').toLowerCase()
}

/**
 * 文本是否匹配查询：直接子串，或拼音匹配（全拼、首字母、两者混写，支持多音字，须连续）。
 * 例：莫菲丝 ← “mfs”“mofeisi”“mofs”“feisi”；重岳 ← “chongyue”“cy”。
 */
export function textMatches(text: string | undefined, term: string): boolean {
  if (!text) return false
  if (!term) return true
  if (text.toLowerCase().replace(/\s+/g, '').includes(term)) return true
  return HAN.test(text) && /^[a-z]+$/.test(term) && match(text, term, { continuous: true }) !== null
}

export function anyMatches(values: (string | undefined)[], query: string) {
  const term = normalizeQuery(query)
  return !term || values.some((value) => textMatches(value, term))
}
