import { describe, expect, it } from 'vitest'
import { SHADE_DEFAULTS, shadeGrid, shadeStrokes, shadeSvg } from './shade'

/** A left-to-right ramp, white to black, as ImageData. */
function ramp(w: number, h: number) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = Math.round(255 * (1 - x / (w - 1)))
      data.set([v, v, v, 255], (y * w + x) * 4)
    }
  return { width: w, height: h, data, colorSpace: 'srgb' } as unknown as ImageData
}

describe('Plotter shading file', () => {
  it('sizes the drawing in mm, with the spacing and pen in the pixels it is drawn at', () => {
    const g = shadeGrid({ width: 150, spacing: 1, pen: 0.4 }, 3000, 2000)
    expect(g.mmW).toBe(150)
    expect(g.mmH).toBe(100)
    expect(g.pw).toBe(1200)
    expect(g.spacing).toBeCloseTo(8)
    expect(g.pen).toBeCloseTo(3.2)
  })
  it('reads small photos at 8 px a spacing, up to 2,400 px across', () => {
    expect(shadeGrid({ width: 100, spacing: 0.5, pen: 0.3 }, 400, 400).pw).toBe(1600)
    expect(shadeGrid({ width: 2000, spacing: 0.2, pen: 0.3 }, 400, 400).pw).toBe(2400)
  })
  it('holds typed numbers to their ranges, an empty field to the low end', () => {
    const g = shadeGrid({ width: NaN, spacing: 99, pen: -1 }, 100, 100)
    expect(g.mmW).toBe(10)
    expect(g.spacing / g.pxPerMm).toBe(20)
    expect(g.pen / g.pxPerMm).toBeCloseTo(0.05)
  })
  it('writes strokes only, sized in mm, for every style', () => {
    for (const style of ['hatch', 'spiral', 'line'] as const) {
      const o = { ...SHADE_DEFAULTS, style, width: 40, spacing: 2 }
      const g = shadeGrid(o, 120, 80)
      const svg = shadeSvg(shadeStrokes(ramp(g.pw, g.ph), o, g), g)
      expect(svg, style).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="40mm" height="26.67mm" viewBox="0 0 \d+ \d+"><path d="M[^"]+" fill="none" stroke="#000000"/)
      expect(svg).not.toContain('NaN')
    }
  })
})
