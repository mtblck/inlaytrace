import { Resvg } from '@resvg/resvg-js'
import jpeg from 'jpeg-js'
import { describe, expect, it } from 'vitest'
import { trace, type ImageLike } from './index'
import { hairlinesOf } from './strokes'

/** Two dark shapes with a white line `tall` px wide between them, on a white page (label 0 white, 1 dark). */
function parted(tall: number, w = 80, h = 40) {
  const labels = new Int32Array(w * h)
  const rgba = new Uint8ClampedArray(w * h * 4).fill(255)
  for (let y = 5; y < 35; y++)
    for (let x = 10; x < 70; x++) {
      if (y >= 20 && y < 20 + tall) continue
      labels[y * w + x] = 1
      rgba.set([20, 20, 20, 255], (y * w + x) * 4)
    }
  return { labels, rgba, w, h }
}
const colors = ['#ffffff', '#141414']
const drawn = [true, true]
const o = { tolerance: 1, cornerAngle: 45 }

describe('hairlinesOf', () => {
  it('draws a white line between two shapes as one stroke, and the shapes meet under it', () => {
    const { labels, rgba, w, h } = parted(1)
    const lines = hairlinesOf(rgba, labels, w, h, colors, drawn, o)
    expect(lines).toHaveLength(1)
    expect(lines[0].fill).toBe('#ffffff')
    expect(lines[0].stroke).toBeGreaterThan(0.5)
    expect(lines[0].stroke).toBeLessThan(1.5)
    // The line's pixels are the dark shapes' now.
    for (let x = 20; x < 60; x++) expect(labels[20 * w + x]).toBe(1)
  })

  it('leaves a gap too wide to be a hairline as it is', () => {
    const { labels, rgba, w, h } = parted(6)
    expect(hairlinesOf(rgba, labels, w, h, colors, drawn, o)).toHaveLength(0)
    expect(labels[22 * w + 40]).toBe(0)
  })

  it('follows the line through pixels that were labelled as the shape beside it', () => {
    const { labels, rgba, w, h } = parted(1)
    // The right half is gray shapes, and there the line is dim and took their label.
    for (let y = 5; y < 35; y++)
      for (let x = 40; x < 70; x++) {
        labels[y * w + x] = 2
        const v = y === 20 ? 190 : 120
        rgba.set([v, v, v, 255], (y * w + x) * 4)
      }
    const lines = hairlinesOf(rgba, labels, w, h, ['#ffffff', '#141414', '#787878'], [true, true, true], o)
    expect(lines).toHaveLength(1)
    const xs = [...lines[0].d.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => +m[1])
    expect(Math.max(...xs)).toBeGreaterThan(62)
    expect(Math.min(...xs)).toBeLessThan(18)
  })

  /** A dark line a pixel wide on a white page, in the colors `inks` along its length (labels 1, 2, ...). */
  function lone(inks: number[][], w = 80, h = 40) {
    const labels = new Int32Array(w * h)
    const rgba = new Uint8ClampedArray(w * h * 4).fill(255)
    for (let x = 10; x < 70; x++) {
      const k = Math.min(inks.length - 1, Math.floor(((x - 10) * inks.length) / 60))
      labels[20 * w + x] = k + 1
      rgba.set([...inks[k], 255], (20 * w + x) * 4)
    }
    return { labels, rgba, w, h }
  }
  const hex = (c: number[]) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('')

  it('draws a line alone on one shape as a stroke, unless it was already read from the picture', () => {
    const ink = [30, 40, 90]
    const a = lone([ink])
    const lines = hairlinesOf(a.rgba, a.labels, a.w, a.h, ['#ffffff', hex(ink)], drawn, o)
    expect(lines).toHaveLength(1)
    expect(lines[0].fill).toBe(hex(ink))
    expect(a.labels[20 * a.w + 40]).toBe(0)
    const b = lone([ink])
    const placed = new Uint8Array(b.w * b.h)
    for (let i = 0; i < placed.length; i++) if (b.labels[i]) placed[i] = 1
    expect(hairlinesOf(b.rgba, b.labels, b.w, b.h, ['#ffffff', hex(ink)], drawn, o, undefined, placed)).toHaveLength(0)
    expect(b.labels[20 * b.w + 40]).toBe(1)
  })

  it('draws one line that the palette split into two close colors as one stroke', () => {
    const inks = [
      [132, 157, 162],
      [131, 178, 164],
    ]
    const { labels, rgba, w, h } = lone(inks)
    const lines = hairlinesOf(rgba, labels, w, h, ['#ffffff', hex(inks[0]), hex(inks[1])], [true, true, true], o)
    expect(lines).toHaveLength(1)
    expect(lines[0].d.match(/M/g)).toHaveLength(1)
    const xs = [...lines[0].d.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => +m[1])
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(55)
  })

  it('draws straight lines straight, to the point where they meet', () => {
    // Dark shapes parted by two slanted white lines that cross at (40, 20).
    const w = 80
    const h = 40
    const labels = new Int32Array(w * h).fill(1)
    const rgba = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < w * h; i++) rgba.set([20, 20, 20, 255], i * 4)
    for (let x = 1; x < w; x++)
      // Each step of a line filled in at its corner too, so the line is one piece edge to edge.
      for (const y of [Math.round(20 + (x - 40) / 4), Math.round(20 + (x - 41) / 4), Math.round(20 - (x - 40) / 3), Math.round(20 - (x - 41) / 3)]) {
        labels[y * w + x] = 0
        rgba.set([255, 255, 255, 255], (y * w + x) * 4)
      }
    const lines = hairlinesOf(rgba, labels, w, h, colors, drawn, o)
    expect(lines).toHaveLength(1)
    // Straight pieces only, each on its line, meeting at the crossing.
    expect(lines[0].d).not.toMatch(/C/)
    const pts = [...lines[0].d.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => [+m[1], +m[2]])
    expect(pts.filter(([x, y]) => Math.hypot(x - 40.5, y - 20.5) < 0.6).length).toBeGreaterThanOrEqual(2)
    for (const [x, y] of pts) expect(Math.min(Math.abs(y - 20.5 - (x - 40.5) / 4), Math.abs(y - 20.5 + (x - 40.5) / 3))).toBeLessThan(0.6)
  })
})

/** An SVG drawn and saved as a JPEG, as art off the web is (a few pixels dimmed first, so its flat parts are not exact). */
function jpegOf(svg: string, width: number): ImageLike {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: width }, background: '#ffffff', font: { loadSystemFonts: false } }).render()
  const px = Uint8Array.from(r.pixels)
  for (let i = 0; i < px.length; i += 20) for (let k = 0; k < 3; k++) px[i + k] = Math.max(0, px[i + k] - 20)
  const d = jpeg.decode(jpeg.encode({ data: px, width: r.width, height: r.height }, 90).data, { useTArray: true, formatAsRGBA: true })
  return { data: d.data, width: d.width, height: d.height }
}

describe('thin lines in a trace', () => {
  const facets = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><rect width="160" height="120" fill="#fff"/><rect x="20" y="15" width="120" height="90" fill="#141414"/><path d="M20 40L140 78M70 15L96 105" stroke="#fff" stroke-width="1.2" fill="none"/></svg>`

  it('draws the lines between cut-out shapes as strokes, and keeps them shapes when the trace is Tiled', () => {
    const img = jpegOf(facets, 160)
    const cut = trace(img, { preset: 'logo', shapes: 'cutout' }).paths.filter((p) => p.stroke)
    expect(cut.length).toBeGreaterThan(0)
    expect(cut.every((p) => /^#f/.test(p.fill))).toBe(true)
    expect(trace(img, { preset: 'logo', shapes: 'tiled' }).paths.filter((p) => p.stroke)).toHaveLength(0)
  })
})
