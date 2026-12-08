// opentype.js 2.x 没有自带类型，这里只声明出图用到的部分。
declare module 'opentype.js' {
  export type PathCommand =
    | { type: 'M' | 'L'; x: number; y: number }
    | { type: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
    | { type: 'Q'; x1: number; y1: number; x: number; y: number }
    | { type: 'Z' }
  export interface Path { commands: PathCommand[] }
  export interface Glyph {
    advanceWidth: number
    getPath(x: number, y: number, fontSize: number): Path
  }
  export interface Font {
    unitsPerEm: number
    ascender: number
    descender: number
    tables: { os2?: { sTypoAscender?: number; sTypoDescender?: number } }
    charToGlyphIndex(char: string): number
    charToGlyph(char: string): Glyph
    /** 省内存模式下的 hmtx 表（opentype.js 内部字段） */
    _hmtxTableData?: Record<number, { advanceWidth: number } | undefined>
  }
  const opentype: { parse(buffer: ArrayBuffer, options?: { lowMemory?: boolean }): Font }
  export default opentype
}
