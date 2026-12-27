import { describe, expect, it } from 'vitest'
import { isSvgText } from './svgText'

describe('isSvgText', () => {
  it('takes SVG code, after a declaration, comments and a doctype', () => {
    expect(isSvgText('<svg xmlns="http://www.w3.org/2000/svg"/>')).toBe(true)
    expect(isSvgText('  <?xml version="1.0"?>\n<!-- made by hand --><!DOCTYPE svg>\n<SVG viewBox="0 0 1 1">')).toBe(true)
  })

  it('refuses other text, and an unclosed comment', () => {
    expect(isSvgText('hello <svg>')).toBe(false)
    expect(isSvgText('<svgs>')).toBe(false)
    expect(isSvgText('<!-- <svg>')).toBe(false)
  })

  it('is quick on many comments', () => {
    const t = Date.now()
    expect(isSvgText('<!--' + '--><!--'.repeat(50_000))).toBe(false)
    expect(Date.now() - t).toBeLessThan(500)
  })
})
