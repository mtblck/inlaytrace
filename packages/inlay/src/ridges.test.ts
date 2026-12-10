import { describe, expect, it } from 'vitest'
import jpeg from 'jpeg-js'
import { traceRaw as trace } from './inlay'
import { parsePath } from './path'
import { ontoThin, thinLines, thinOutline, type ThinLine } from './ridges'

const W = 80
const H = 60
const PAPER = '#f4ecd8'
const INK = '#1b1b28'
const RED = '#c8322b'
const rgb = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16))

/** A straight line from (x0, y0) to (x1, y1), `width` wide with square ends. */
type Stroke = { x0: number; y0: number; x1: number; y1: number; width: number; color: string }

/**
 * A page of `paper` with strokes drawn on it, each pixel the share of it they cover (8 × 8 samples), as an
 * anti-aliasing renderer draws it; and every pixel labelled paper, as a trace labels a line that never covers
 * half of one.
 */
function page(strokes: Stroke[], paper = PAPER) {
  const rgba = new Uint8ClampedArray(W * H * 4)
  const base = rgb(paper)
  const N = 8
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = [...base]
      for (const s of strokes) {
        const len = Math.hypot(s.x1 - s.x0, s.y1 - s.y0)
        const ux = (s.x1 - s.x0) / len
        const uy = (s.y1 - s.y0) / len
        let hit = 0
        for (let j = 0; j < N; j++)
          for (let i = 0; i < N; i++) {
            const px = x + (i + 0.5) / N - s.x0
            const py = y + (j + 0.5) / N - s.y0
            const along = px * ux + py * uy
            if (along >= 0 && along <= len && Math.abs(px * -uy + py * ux) <= s.width / 2) hit++
          }
        const cover = hit / (N * N)
        const ink = rgb(s.color)
        for (let k = 0; k < 3; k++) c[k] += cover * (ink[k] - c[k])
      }
      rgba.set([...c, 255], (y * W + x) * 4)
    }
  return { rgba, labels: new Int32Array(W * H), colors: [paper, INK], drawn: [true, true] }
}

const find = (p: ReturnType<typeof page>, exact = true) => thinLines(p.labels, p.rgba, W, H, p.colors, p.drawn, { exact })
const lengthOf = (pts: { x: number; y: number }[]) => pts.slice(1).reduce((s, p, k) => s + Math.hypot(p.x - pts[k].x, p.y - pts[k].y), 0)

describe('thinLines', () => {
  it('finds a line half a pixel wide, with its width and its middle between pixels', () => {
    // Across two rows of pixels, a quarter of each: where in a pixel a line lies shows only in its neighbors.
    const p = page([{ x0: 10, y0: 20, x1: 60, y1: 20, width: 0.5, color: INK }])
    const lines = find(p)
    expect(lines).toHaveLength(1)
    expect(lines[0].label).toBe(1)
    expect(lines[0].width).toBeCloseTo(0.5, 1)
    expect(lengthOf(lines[0].pts)).toBeGreaterThan(46)
    for (const q of lines[0].pts) expect(Math.abs(q.y - 20)).toBeLessThan(0.1)
    // Its middle pixels take its label, one pixel wide.
    let inked = 0
    const rowsInked = new Set<number>()
    for (let i = 0; i < p.labels.length; i++) if (p.labels[i] === 1) (inked++, rowsInked.add(Math.floor(i / W)))
    expect(rowsInked.size).toBe(1)
    expect(inked).toBeGreaterThan(46)
    expect(inked).toBeLessThanOrEqual(50)
  })

  it('measures a slanted line as wide as a level one, found once', () => {
    for (const deg of [7, 30, 45, 60, 83]) {
      const a = (deg * Math.PI) / 180
      const p = page([{ x0: 40 - 18 * Math.cos(a), y0: 30 - 18 * Math.sin(a), x1: 40 + 18 * Math.cos(a), y1: 30 + 18 * Math.sin(a), width: 0.75, color: INK }])
      const lines = find(p)
      expect(lines, `${deg}°`).toHaveLength(1)
      expect(Math.abs(lines[0].width - 0.75), `${deg}°`).toBeLessThan(0.12)
      expect(lengthOf(lines[0].pts), `${deg}°`).toBeGreaterThan(30)
      // One region, joined edge to edge.
      const r = trace(p.rgba, W, H, { mode: 'palette', palette: [PAPER, INK], speckle: 4, tolerance: 1, cornerAngle: 60 })
      expect(r.paths, `${deg}°`).toHaveLength(2)
    }
  })

  it('leaves an edge between two colors alone, and a line as wide as the labels draw', () => {
    const edge = page([{ x0: 0, y0: 45.3, x1: W, y1: 45.3, width: 30.6, color: INK }])
    for (let i = 0; i < edge.labels.length; i++) if (edge.rgba[i * 4] < 128) edge.labels[i] = 1
    expect(find(edge)).toHaveLength(0)
    const wide = page([{ x0: 10, y0: 20.5, x1: 60, y1: 20.5, width: 3, color: INK }])
    for (let i = 0; i < wide.labels.length; i++) if (wide.rgba[i * 4] < 128) wide.labels[i] = 1
    const before = Int32Array.from(wide.labels)
    expect(find(wide)).toHaveLength(0)
    expect(wide.labels).toEqual(before)
  })

  it('finds nothing in noise, nor a line too faint to show', () => {
    const p = page([])
    let seed = 7
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 12
    for (let i = 0; i < W * H; i++) for (let k = 0; k < 3; k++) p.rgba[i * 4 + k] += rand()
    expect(find(p)).toHaveLength(0)
    expect(find(p, false)).toHaveLength(0)
    const faint = page([{ x0: 10, y0: 20.3, x1: 60, y1: 20.3, width: 0.5, color: '#eee6d2' }])
    expect(find(faint)).toHaveLength(0)
  })

  it('draws a line in a color the palette lacks at one pixel, in the color that shows; not in a JPEG', () => {
    const p = page([{ x0: 10, y0: 20.5, x1: 60, y1: 20.5, width: 0.5, color: RED }])
    const lines = find(p)
    expect(lines).toHaveLength(1)
    expect(lines[0].width).toBe(1)
    expect(p.colors).toHaveLength(3)
    // Half red, half paper.
    const [r, g, b] = rgb(p.colors[2])
    expect(Math.abs(r - 222)).toBeLessThan(6)
    expect(Math.abs(g - 143)).toBeLessThan(6)
    expect(Math.abs(b - 130)).toBeLessThan(6)
    const q = page([{ x0: 10, y0: 20.5, x1: 60, y1: 20.5, width: 0.5, color: RED }])
    expect(find(q, false)).toHaveLength(0)
    expect(q.colors).toHaveLength(2)
  })

  it('finds a hairline through a JPEG, and no ringing beside an edge', () => {
    const p = page([
      { x0: 10, y0: 20.3, x1: 70, y1: 20.3, width: 0.75, color: INK },
      { x0: 0, y0: 52, x1: W, y1: 52, width: 16, color: INK },
    ])
    const d = jpeg.decode(jpeg.encode({ data: p.rgba, width: W, height: H }, 60).data, { useTArray: true, formatAsRGBA: true })
    for (let i = 0; i < p.labels.length; i++) if (i >= 44 * W) p.labels[i] = 1
    const lines = thinLines(p.labels, d.data, W, H, p.colors, p.drawn, { exact: false })
    expect(lines).toHaveLength(1)
    expect(Math.abs(lines[0].width - 0.75)).toBeLessThan(0.2)
    expect(Math.abs(lines[0].pts[10].y - 20.3)).toBeLessThan(0.3)
  })

  it('carries a line on in the color of the stretch the labels draw', () => {
    // A line that fades from a pixel wide to a quarter: the labels have its first half.
    const p = page([
      { x0: 10, y0: 20.5, x1: 35, y1: 20.5, width: 1, color: INK },
      { x0: 35, y0: 20.5, x1: 60, y1: 20.5, width: 0.4, color: INK },
    ])
    for (let x = 10; x < 35; x++) p.labels[20 * W + x] = 1
    const lines = find(p)
    expect(lines).toHaveLength(1)
    expect(lines[0].label).toBe(1)
    for (let x = 10; x < 60; x++) expect(p.labels[20 * W + x], `x ${x}`).toBe(1)
  })
})

describe('a thin line traced', () => {
  const options = { mode: 'palette', palette: [PAPER, INK], speckle: 4, tolerance: 1, cornerAngle: 60 } as const
  const extent = (d: string) => {
    const ys = parsePath(d).flatMap((s) => s.nodes.map((n) => n.y))
    const xs = parsePath(d).flatMap((s) => s.nodes.map((n) => n.x))
    return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), y: (Math.max(...ys) + Math.min(...ys)) / 2 }
  }

  it('is a filled shape its own width, on a whole background', () => {
    const p = page([{ x0: 10, y0: 20, x1: 60, y1: 20, width: 0.5, color: INK }])
    const r = trace(p.rgba, W, H, { ...options, wholeBackground: true })
    expect(r.paths.map((q) => q.fill)).toEqual([PAPER, INK])
    expect(r.paths[1].stroke).toBeUndefined()
    const e = extent(r.paths[1].d)
    expect(e.h).toBeCloseTo(0.5, 1)
    expect(e.y).toBeCloseTo(20, 1)
    expect(Math.abs(e.w - 50)).toBeLessThan(1.5)
    // The background runs on under it: one outline, no hole.
    expect(parsePath(r.paths[0].d)).toHaveLength(1)
  })

  it('tiled, sits in a hole of its own shape', () => {
    const p = page([{ x0: 10, y0: 20.3, x1: 60, y1: 20.3, width: 0.5, color: INK }])
    const r = trace(p.rgba, W, H, { ...options, wholeBackground: false })
    const hole = parsePath(r.paths[0].d)
    expect(hole).toHaveLength(2)
    const line = parsePath(r.paths[1].d)[0].nodes
    const key = (n: { x: number; y: number }) => `${n.x},${n.y}`
    expect(new Set(hole[1].nodes.map(key))).toEqual(new Set(line.map(key)))
  })

  it('is not looked for with your own palette (faint: false) or where lines are strokes', () => {
    const p = page([{ x0: 10, y0: 20.3, x1: 60, y1: 20.3, width: 0.4, color: INK }])
    expect(trace(p.rgba, W, H, { ...options, faint: false }).paths).toHaveLength(1)
    expect(trace(p.rgba, W, H, { ...options, strokes: true }).paths).toHaveLength(1)
  })

  it('is not looked for in an image enlarged more than four times', () => {
    // As the app enlarges a 128 px image: 8×, where a blur's tails between two marks read as a line.
    const p = page([{ x0: 10, y0: 20, x1: 60, y1: 20, width: 8, color: INK }])
    for (let i = 0; i < W * H; i++) if (p.rgba[i * 4] < 128) for (let k = 0; k < 3; k++) p.rgba[i * 4 + k] = rgb(PAPER)[k] + 0.2 * (p.rgba[i * 4 + k] - rgb(PAPER)[k])
    expect(trace(p.rgba, W, H, { ...options, scale: 4 }).paths).toHaveLength(2)
    expect(trace(p.rgba, W, H, { ...options, scale: 8 }).paths).toHaveLength(1)
  })
})

describe('thinOutline', () => {
  const line: ThinLine = { pts: Array.from({ length: 21 }, (_, k) => ({ x: 10.5 + k, y: 20.3 })), width: 0.5, label: 1, host: 0, pixels: [] }
  it('is the line its width wide, half a pixel past its first and last profile', () => {
    const loop = thinOutline(line, { tolerance: 1, cornerAngle: 60 })
    const xs = loop.flatMap((c) => [c[0].x, c[3].x])
    const ys = loop.flatMap((c) => [c[0].y, c[3].y])
    expect(Math.min(...xs)).toBeCloseTo(10, 5)
    expect(Math.max(...xs)).toBeCloseTo(31, 5)
    expect(Math.min(...ys)).toBeCloseTo(20.05, 5)
    expect(Math.max(...ys)).toBeCloseTo(20.55, 5)
    // Closed: each piece starts where the last ended.
    loop.forEach((c, k) => expect(c[0]).toEqual(loop[(k + loop.length - 1) % loop.length][3]))
  })
  it('ontoThin puts a point on the edge on its side', () => {
    expect(ontoThin(line, { x: 15, y: 21 })).toEqual({ x: 15, y: 20.55 })
    expect(ontoThin(line, { x: 15, y: 20 }).y).toBeCloseTo(20.05, 9)
    // Past the end: no further out than the end, no further across than the width.
    const p = ontoThin(line, { x: 33, y: 22 })
    expect(p.x).toBeCloseTo(31, 9)
    expect(p.y).toBeCloseTo(20.55, 9)
  })
})
