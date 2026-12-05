import { describe, expect, it } from 'vitest'
import { artSide, checkSticker, marginLabel, pageSize, STICKER_DEFAULTS, stickerOptions, withoutCutLine } from './sticker'
import { buildSvg } from './doc'

const rect = (x0: number, y0: number, x1: number, y1: number) => `M${x0} ${y0}L${x1} ${y0}L${x1} ${y1}L${x0} ${y1}Z`

describe('sticker settings', () => {
  it('measures the art, leaving out the background', () => {
    expect(artSide([{ d: rect(0, 0, 200, 100) }, { d: rect(20, 10, 80, 90) }], 200, 100)).toBe(80)
    expect(artSide([{ d: 'M10 50L110 50', stroke: 10 }], 200, 100)).toBe(110)
    expect(artSide([{ d: rect(0, 0, 200, 100) }], 200, 100)).toBe(0)
  })
  it('turns shares into px, and bleed mm at the export size', () => {
    // A 200 px drawing exported 100 mm wide: 2 px a mm.
    const o = stickerOptions({ ...STICKER_DEFAULTS, margin: 0.05, cutLine: true, bleedMm: 1.5 }, 400, 200, { width: 100, height: 50, unit: 'mm' })
    expect(o.margin).toBe(20)
    expect(o.roundOff).toBe(10)
    expect(o.bleed).toBeCloseTo(3)
    expect(stickerOptions({ ...STICKER_DEFAULTS, bleedMm: 2 }, 400, 200, { width: 100, height: 50, unit: 'mm' }).bleed).toBe(0)
  })
  it('cuts round the art at the offset, with no bleed', () => {
    const o = stickerOptions({ ...STICKER_DEFAULTS, cutLine: true, cutAlong: 'art', cutOffsetMm: 1.5, bleedMm: 2 }, 400, 200, { width: 100, height: 50, unit: 'mm' })
    expect(o.cutAlong).toBe('art')
    expect(o.cutOffset).toBeCloseTo(3)
    expect(o.bleed).toBe(0)
    expect(stickerOptions({ ...STICKER_DEFAULTS, cutLine: true }, 400, 200, { width: 100, height: 50, unit: 'mm' }).cutAlong).toBeUndefined()
  })
  it('labels the margin as it will print', () => {
    expect(marginLabel({ ...STICKER_DEFAULTS, margin: 0.04 }, 300, 200, { width: 100, height: 50, unit: 'mm' })).toBe('6 mm')
    expect(marginLabel({ ...STICKER_DEFAULTS, margin: 0.04 }, 300, 200, { width: 400, height: 200, unit: 'px' })).toBe('24 px')
  })
  it('grows the page with the sticker', () => {
    expect(pageSize({ width: 100, height: 50, unit: 'mm' }, { width: 200, height: 100 }, { x: -20, y: -20, width: 240, height: 140 })).toEqual({ width: 120, height: 70, unit: 'mm' })
  })
  it('keeps saved settings in range, and drops a malformed one', () => {
    expect(checkSticker({ shape: 'star', margin: 9, color: 'red;', corners: -1, cutLine: 'yes' })).toEqual({ ...STICKER_DEFAULTS, margin: 0.15, corners: 0 })
    expect(checkSticker('x')).toBeNull()
  })
})

describe('a sticker in the SVG', () => {
  const doc = { width: 100, height: 50, paths: [{ id: 'p1', d: rect(10, 10, 90, 40), fill: '#ff0000' }] }
  const sticker = { backing: rect(-5, -5, 105, 55), fill: '#ffffff', cut: rect(-4, -4, 104, 54), box: { x: -5, y: -5, width: 110, height: 60 } }
  it('sits behind the background and the shapes, on its own page, with the cut line on top', () => {
    const svg = buildSvg(doc, undefined, undefined, '#00ff00', sticker)
    expect(svg).toMatch(/^<svg [^>]*width="110" height="60" viewBox="-5 -5 110 60">/)
    const at = (s: string) => svg.indexOf(s)
    expect(at('id="sticker-backing"')).toBeLessThan(at('<rect width="100" height="50" fill="#00ff00"/>'))
    expect(at('fill="#00ff00"')).toBeLessThan(at('fill="#ff0000"'))
    expect(at('id="cut-line"')).toBeGreaterThan(at('fill="#ff0000"'))
    expect(withoutCutLine(svg)).not.toContain('cut-line')
    expect(withoutCutLine(svg)).toContain('sticker-backing')
  })
  it('draws the cut line in its color, named CutContour when asked, and still leaves it out of a PNG', () => {
    const svg = buildSvg(doc, undefined, undefined, null, { ...sticker, cutColor: '#00aeef', cutContour: true })
    expect(svg).toMatch(/<g id="CutContour">\n<path id="cut-line" [^>]*stroke="#00aeef"/)
    expect(withoutCutLine(svg)).not.toContain('CutContour')
    expect(withoutCutLine(svg)).not.toContain('cut-line')
  })
})
