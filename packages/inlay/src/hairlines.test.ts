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

  it('leaves a brush line, which swells along its length, as a shape', () => {
    // Thin on average, but 4 px wide for a stretch: as a stroke of one width it lost its swell, and a face's
    // painted outlines came out as stiff lines.
    const { labels, rgba, w, h } = parted(1)
    for (let y = 19; y < 23; y++)
      for (let x = 30; x < 38; x++) {
        labels[y * w + x] = 0
        rgba.set([255, 255, 255, 255], (y * w + x) * 4)
      }
    expect(hairlinesOf(rgba, labels, w, h, colors, drawn, o)).toHaveLength(0)
    expect(labels[20 * w + 50]).toBe(0)
  })

  it('draws no strokes at all in a picture where much of the line work swells', () => {
    // One even line and one brush line: the even one is the same hand, and as a stroke it was a stiff piece of
    // an outline whose other half stayed a shape (the top edge of a mouth).
    const w = 80
    const h = 80
    const labels = new Int32Array(w * h)
    const rgba = new Uint8ClampedArray(w * h * 4).fill(255)
    for (let y = 5; y < 75; y++)
      for (let x = 10; x < 70; x++) {
        const gap = y === 20 || y === 50 || (y >= 49 && y < 53 && x >= 30 && x < 38)
        if (gap) continue
        labels[y * w + x] = 1
        rgba.set([20, 20, 20, 255], (y * w + x) * 4)
      }
    const verdict = { brushed: false }
    expect(hairlinesOf(rgba, labels, w, h, colors, drawn, o, undefined, undefined, verdict)).toHaveLength(0)
    expect(labels[20 * w + 50]).toBe(0)
    // And it says so, for the fit: there a dash is no bar and a dot no polygon.
    expect(verdict.brushed).toBe(true)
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

  it('draws one line whose two halves are far-apart colors as one stroke, in the color most of it has', () => {
    const inks = [
      [132, 157, 162],
      [44, 58, 101],
    ]
    // Navy from x 10 to 40, gray from 40 to 78: more of it is gray.
    const { labels, rgba, w, h } = lone([inks[0]])
    for (let x = 10; x < 78; x++) {
      labels[20 * w + x] = x < 40 ? 2 : 1
      rgba.set([...inks[x < 40 ? 1 : 0], 255], (20 * w + x) * 4)
    }
    const lines = hairlinesOf(rgba, labels, w, h, ['#ffffff', hex(inks[0]), hex(inks[1])], [true, true, true], o)
    expect(lines).toHaveLength(1)
    expect(lines[0].fill).toBe(hex(inks[0]))
    const xs = [...lines[0].d.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => +m[1])
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(60)
  })

  it('keeps a line that meets another color\'s line at its side its own color', () => {
    // A gray level line and a navy upright one that ends on its middle (a T).
    const w = 80
    const h = 60
    const labels = new Int32Array(w * h)
    const rgba = new Uint8ClampedArray(w * h * 4).fill(255)
    for (let x = 10; x < 70; x++) {
      labels[20 * w + x] = 1
      rgba.set([132, 157, 162, 255], (20 * w + x) * 4)
    }
    for (let y = 21; y < 55; y++) {
      labels[y * w + 40] = 2
      rgba.set([44, 58, 101, 255], (y * w + 40) * 4)
    }
    const lines = hairlinesOf(rgba, labels, w, h, ['#ffffff', '#849da2', '#2c3a65'], [true, true, true], o)
    expect(new Set(lines.map((l) => l.fill))).toEqual(new Set(['#849da2', '#2c3a65']))
  })

  it('follows a dark line round a corner where its pixels took the color of the shape beside it', () => {
    // A level line, a short upright stretch at its right end that was labelled as the green beside it, and a
    // second level line back from the foot of that stretch.
    const w = 90
    const h = 50
    const labels = new Int32Array(w * h)
    const rgba = new Uint8ClampedArray(w * h * 4)
    const set = (x: number, y: number, c: number[], l: number) => {
      rgba.set([...c, 255], (y * w + x) * 4)
      labels[y * w + x] = l
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, y < 20 ? [232, 231, 236] : [163, 227, 197], y < 20 ? 0 : 1)
    const ink = [132, 157, 162]
    for (let x = 10; x <= 70; x++) set(x, 20, ink, 2)
    for (let x = 10; x <= 70; x++) set(x, 32, ink, 2)
    for (let y = 21; y < 32; y++) set(70, y, ink, 1)
    const lines = hairlinesOf(rgba, labels, w, h, ['#e8e7ec', '#a3e3c5', '#849da2'], [true, true, true], o)
    expect(lines).toHaveLength(1)
    // One stroke, there and back: it reaches the corner and has straight stretches along both lines.
    expect(lines[0].d.match(/M/g)).toHaveLength(1)
    const pts = [...lines[0].d.matchAll(/(-?[\d.]+)[ ,](-?[\d.]+)/g)].map((m) => [+m[1], +m[2]])
    expect(Math.max(...pts.map((p) => p[0]))).toBeGreaterThan(69)
    expect(pts.some(([, y]) => Math.abs(y - 20.5) < 0.6)).toBe(true)
    expect(pts.some(([, y]) => Math.abs(y - 32.5) < 0.6)).toBe(true)
    expect(lines[0].d).toMatch(/L/)
    for (let y = 22; y < 31; y++) expect(labels[y * w + 70]).toBe(1)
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
