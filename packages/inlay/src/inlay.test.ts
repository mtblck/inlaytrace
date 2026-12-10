/**
 * The shared-edge tracer and the fitter behind it. The properties that matter:
 * shapes tile the image exactly (no gaps, no overlaps), straight edges come out
 * as single lines with sharp corners, and round things stay round.
 */
import { describe, expect, it } from 'vitest'
import { fitChain, line, pointAt, snapLines, type Cubic } from './fit'
import { parsePath, type Pt } from './path'
import { gunzipSync } from 'fflate'
import { SAMPLE_CAPS } from './fixtures/sample-caps'
import { bridgeFeet, faintStrokes, mergeLabels, otsu, ownShades, settleEdges, toSvg, traceInlay } from './inlay'

type Paint = (x: number, y: number) => [number, number, number, number?]

/** Rasterise with 4×4 supersampling, so edges are anti-aliased like real art. */
function raster(w: number, h: number, paint: Paint) {
  const px = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const acc = [0, 0, 0, 0]
      for (let sy = 0; sy < 4; sy++)
        for (let sx = 0; sx < 4; sx++) {
          const [r, g, b, a = 255] = paint(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4)
          acc[0] += r
          acc[1] += g
          acc[2] += b
          acc[3] += a
        }
      px.set(acc.map((v) => Math.round(v / 16)), (y * w + x) * 4)
    }
  return px
}

/** Enlarged 2× with bilinear smoothing, as a browser draws an image at twice its size. */
function enlarge2(px: Uint8Array, w: number, h: number) {
  const out = new Uint8Array(4 * w * h * 4)
  const at = (x: number, y: number, c: number) => px[(Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))) * 4 + c]
  for (let Y = 0; Y < 2 * h; Y++)
    for (let X = 0; X < 2 * w; X++) {
      const sx = (X + 0.5) / 2 - 0.5
      const sy = (Y + 0.5) / 2 - 0.5
      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      const fx = sx - x0
      const fy = sy - y0
      for (let c = 0; c < 4; c++)
        out[(Y * 2 * w + X) * 4 + c] = Math.round((1 - fy) * ((1 - fx) * at(x0, y0, c) + fx * at(x0 + 1, y0, c)) + fy * ((1 - fx) * at(x0, y0 + 1, c) + fx * at(x0 + 1, y0 + 1, c)))
    }
  return out
}

const RED: [number, number, number] = [214, 64, 32]
const BLUE: [number, number, number] = [32, 59, 78]
const CREAM: [number, number, number] = [243, 237, 225]
const hex = (c: number[]) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`

/** Signed area of a path (outline minus holes), with curves sampled finely. */
function area(d: string) {
  let total = 0
  for (const s of parsePath(d)) {
    const pts: Pt[] = []
    s.nodes.forEach((n, i) => {
      const m = s.nodes[(i + 1) % s.nodes.length]
      const c: Cubic = [n, n.out ?? n, m.in ?? m, m]
      for (let k = 0; k < 16; k++) pts.push(pointAt(c, k / 16))
    })
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]
      const b = pts[(i + 1) % pts.length]
      total += a.x * b.y - b.x * a.y
    }
  }
  return total / 2
}

const pathsOf = (svg: string) => [...svg.matchAll(/<path d="([^"]*)" fill="([^"]*)"/g)].map((m) => ({ d: m[1], fill: m[2] }))
const segments = (d: string) => (d.match(/[LC]/g) ?? []).length

describe('fitting', () => {
  it('a square drawn as a pixel staircase comes back as four straight lines with sharp corners', () => {
    // A square tilted 20°, as the pixel-corner staircase a tracer would walk.
    const ang = (20 * Math.PI) / 180
    const corners = [0, 1, 2, 3].map((k) => ({ x: 50 + 30 * Math.cos(ang + (k * Math.PI) / 2), y: 50 + 30 * Math.sin(ang + (k * Math.PI) / 2) }))
    const pts: Pt[] = []
    for (let k = 0; k < 4; k++) {
      const a = corners[k]
      const b = corners[(k + 1) % 4]
      for (let t = 0; t < 1; t += 1 / 60) pts.push({ x: Math.round(a.x + (b.x - a.x) * t), y: Math.round(a.y + (b.y - a.y) * t) })
    }
    const cubics = fitChain(pts, true, { tolerance: 1, cornerAngle: 60 })
    expect(cubics).toHaveLength(4)
    for (const c of cubics) {
      const nearest = Math.min(...corners.map((k) => Math.hypot(k.x - c[0].x, k.y - c[0].y)))
      expect(nearest).toBeLessThan(1) // corners land on the real corners, not a rounded approximation
    }
  })

  it('a circle stays a few smooth curves with no corners', () => {
    const pts: Pt[] = []
    for (let a = 0; a < 2 * Math.PI; a += 0.01) pts.push({ x: Math.round(60 + 40 * Math.cos(a)), y: Math.round(60 + 40 * Math.sin(a)) })
    const cubics = fitChain(pts, true, { tolerance: 1, cornerAngle: 60 })
    expect(cubics.length).toBeGreaterThanOrEqual(2)
    expect(cubics.length).toBeLessThanOrEqual(8)
    for (const c of cubics) for (let t = 0; t <= 1; t += 0.1) {
      const p = pointAt(c, t)
      expect(Math.abs(Math.hypot(p.x - 60, p.y - 60) - 40)).toBeLessThan(1.2)
    }
  })

  it('an open chain keeps its ends exactly where they were', () => {
    const pts = Array.from({ length: 40 }, (_, i) => ({ x: i, y: Math.round(i * 0.3) }))
    const cubics = fitChain(pts, false, { tolerance: 1, cornerAngle: 60 })
    expect(cubics[0][0]).toEqual(pts[0])
    expect(cubics[cubics.length - 1][3]).toEqual(pts[39])
    expect(cubics).toHaveLength(1) // and a straight run is one segment
  })
})

describe('snapping lines', () => {
  const P = (x: number, y: number): Pt => ({ x, y })
  const loop = (pts: Pt[]) => pts.map((p, i) => line(p, pts[(i + 1) % pts.length]))

  it('makes a rectangle fitted half a degree off square exactly square', () => {
    const out = snapLines(loop([P(10, 10), P(60, 10.4), P(59.6, 40), P(10.3, 39.8)]), true)
    for (const [a, , , b] of out) expect(Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeLessThan(1e-9)
    expect(out[0][0].y).toBeCloseTo(10.2)
    expect(out[1][0].x).toBeCloseTo(59.8)
  })

  it('turns a line about the end of an open chain, which stays where it was', () => {
    const out = snapLines([line(P(0, 0), P(40, 0.3)), line(P(40, 0.3), P(40.2, 40))], false)
    expect(out.map((c) => [c[0], c[3]])).toEqual([
      [P(0, 0), P(40.2, 0)],
      [P(40.2, 0), P(40.2, 40)],
    ])
  })

  it('makes consecutive lines in one direction one line', () => {
    const out = snapLines([line(P(0, 0), P(30, 0.2)), line(P(30, 0.2), P(60, 0.5)), line(P(60, 0.5), P(60.3, 40))], false)
    expect(out.map((c) => [c[0], c[3]])).toEqual([
      [P(0, 0), P(60.3, 0)],
      [P(60.3, 0), P(60.3, 40)],
    ])
  })

  it("keeps a run across a closed loop's start as one line", () => {
    // The loop starts halfway along its top edge, so that edge is its first line and its last.
    const out = snapLines(loop([P(30, 10), P(60, 10.2), P(60.2, 40), P(10, 40.1), P(10.1, 10.1)]), true)
    expect(out).toHaveLength(4)
    for (let k = 0; k < 4; k++) expect(out[k][3]).toEqual(out[(k + 1) % 4][0])
    for (const [a, , , b] of out) expect(Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeLessThan(1e-9)
  })

  it("keeps a needle's two sides apart", () => {
    const needle = loop([P(0, 0), P(60, 0.7), P(0, 1.4), P(-20, 30)])
    const area = (cs: Cubic[]) => cs.reduce((a, [p, , , q]) => a + p.x * q.y - q.x * p.y, 0) / 2
    expect(snapLines(needle, true)).toEqual(needle)
  })

  it('turns the handle of a curve beside a snapped line with it', () => {
    const out = snapLines([line(P(0, 0), P(40, 0.4)), [P(40, 0.4), P(50, 0.5), P(60, 5), P(60, 15)]], false)
    const [a, h] = out[1]
    expect(Math.abs(h.y - a.y)).toBeLessThan(1e-9) // leaves along the now level line, still smooth
  })

  it("snaps every line it can, however many it can't", () => {
    // Five long sides each 0.9° off, too far to snap, and one short one that can.
    const far = [0, 1, 2, 3, 4].flatMap((i) => [line(P(i * 300, 0), P(i * 300 + 200, 3.1)), line(P(i * 300 + 200, 3.1), P(i * 300 + 300, 0))])
    const near = [...far, line(P(1500, 0), P(1540, 0.3)), line(P(1540, 0.3), P(1540.2, 40))]
    const out = snapLines(near, false)
    const [a, , , b] = out[out.length - 2]
    expect(b.y).toBeCloseTo(a.y)
    expect(out[out.length - 1][3].x).toBeCloseTo(1540.2)
    expect(out[0]).toEqual(far[0])
  })

  it('leaves a line drawn at a slant, a curve, and a line pinned at both ends', () => {
    const slant = loop([P(10, 10), P(60, 12), P(35, 40)])
    expect(snapLines(slant, true)).toEqual(slant)
    const pinned = [line(P(0, 0), P(40, 0.3))]
    expect(snapLines(pinned, false)).toEqual(pinned)
    const curve: Cubic[] = [[P(0, 0), P(10, 5), P(30, 5), P(40, 0.2)]]
    expect(snapLines(curve, false)).toEqual(curve)
  })
})

describe('the shapes Matt reported (#19)', () => {
  const opts = { tolerance: 1, cornerAngle: 45, speckle: 2 }
  const GREEN: [number, number, number] = [47, 105, 81]
  const pal = { mode: 'palette' as const, palette: [hex(GREEN), hex(CREAM)] }
  const creamPath = (svg: string) => pathsOf(svg).find((p) => p.fill === hex(CREAM))!.d

  /** Every fitted point's distance from a reference outline, worst case. */
  function worstOff(d: string, distanceTo: (p: Pt) => number) {
    let worst = 0
    for (const s of parsePath(d))
      s.nodes.forEach((n, i) => {
        const m = s.nodes[(i + 1) % s.nodes.length]
        const c: Cubic = [n, n.out ?? n, m.in ?? m, m]
        for (let k = 0; k <= 16; k++) worst = Math.max(worst, distanceTo(pointAt(c, k / 16)))
      })
    return worst
  }

  it('a stroke with round ends keeps them round: no hook, no flat cut', () => {
    // 8 px wide, round caps, like the arc on the sample badge.
    const capsule = (p: Pt) => Math.abs(Math.hypot(p.x - Math.max(20, Math.min(100, p.x)), p.y - 20.3) - 4)
    const px = raster(120, 40, (x, y) => (capsule({ x, y }) < 4 && Math.hypot(x - Math.max(20, Math.min(100, x)), y - 20.3) < 4 ? CREAM : GREEN))
    const d = creamPath(traceInlay(px, 120, 40, { ...opts, ...pal }))
    expect(worstOff(d, capsule)).toBeLessThan(0.75)
    // Two straight sides (one may be the closing Z), each end drawn as curves.
    const sub = parsePath(d)[0]
    const straight = sub.nodes.filter((n, i) => !n.out && !sub.nodes[(i + 1) % sub.nodes.length].in).length
    expect(straight).toBe(2)
    expect(sub.nodes.length).toBeLessThanOrEqual(8)
  })

  it('a stroke with square ends keeps its four corners', () => {
    const px = raster(120, 40, (x, y) => (x > 20 && x < 100 && Math.abs(y - 20.3) < 4 ? CREAM : GREEN))
    const d = creamPath(traceInlay(px, 120, 40, { ...opts, ...pal }))
    expect(d).not.toMatch(/C/)
    expect(parsePath(d)[0].nodes).toHaveLength(4) // the fourth side is the closing Z
  })

  it('an acute peak where three colors meet stays one sharp point', () => {
    // A narrow snow-cap wedge (about 50°) poking into a disc, over a third colour.
    const w = 80
    const h = 60
    const tip = { x: 40, y: 12 }
    const inWedge = (x: number, y: number) => y > tip.y && Math.abs(x - tip.x) < (y - tip.y) * 0.47
    const px = raster(w, h, (x, y) => (inWedge(x, y) ? CREAM : Math.hypot(x - 52, y - 4) < 16 ? RED : BLUE))
    const svg = traceInlay(px, w, h, { ...opts, mode: 'palette', palette: [hex(CREAM), hex(RED), hex(BLUE)] })
    const d = pathsOf(svg).find((p) => p.fill === hex(CREAM))!.d
    // Its topmost node is the tip itself, within a pixel, and nothing pokes above it.
    const nodes = parsePath(d).flatMap((s) => s.nodes)
    const top = nodes.reduce((a, b) => (b.y < a.y ? b : a))
    expect(Math.hypot(top.x - tip.x, top.y - tip.y)).toBeLessThan(1.5) // a 50° tip is pixel-limited
    expect(worstOff(d, (p) => Math.max(0, tip.y - p.y))).toBeLessThan(0.5)
  })

  it('never stacks nodes: none within 3 px of the next, on the real sample', () => {
    // The sample's snow caps as the app traces them (JPEG q72): junctions,
    // a peak inside the sun, a 15° sliver corner.
    const { width: w, height: h, gz } = SAMPLE_CAPS
    const px = gunzipSync(Uint8Array.from(atob(gz), (c) => c.charCodeAt(0)))
    const palette = ['#f4ece1', '#203b4e', '#d9542b', '#2e6a50', '#e9a13b']
    const svg = traceInlay(px, w, h, { tolerance: 1, cornerAngle: 45, speckle: 8, mode: 'palette', palette })
    const close: string[] = []
    for (const p of pathsOf(svg))
      for (const s of parsePath(p.d))
        s.nodes.forEach((a, i) => {
          const b = s.nodes[(i + 1) % s.nodes.length]
          if (Math.hypot(a.x - b.x, a.y - b.y) < 3) close.push(`${a.x},${a.y}`)
        })
    expect(close).toEqual([])
  })

  it('merging a color removes the edge between the two', () => {
    // Red and blue squares side by side on cream: merged, one red rectangle.
    const w = 80
    const h = 50
    const px = raster(w, h, (x, y) => (y > 10 && y < 40 && x > 10 && x < 70 ? (x < 40 ? RED : BLUE) : CREAM))
    const palette = [hex(CREAM), hex(RED), hex(BLUE)]
    const merged = pathsOf(traceInlay(px, w, h, { ...opts, mode: 'palette', palette, merge: { [hex(BLUE)]: hex(RED) } }))
    expect(merged.map((p) => p.fill).sort()).toEqual([hex(CREAM), hex(RED)].sort())
    const red = merged.find((p) => p.fill === hex(RED))!
    expect(Math.abs(area(red.d))).toBeCloseTo(60 * 30, -1) // the whole 60 × 30 block
    expect(parsePath(red.d).flatMap((x) => x.nodes)).toHaveLength(4) // one rectangle: no seam left inside it
  })

  it('follows merge chains and ignores loops', () => {
    const labels = new Int32Array([0, 1, 2, 3])
    mergeLabels(labels, ['#a', '#b', '#c', ''], { '#a': '#b', '#b': '#c' })
    expect([...labels]).toEqual([2, 2, 2, 3])
    // a → b → c with b missing from this palette still lands on c; with c missing too, a stays.
    const gap = new Int32Array([0, 1])
    mergeLabels(gap, ['#a', '#c'], { '#a': '#b', '#b': '#c' })
    expect([...gap]).toEqual([1, 1])
    const none = new Int32Array([0])
    mergeLabels(none, ['#a'], { '#a': '#b' })
    expect([...none]).toEqual([0])
    const loop = new Int32Array([0, 1])
    mergeLabels(loop, ['#a', '#b'], { '#a': '#b', '#b': '#a' })
    expect([...loop]).toEqual([0, 1]) // a cycle (which the UI can't make) leaves both alone rather than hanging
  })

  it('a circle is four curves, the way it would be drawn by hand', () => {
    const px = raster(100, 100, (x, y) => (Math.hypot(x - 50, y - 50) < 30 ? CREAM : GREEN))
    const d = creamPath(traceInlay(px, 100, 100, { ...opts, ...pal }))
    expect(segments(d)).toBe(4)
    expect(worstOff(d, (p) => Math.abs(Math.hypot(p.x - 50, p.y - 50) - 30))).toBeLessThan(0.5)
  })
})

describe('shared-edge tracer', () => {
  const opts = { tolerance: 1, cornerAngle: 60, speckle: 4 }

  it('tiles the image exactly: no gaps, no overlaps', () => {
    // Three colours meeting at junctions, with a diagonal edge and a disc.
    const w = 120
    const h = 90
    const px = raster(w, h, (x, y) => ((x - 80) ** 2 + (y - 40) ** 2 < 22 ** 2 ? RED : y > 0.4 * x + 30 ? BLUE : CREAM))
    const svg = traceInlay(px, w, h, { ...opts, mode: 'palette', palette: [hex(CREAM), hex(RED), hex(BLUE)] })
    const total = pathsOf(svg).reduce((s, p) => s + area(p.d), 0)
    expect(Math.abs(Math.abs(total) - w * h) / (w * h)).toBeLessThan(0.002)
  })

  it('straight edges are single lines, and shared by both neighbors', () => {
    const w = 100
    const h = 80
    // Two colours split by a slanted straight line.
    const px = raster(w, h, (x, y) => (y > 0.5 * x + 15 ? BLUE : CREAM))
    const paths = pathsOf(traceInlay(px, w, h, { ...opts, mode: 'palette', palette: [hex(CREAM), hex(BLUE)] }))
    expect(paths).toHaveLength(2)
    // Each shape is a polygon: the slanted edge plus image edges, all straight.
    for (const p of paths) {
      expect(p.d).not.toMatch(/C/)
      expect(segments(p.d)).toBeLessThanOrEqual(5)
    }
    // The slanted edge's two inner points are identical in both shapes.
    const inner = (d: string) => (d.match(/-?\d+(?:\.\d+)?\s-?\d+(?:\.\d+)?/g) ?? []).filter((s) => !/(^|\s)(0|100|80)(\s|$)/.test(` ${s} `.replace(/\s+/g, ' ')))
    expect(new Set(inner(paths[0].d))).toEqual(new Set(inner(paths[1].d)))
  })

  it('merges specks below the size limit and keeps them above it', () => {
    const w = 40
    const h = 40
    const px = raster(w, h, (x, y) => (x >= 20 && x < 22 && y >= 20 && y < 22 ? BLUE : CREAM))
    const pal = { mode: 'palette' as const, palette: [hex(CREAM), hex(BLUE)] }
    // A dot that stands out stays from speckle^2.5 / 90 px (1.5 px at least): this 4 px one up to speckle 10 (3.5 px), not at 11 (4.4 px).
    expect(pathsOf(traceInlay(px, w, h, { ...opts, ...pal, speckle: 11 }))).toHaveLength(1)
    expect(pathsOf(traceInlay(px, w, h, { ...opts, ...pal, speckle: 10 }))).toHaveLength(2)
    expect(pathsOf(traceInlay(px, w, h, { ...opts, ...pal, speckle: 3 }))).toHaveLength(2)
    expect(pathsOf(traceInlay(px, w, h, { ...opts, ...pal, speckle: 1 }))).toHaveLength(2)
  })

  it('keeps a hairline that labels as dashes as one line, at the default speck size', () => {
    const w = 60
    const h = 40
    // 0.75 px wide at 30°: where it crosses a pixel's corner, the pixel stays nearer the paper.
    const [ax, ay, bx, by] = [8, 8, 50, 8 + 42 * Math.tan(Math.PI / 6)]
    const len = Math.hypot(bx - ax, by - ay)
    const onLine = (x: number, y: number) => {
      const t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len ** 2
      return t >= 0 && t <= 1 && Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / len < 0.375
    }
    const px = raster(w, h, (x, y) => (onLine(x, y) ? BLUE : CREAM))
    const pal = { mode: 'palette' as const, palette: [hex(CREAM), hex(BLUE)] }
    const ink = pathsOf(traceInlay(px, w, h, { ...opts, ...pal, speckle: 8 })).filter((p) => p.fill === hex(BLUE))
    expect(ink).toHaveLength(1)
    expect(parsePath(ink[0].d)).toHaveLength(1)
    const xs = parsePath(ink[0].d)[0].nodes.map((n) => n.x)
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(36)
  })

  it('measures specks in the pixels of the image as given when it was enlarged', () => {
    // A 3 × 3 blob barely off the paper: under a 4 × 4 speck at its own size.
    const DIM: [number, number, number] = [CREAM[0] - 12, CREAM[1] - 12, CREAM[2] - 12]
    const pal = { mode: 'palette' as const, palette: [hex(CREAM), hex(DIM)] }
    const at = (k: number) => raster(40 * k, 40 * k, (x, y) => (x >= 20 * k && x < 23 * k && y >= 20 * k && y < 23 * k ? DIM : CREAM))
    expect(pathsOf(traceInlay(at(1), 40, 40, { ...opts, ...pal, speckle: 4 }))).toHaveLength(1)
    // Enlarged 2×, it is 36 px: past 16 px, but not past the 64 px a 4 × 4 speck is at that size.
    expect(pathsOf(traceInlay(at(2), 80, 80, { ...opts, ...pal, speckle: 4 }))).toHaveLength(2)
    expect(pathsOf(traceInlay(at(2), 80, 80, { ...opts, ...pal, speckle: 4, scale: 2 }))).toHaveLength(1)
    // Past 2× (a small image the app enlarged and blurred) the sizes stay as traced.
    expect(pathsOf(traceInlay(at(4), 160, 160, { ...opts, ...pal, speckle: 4, scale: 4 }))).toHaveLength(2)
  })

  it('keeps a dot that stands out when the same image is enlarged 2×', () => {
    // A dark dot 3.6 px across on cream: under a 10 × 10 speck, but a mark, kept from 3.5 px (speckle^2.5 / 90).
    const pal = { mode: 'palette' as const, palette: [hex(CREAM), hex(BLUE)] }
    const px = raster(40, 40, (x, y) => ((x - 20.3) ** 2 + (y - 20.3) ** 2 < 1.8 ** 2 ? BLUE : CREAM))
    expect(pathsOf(traceInlay(px, 40, 40, { ...opts, ...pal, speckle: 10 }))).toHaveLength(2)
    // Enlarged, it is judged at the size it is traced at, not against a floor grown four times with the speck size.
    expect(pathsOf(traceInlay(enlarge2(px, 40, 40), 80, 80, { ...opts, ...pal, speckle: 10, scale: 2 }))).toHaveLength(2)
  })

  // A small face: skin on yellow inside a navy outline 1.5 px wide, with a dark brown eye 2 px across.
  const SKIN: [number, number, number] = [243, 194, 140]
  const YELLOW: [number, number, number] = [237, 187, 60]
  const NAVY: [number, number, number] = [20, 30, 70]
  const BROWN: [number, number, number] = [35, 28, 18]
  const face = (eye: { x: number; y: number; r?: number }) => (x: number, y: number) => {
    const r = Math.hypot(x - 20, y - 20)
    return r > 13.5 ? YELLOW : r > 12 ? NAVY : Math.hypot(x - eye.x, y - eye.y) < (eye.r ?? 1) ? BROWN : SKIN
  }
  const facePalette = { mode: 'palette' as const, palette: [hex(SKIN), hex(YELLOW), hex(NAVY), hex(BROWN)] }

  it("keeps a small face's eye that lies within reach of the face's outline", () => {
    // A pixel of skin between the eye and the outline, which is in another dark ink: everything 2 px round the eye
    // is no longer the one skin, but the outline is of the eye's kind, and the eye stays.
    const px = raster(40, 40, face({ x: 20, y: 10 }))
    const fills = pathsOf(traceInlay(px, 40, 40, { ...opts, ...facePalette })).map((p) => p.fill)
    expect(fills).toContain(hex(BROWN))
    // In the middle of the face it stayed before as well.
    expect(pathsOf(traceInlay(raster(40, 40, face({ x: 20, y: 20 })), 40, 40, { ...opts, ...facePalette })).map((p) => p.fill)).toContain(hex(BROWN))
  })

  it('draws an eye blurred into a mid-tone in the dark ink it is a blend of', () => {
    // Enlarged 2×, the eye's pixels are mostly the way from the skin to the brown, and an orange in the palette lies
    // on that way: the eye was kept, or lost, as an orange speck. It is drawn in the brown.
    const ORANGE: [number, number, number] = [164, 85, 30]
    const px = enlarge2(raster(40, 40, face({ x: 20, y: 20 })), 40, 40)
    const fills = pathsOf(traceInlay(px, 80, 80, { ...opts, ...facePalette, palette: [...facePalette.palette, hex(ORANGE)], scale: 2 })).map((p) => p.fill)
    expect(fills).toContain(hex(BROWN))
    expect(fills).not.toContain(hex(ORANGE))
    // Smaller and off the pixel grid, its core is a speck of brown among specks of orange: one eye (`keepGlints`).
    const off = enlarge2(raster(40, 40, face({ x: 20.25, y: 20.25, r: 0.8 })), 40, 40)
    const offFills = pathsOf(traceInlay(off, 80, 80, { ...opts, ...facePalette, palette: [...facePalette.palette, hex(ORANGE)], scale: 2 })).map((p) => p.fill)
    expect(offFills).toContain(hex(BROWN))
    expect(offFills).not.toContain(hex(ORANGE))
  })

  it("keeps an eye beside a stray pixel of another colour that merges into the skin", () => {
    // The green pixel is noise: it merges into the skin, and once it has, the ring round the eye is all skin.
    const GREEN: [number, number, number] = [150, 200, 150]
    const paint = face({ x: 20, y: 20 })
    const px = raster(40, 40, (x, y) => (x >= 20 && x < 21 && y >= 22 && y < 23 ? GREEN : paint(x, y)))
    for (const speckle of [2, 3, 4]) {
      const fills = pathsOf(traceInlay(px, 40, 40, { ...opts, ...facePalette, palette: [...facePalette.palette, hex(GREEN)], speckle })).map((p) => p.fill)
      expect(fills, `speckle ${speckle}`).toContain(hex(BROWN))
      expect(fills, `speckle ${speckle}`).not.toContain(hex(GREEN))
    }
  })

  it('still clears a blend of a line that lies beside the line, however dark', () => {
    // A 2 × 2 blob of a mid-tone 1 px below a navy bar on white: a smudge of the bar, not a mark beside it.
    const MID: [number, number, number] = [137, 142, 162]
    const px = raster(40, 40, (x, y) => (x >= 8 && x < 32 && y >= 10 && y < 14 ? NAVY : x >= 19 && x < 21 && y >= 15 && y < 17 ? MID : [255, 255, 255]))
    for (const speckle of [4, 8]) {
      const fills = pathsOf(traceInlay(px, 40, 40, { ...opts, mode: 'palette', palette: ['#ffffff', hex(NAVY), hex(MID)], speckle })).map((p) => p.fill)
      expect(fills, `speckle ${speckle}`).not.toContain(hex(MID))
    }
  })

  it('judges an anti-aliased drawing enlarged 2× as saved without loss, so a faint mark on it stays', () => {
    // A navy bar and a pale grey dot 3 px across on white, anti-aliased, then enlarged 2×: every edge a 2 px blend.
    const GREY: [number, number, number] = [226, 226, 234]
    const px = enlarge2(raster(60, 60, (x, y) => ((x - 45) ** 2 + (y - 45) ** 2 < 1.5 ** 2 ? GREY : x >= 10.3 && x < 30.7 && y >= 12.25 && y < 44.6 ? [30, 60, 140] : [255, 255, 255])), 60, 60)
    const o = { ...opts, mode: 'palette' as const, palette: ['#ffffff', '#1e3c8c', hex(GREY)], speckle: 4, scale: 2 }
    // The dot is 0.07 from the white (OKLab): a mark in a lossless image, noise in a JPEG (0.15).
    expect(pathsOf(traceInlay(px, 120, 120, o)).map((p) => p.fill)).toContain(hex(GREY))
  })

  it('merges a speck no different from what is around it, however large the gap in the palette', () => {
    const w = 40
    const h = 40
    // Labelled blue by the palette, but measured barely off the cream: noise, not a mark.
    const px = raster(w, h, (x, y) => (x >= 20 && x < 22 && y >= 20 && y < 22 ? [CREAM[0] - 6, CREAM[1] - 6, CREAM[2] - 4] : CREAM))
    const pal = { mode: 'palette' as const, palette: [hex(CREAM), hex([CREAM[0] - 6, CREAM[1] - 6, CREAM[2] - 4])] }
    expect(pathsOf(traceInlay(px, w, h, { ...opts, ...pal, speckle: 3 }))).toHaveLength(1)
  })

  it('never draws transparent pixels', () => {
    const w = 40
    const h = 40
    const px = raster(w, h, (x, y) => ((x - 20) ** 2 + (y - 20) ** 2 < 100 ? [...RED, 255] : [0, 0, 0, 0]))
    const paths = pathsOf(traceInlay(px, w, h, { ...opts, mode: 'palette', palette: [hex(RED)] }))
    expect(paths).toHaveLength(1)
    expect(Math.abs(area(paths[0].d)) / (Math.PI * 100)).toBeCloseTo(1, 1) // within 5%
  })

  it('line art draws only the ink, with holes cut', () => {
    const w = 60
    const h = 60
    // A thick dark ring on white.
    const px = raster(w, h, (x, y) => {
      const r = Math.hypot(x - 30, y - 30)
      return r < 22 && r > 12 ? [20, 20, 20] : [250, 250, 250]
    })
    const paths = pathsOf(traceInlay(px, w, h, { ...opts, mode: 'binary', threshold: 128 }))
    expect(paths).toHaveLength(1)
    expect(parsePath(paths[0].d)).toHaveLength(2) // outline and hole
    expect(Math.abs(area(paths[0].d)) / (Math.PI * (22 ** 2 - 12 ** 2))).toBeCloseTo(1, 1)
  })

  it('keeps a thin rule inside the image', () => {
    // 1–2 px rules (a screenshot's borders) end in two corners a pixel or two
    // apart whose sides run parallel. Their sides' meeting point is far off, and
    // once shot 300 px past the image edge.
    const w = 160
    const h = 120
    for (const width of [1, 2, 3]) {
      const px = raster(w, h, (x, y) => (Math.abs(x - 80) < width / 2 || (Math.abs(y - 40) < width / 2 && x > 20 && x < 140) ? [20, 20, 20] : [250, 250, 250]))
      for (const d of pathsOf(traceInlay(px, w, h, { ...opts, mode: 'binary', threshold: 128 })).map((p) => p.d))
        for (const s of parsePath(d))
          for (const n of s.nodes) for (const q of [n, n.in, n.out]) if (q) expect([width, q.x > -2 && q.x < w + 2 && q.y > -2 && q.y < h + 2]).toEqual([width, true])
    }
  })

  it('keeps a painted line between two dark shapes when it is marked', () => {
    // Dark grey on both sides of a near-black line 1 px wide: close enough in
    // colour that, unmarked, the line folds in as a sliver and the sides join.
    const w = 60
    const h = 40
    const px = raster(w, h, (x) => (x >= 29 && x < 30 ? [3, 2, 1] : [20, 19, 20]))
    const lines = new Uint8Array(w * h).map((_, i) => (i % w === 29 ? 1 : 0))
    const o = { ...opts, mode: 'palette' as const, palette: ['#030201', '#141314'] }
    expect(pathsOf(traceInlay(px, w, h, o)).map((p) => p.fill)).toEqual(['#141314'])
    expect(pathsOf(traceInlay(px, w, h, { ...o, lines })).map((p) => p.fill).sort()).toEqual(['#030201', '#141314', '#141314'])
  })

  it('joins the pieces of one marked line, and folds a short one', () => {
    // A line labelled as two dark shades along its length: the lower one is
    // nearer the sides than the upper, but joins the line, not a side.
    const w = 60
    const h = 40
    const px = raster(w, h, (x, y) => (x >= 29 && x < 30 ? (y < 20 ? [3, 2, 1] : [11, 9, 8]) : [20, 19, 20]))
    const lines = new Uint8Array(w * h).map((_, i) => (i % w === 29 ? 1 : 0))
    const o = { ...opts, mode: 'palette' as const, palette: ['#030201', '#0b0908', '#141314'] }
    const fills = pathsOf(traceInlay(px, w, h, { ...o, lines })).map((p) => p.fill)
    expect(fills.filter((f) => f === '#141314')).toHaveLength(2)
    expect(fills.filter((f) => f !== '#141314')).toHaveLength(1)
    // Nor into a piece in the colour of the sides it parts: a near-black line
    // between two dark grey sides, continued below (between paler sides) in
    // that dark grey, would carry the grey across and join the sides.
    const tall = 41
    const sided = raster(w, tall, (x, y) => (x >= 29 && x < 30 ? (y < 20 ? [3, 2, 1] : [20, 19, 20]) : y < 20 ? [20, 19, 20] : [60, 58, 60]))
    const mid = new Uint8Array(w * tall).map((_, i) => (i % w === 29 ? 1 : 0))
    const parted = pathsOf(traceInlay(sided, w, tall, { ...o, palette: ['#030201', '#141314', '#3c3a3c'], lines: mid })).map((p) => p.fill)
    expect(parted).toContain('#030201')
    // Marked but only 10 px long: too short to part anything, so it folds in.
    const short = raster(w, h, (x, y) => (x >= 29 && x < 30 && y >= 15 && y < 25 ? [3, 2, 1] : [20, 19, 20]))
    const mark = new Uint8Array(w * h).map((_, i) => (i % w === 29 && i >= 15 * w && i < 25 * w ? 1 : 0))
    expect(pathsOf(traceInlay(short, w, h, { ...o, palette: ['#030201', '#141314'], lines: mark })).map((p) => p.fill)).toEqual(['#141314'])
  })

  it('Otsu splits two populations between them', () => {
    const lum = new Uint8Array([...Array(50).fill(30), ...Array(50).fill(220)])
    const t = otsu(lum, new Uint8Array(100).fill(1))
    expect(t).toBeGreaterThan(30)
    expect(t).toBeLessThanOrEqual(220)
  })
})

describe('toSvg', () => {
  it("keeps a caller's color inside its attribute", () => {
    const svg = toSvg({ width: 2, height: 2, paths: [{ d: 'M0 0L2 0L2 2Z', fill: '#fff" onload="alert(1)' }, { d: 'M0 0L2 2', fill: '<x>', stroke: 1 }] })
    expect(svg).not.toContain('" onload')
    expect(svg).toContain('fill="#fff&quot; onload=&quot;alert(1)"')
    expect(svg).toContain('stroke="&lt;x>"')
  })
})

describe('edges between pixels', () => {
  it.each([false, true])('places straight edges from the anti-aliasing of a lossless image (exact shapes: %s)', (shapes) => {
    // A rectangle whose sides fall inside pixels, rendered with exact coverage.
    const [w, h, X0, X1, Y0, Y1] = [60, 60, 10.3, 40.7, 12.25, 44.6]
    const img = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const t = Math.max(0, Math.min(x + 1, X1) - Math.max(x, X0)) * Math.max(0, Math.min(y + 1, Y1) - Math.max(y, Y0))
        img.set([255 - t * 225, 255 - t * 195, 255 - t * 115, 255], (y * w + x) * 4)
      }
    const svg = traceInlay(img, w, h, { mode: 'palette', palette: ['#ffffff', '#1e3c8c'], speckle: 2, tolerance: 0.75, cornerAngle: 60, shapes })
    const d = svg.match(/<path d="([^"]*)" fill="#1e3c8c"/)![1]
    const nums = [...d.matchAll(/-?\d+(\.\d+)?/g)].map((m) => Number(m[0]))
    const xs = nums.filter((_, i) => i % 2 === 0)
    const ys = nums.filter((_, i) => i % 2 === 1)
    // On the pixel grid the sides were at 10, 41, 12 and 45, and the corners rounded.
    for (const [got, want] of [
      [Math.min(...xs), X0],
      [Math.max(...xs), X1],
      [Math.min(...ys), Y0],
      [Math.max(...ys), Y1],
    ])
      expect(Math.abs(got - want)).toBeLessThan(0.1)
    expect(d).not.toContain('C')
  })

  /** A rectangle as a lossy file holds it: its edges spread over three pixels, and noise in every pixel. */
  const lossy = (ink: [number, number, number]) => {
    const [w, h, X0, X1, Y0, Y1] = [60, 60, 10.3, 40.7, 12.25, 44.6]
    const cover = new Float64Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) cover[y * w + x] = Math.max(0, Math.min(x + 1, X1) - Math.max(x, X0)) * Math.max(0, Math.min(y + 1, Y1) - Math.max(y, Y0))
    const blur = (src: Float64Array, step: number) => src.map((v, i) => 0.6 * v + 0.2 * (src[i - step] ?? v) + 0.2 * (src[i + step] ?? v))
    const soft = blur(blur(cover, 1), w)
    const img = new Uint8Array(w * h * 4)
    let seed = 7
    const noise = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 12
    for (let i = 0; i < w * h; i++) img.set([...ink.map((c) => Math.max(0, Math.min(255, Math.round(255 + soft[i] * (c - 255) + noise())))), 255], i * 4)
    const svg = traceInlay(img, w, h, { mode: 'palette', palette: ['#ffffff', hex(ink)], speckle: 2, tolerance: 0.75, cornerAngle: 60, shapes: true })
    const d = svg.match(new RegExp(`<path d="([^"]*)" fill="${hex(ink)}"`))![1]
    const nums = [...d.matchAll(/-?\d+(\.\d+)?/g)].map((m) => Number(m[0]))
    const xs = nums.filter((_, k) => k % 2 === 0)
    const ys = nums.filter((_, k) => k % 2 === 1)
    return { sides: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], want: [X0, X1, Y0, Y1] }
  }

  it('places them in a lossy image too, from the blend spread over the pixels around the edge', () => {
    const { sides, want } = lossy([30, 60, 140])
    // On the pixel grid they were 0.25 to 0.4 px off.
    sides.forEach((got, k) => expect(Math.abs(got - want[k])).toBeLessThan(0.15))
  })

  it.each([
    ['black', [0, 0, 0]],
    ['blue', [40, 70, 200]],
  ] as const)('places the edges of %s ink in line art, read by its brightness against the paper', (_, color) => {
    // A bar whose sides fall inside pixels.
    const [w, h, X0, X1, Y0, Y1] = [60, 60, 20.3, 28.9, 8.25, 50.6]
    const img = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const t = Math.max(0, Math.min(x + 1, X1) - Math.max(x, X0)) * Math.max(0, Math.min(y + 1, Y1) - Math.max(y, Y0))
        img.set([...color.map((c) => Math.round(255 + t * (c - 255))), 255], (y * w + x) * 4)
      }
    const svg = traceInlay(img, w, h, { mode: 'binary', threshold: 'auto', speckle: 2, tolerance: 1, cornerAngle: 45 })
    const d = svg.match(/<path d="([^"]*)"/)![1]
    const xs = [...d.matchAll(/-?\d+(\.\d+)?/g)].map((m) => Number(m[0])).filter((_, k) => k % 2 === 0)
    // On the pixel grid the sides were at 20 and 29: a bar 9 px wide for one of 8.6.
    expect(Math.abs(Math.min(...xs) - X0)).toBeLessThan(0.1)
    expect(Math.abs(Math.max(...xs) - X1)).toBeLessThan(0.1)
  })

  it('joins two straight sides where they cross, when their corner is too slight to be found as one', () => {
    // The outer corner of a hairline box as read from a JPEG: along the bottom, half a pixel cut off the
    // corner, then up the side.
    const P = (x: number, y: number) => ({ x, y })
    const fine = [
      ...Array.from({ length: 150 }, (_, k) => P(152.5 - k, 100.5 + 0.0003 * k)),
      P(1.87, 100.11),
      P(1.5, 99.89),
      P(0.98, 99.11),
      ...Array.from({ length: 150 }, (_, k) => P(0.97, 98.11 - k)),
    ]
    const out = fitChain(fine, false, { tolerance: 0.5, cornerAngle: 135 })
    // Joined at the end of the bottom side, a few px short of the corner, the upright side left its edge to get
    // there, and then snapped upright 1.4 px inside: the box's line was drawn at a quarter of its width.
    for (const c of out) for (const t of [0, 0.5, 1]) if (pointAt(c, t).y < 90) expect(Math.abs(pointAt(c, t).x - 0.97)).toBeLessThan(0.3)
  })

  it('moves a junction to where its edges cross, off its pixel corner', () => {
    // Cream above a level edge at y = 20.6; below it, red left and blue right of an upright edge at x = 30.4.
    const [w, h, X, Y] = [60, 50, 30.4, 20.6]
    const img = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const top = Math.max(0, Math.min(1, Y - y))
        const left = Math.max(0, Math.min(1, X - x))
        img.set([...[0, 1, 2].map((k) => Math.round(top * CREAM[k] + (1 - top) * (left * RED[k] + (1 - left) * BLUE[k]))), 255], (y * w + x) * 4)
      }
    const svg = traceInlay(img, w, h, { mode: 'palette', palette: [hex(CREAM), hex(RED), hex(BLUE)], speckle: 2, tolerance: 1, cornerAngle: 45 })
    const nodes = pathsOf(svg).flatMap((p) => parsePath(p.d).flatMap((s) => s.nodes))
    const off = Math.min(...nodes.map((n) => Math.hypot(n.x - X, n.y - Y)))
    // It was a pixel corner, (30, 21) or (31, 21): half a pixel away, and a kink at the end of each edge.
    expect(off).toBeLessThan(0.15)
  })

  it('but leaves them on the pixel grid between two colors as bright as each other, where a JPEG has blurred the color', () => {
    const { sides } = lossy([255, 255, 0])
    for (const got of sides) expect(got).toBe(Math.round(got))
  })
})

describe('a JPEG edge pixel that clean-up left on the wrong side', () => {
  // A dark leaf (0), a tan rim (1) and paper (2), as labelled after clean-up.
  const colors = ['#486026', '#d97e3e', '#ffffff']
  const drawn = [true, true, true]
  const LEAF = [72, 96, 38]
  const TAN = [217, 126, 62]
  const PAPER = [255, 255, 255]
  const map = (w: number, h: number, label: (x: number, y: number) => number, paint: (x: number, y: number, l: number) => number[]) => {
    const labels = new Int32Array(w * h)
    const rgba = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const l = label(x, y)
        labels[y * w + x] = l
        rgba.set([...paint(x, y, l), 255], (y * w + x) * 4)
      }
    return { labels, rgba }
  }
  const fills = [LEAF, TAN, PAPER]

  it('goes to the fill it is as dark as', () => {
    // The rim's first column is a dark brown, labelled like the rim: it cut one pixel into the leaf.
    const { labels, rgba } = map(24, 16, (x) => (x < 10 ? 0 : 1), (x, _y, l) => (x === 10 ? [138, 76, 3] : fills[l]))
    settleEdges(labels, rgba, 24, 16, colors, drawn)
    for (let y = 3; y < 13; y++) {
      expect(labels[y * 24 + 10]).toBe(0)
      expect(labels[y * 24 + 11]).toBe(1)
    }
  })

  it('stays where it is as bright as its own fill, or halfway', () => {
    const { labels, rgba } = map(24, 16, (x) => (x < 10 ? 0 : 1), (x, _y, l) => (x === 10 ? [150, 110, 50] : fills[l]))
    const before = labels.slice()
    settleEdges(labels, rgba, 24, 16, colors, drawn)
    expect(labels).toEqual(before)
  })

  it('leaves a thin line its pixels, however dark the fill beside it makes them', () => {
    // A tan line 2 px wide at a steep slant on the leaf, every pixel of it darkened.
    const on = (x: number, y: number) => x - Math.floor(y / 3) >= 8 && x - Math.floor(y / 3) < 10
    const { labels, rgba } = map(24, 18, (x, y) => (on(x, y) ? 1 : 0), (_x, _y, l) => (l === 1 ? [138, 76, 3] : LEAF))
    const before = labels.slice()
    settleEdges(labels, rgba, 24, 18, colors, drawn)
    expect(labels).toEqual(before)
  })

  it('stays at a corner where a third fill meets the two, unless it is a spur\'s tip', () => {
    // The rim ends against the leaf with paper above it: its dark corner pixel stays, where moving it would put a
    // jog in the junction; a one-pixel spur of the leaf poking along the rim's lower edge goes.
    const label = (x: number, y: number) => (y < 6 ? 2 : x < 10 || (x === 10 && y === 12) ? 0 : y < 12 ? 1 : 2)
    const { labels, rgba } = map(24, 18, label, (x, y, l) => (x === 10 && y === 6 ? [138, 76, 3] : x === 10 && y === 12 ? [250, 250, 250] : fills[l]))
    settleEdges(labels, rgba, 24, 18, colors, drawn)
    expect(labels[6 * 24 + 10]).toBe(1)
    expect(labels[12 * 24 + 10]).toBe(2)
  })
})


describe("a shape's outline where a thin stroke lands on it", () => {
  // A leaf (0) whose right edge runs down x = 20, paper (1) beside it, and a stem (2) 4 px wide that
  // lands on the edge from the right between y = 28 and y = 32. Junctions 100 and 101 are the foot's ends.
  type P = { x: number; y: number }
  const line = (x0: number, y0: number, x1: number, y1: number): P[] => {
    const n = Math.round(Math.hypot(x1 - x0, y1 - y0))
    return Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n }))
  }
  const scene = (foot: P[], above = line(20, 0, 20, 28), below = line(20, 32, 20, 60), top = line(20, 28, 50, 28), bottom = line(20, 32, 50, 32)) => {
    const chain = (pts: P[], left: number, right: number, from: number, to: number) => ({ pts, closed: false, left, right, from, to })
    return [chain(above, 1, 0, 1, 100), chain(foot, 2, 0, 100, 101), chain(below, 1, 0, 101, 2), chain(top, 1, 2, 100, 3), chain(bottom, 2, 1, 101, 4)]
  }
  // The foot as a JPEG leaves it: bulged 2 px into the stem.
  const bulge: P[] = [{ x: 20, y: 28 }, { x: 21, y: 28.5 }, { x: 22, y: 29 }, { x: 22, y: 30 }, { x: 22, y: 31 }, { x: 21, y: 31.5 }, { x: 20, y: 32 }]

  it('carries on as one curve through the foot, and every chain still ends at the junctions', () => {
    const chains = scene(bulge)
    const pts = chains.map((c) => c.pts)
    const { placed } = bridgeFeet(chains, pts, [pts[0], undefined, pts[2], undefined, undefined], 60, 60)
    const [above, foot, below, top, bottom] = placed.map((q) => q!)
    for (const q of foot) expect(Math.abs(q.x - 20)).toBeLessThan(0.25)
    for (const q of [...above, ...below]) expect(Math.abs(q.x - 20)).toBeLessThan(0.25)
    // Shapes still tile: the three chains at each junction share its point.
    expect(above[above.length - 1]).toEqual(foot[0])
    expect(top[0]).toEqual(foot[0])
    expect(below[0]).toEqual(foot[foot.length - 1])
    expect(bottom[0]).toEqual(foot[foot.length - 1])
    // The stem's edges run on straight to the leaf.
    expect(Math.abs(foot[0].y - 28)).toBeLessThan(1)
    expect(Math.abs(foot[foot.length - 1].y - 32)).toBeLessThan(1)
  })

  const untouched = (chains: ReturnType<typeof scene>, read: (P[] | undefined)[], w = 60, h = 60) => {
    const pts = chains.map((c) => c.pts)
    const { placed, coarse } = bridgeFeet(chains, pts, read, w, h)
    placed.forEach((q, k) => expect(q).toBe(pts[k]))
    expect(coarse.size).toBe(0)
  }

  it('leaves a real corner with a stem on it: the outline turns too far there', () => {
    // A leaf's tip: its edge comes in heading down and right, and leaves heading down and left.
    const chains = scene(bulge, line(0, 8, 20, 28), line(20, 32, 0, 52))
    untouched(chains, [chains[0].pts, undefined, chains[2].pts, undefined, undefined])
  })

  it('leaves a foot that ends on the image edge: moved off it, it left the edge in no shape (#355)', () => {
    // The image ends at y = 32, so the foot's lower junction is on its bottom edge.
    const chains = scene(bulge)
    untouched(chains, [chains[0].pts, undefined, chains[2].pts, undefined, undefined], 60, 32)
  })

  it('believes a foot that was read clean between pixels: a bar set into a notch stays in it', () => {
    const notch: P[] = [{ x: 20, y: 28 }, { x: 22.5, y: 28 }, ...line(22.5, 29, 22.5, 31), { x: 22.5, y: 32 }, { x: 20, y: 32 }]
    const chains = scene(notch)
    untouched(chains, chains.map((c) => c.pts))
  })

  it('leaves a short edge that no stroke lands on: the two edges that leave it part ways', () => {
    const chains = scene(bulge, undefined, undefined, line(20, 28, 50, 28), line(20, 32, 35, 58))
    untouched(chains, [chains[0].pts, undefined, chains[2].pts, undefined, undefined])
  })

  it('leaves a foot that already lies on the curve', () => {
    const chains = scene(line(20, 28, 20, 32))
    untouched(chains, [chains[0].pts, undefined, chains[2].pts, undefined, undefined])
  })
})

describe('each shape in its own measured color', () => {
  // A 400 by 300 picture labelled in three colors: paper (0), a green (1) and an orange (2). `shape(x, y)` gives a pixel's
  // label and the color it has in the image, which need not be the label's.
  const W = 400
  const H = 300
  const PAPER: [number, number, number] = [251, 242, 220]
  const GREEN: [number, number, number] = [45, 77, 41]
  // A book cover's green, 0.03 from the leaves' in OKLab: labelled as theirs.
  const COVER: [number, number, number] = [32, 73, 49]
  const ORANGE: [number, number, number] = [209, 92, 38]
  type Px = { label: number; rgb: [number, number, number] }
  const paper: Px = { label: 0, rgb: PAPER }
  const box = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x >= x0 && x < x1 && y >= y0 && y < y1
  const scene = (shape: (x: number, y: number) => Px) => {
    const labels = new Int32Array(W * H)
    const rgba = new Uint8Array(W * H * 4).fill(255)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const s = shape(x, y)
        labels[y * W + x] = s.label
        rgba.set(s.rgb, (y * W + x) * 4)
      }
    return { labels, rgba, colors: [hex(PAPER), hex(GREEN), hex(ORANGE)], drawn: [true, true, true] }
  }
  // A leaf in the palette's green, and a cover in its own, 60 by 40 each.
  const leafAndCover = (x: number, y: number): Px => (box(x, y, 40, 40, 100, 80) ? { label: 1, rgb: GREEN } : box(x, y, 200, 40, 260, 80) ? { label: 1, rgb: COVER } : paper)
  const at = (labels: Int32Array, x: number, y: number) => labels[y * W + x]

  it('gives a shape that is clearly off its color the color measured inside it', () => {
    const s = scene(leafAndCover)
    expect(ownShades(s.labels, s.rgba, W, H, s.colors, s.drawn, 16)).toBe(1)
    expect(s.colors[3]).toBe(hex(COVER))
    expect(s.drawn[3]).toBe(true)
    expect(at(s.labels, 230, 60)).toBe(3)
    // Whole, its edge pixels too; the leaf and the paper are as they were.
    expect(at(s.labels, 200, 40)).toBe(3)
    expect(at(s.labels, 70, 60)).toBe(1)
    expect(at(s.labels, 150, 60)).toBe(0)
  })

  it('measures clear of the blend at the edge', () => {
    // The cover's outer two pixels blend into the paper, as a JPEG leaves them.
    const s = scene((x, y) => {
      const p = leafAndCover(x, y)
      if (p.rgb !== COVER || box(x, y, 202, 42, 258, 78)) return p
      return { label: 1, rgb: [140, 158, 134] }
    })
    ownShades(s.labels, s.rgba, W, H, s.colors, s.drawn, 16)
    expect(s.colors[3]).toBe(hex(COVER))
  })

  it('gives shapes of one shade one color between them', () => {
    // Two covers a step apart in shade, well within what one color covers.
    const s = scene((x, y) => (box(x, y, 40, 150, 100, 190) ? { label: 1, rgb: [COVER[0] + 2, COVER[1], COVER[2] - 2] } : leafAndCover(x, y)))
    expect(ownShades(s.labels, s.rgba, W, H, s.colors, s.drawn, 16)).toBe(1)
    expect(at(s.labels, 70, 170)).toBe(3)
    expect(at(s.labels, 230, 60)).toBe(3)
  })

  it('adds no more colors than it is allowed, largest shapes first', () => {
    // A tan panel on the orange, smaller than the cover.
    const both = (x: number, y: number): Px =>
      box(x, y, 40, 150, 140, 250) ? (box(x, y, 60, 170, 90, 200) ? { label: 2, rgb: [217, 126, 62] } : { label: 2, rgb: ORANGE }) : leafAndCover(x, y)
    const two = scene(both)
    expect(ownShades(two.labels, two.rgba, W, H, two.colors, two.drawn, 16)).toBe(1)
    // The panel is no region of its own in the labels (it lies inside the orange), so only the cover is measured apart.
    expect(two.colors[3]).toBe(hex(COVER))
    const none = scene(both)
    expect(ownShades(none.labels, none.rgba, W, H, none.colors, none.drawn, 0)).toBe(0)
    expect(none.colors.length).toBe(3)
    expect(at(none.labels, 230, 60)).toBe(1)
  })

  it('leaves a small patch, a shape near its color and a shape that is not flat', () => {
    const s = scene((x, y) => {
      // 10 by 10: under a thousandth of the picture.
      if (box(x, y, 40, 40, 50, 50)) return { label: 1, rgb: COVER }
      // 0.008 from the green.
      if (box(x, y, 100, 40, 160, 80)) return { label: 1, rgb: [47, 80, 45] }
      // The cover's shade on average, in stripes 40 levels apart.
      if (box(x, y, 200, 40, 260, 80)) return { label: 1, rgb: x % 2 ? [COVER[0] + 20, COVER[1] + 20, COVER[2] + 20] : [COVER[0] - 20, COVER[1] - 20, COVER[2] - 20] }
      return paper
    })
    const before = Int32Array.from(s.labels)
    expect(ownShades(s.labels, s.rgba, W, H, s.colors, s.drawn, 16)).toBe(0)
    expect(s.labels).toEqual(before)
  })

  it('takes a strip too thin to measure deep with the shapes of its shade', () => {
    // A 3 px spine in the cover's green and a 3 px stem in the leaf's, both labelled green.
    const s = scene((x, y) => (box(x, y, 300, 40, 303, 120) ? { label: 1, rgb: COVER } : box(x, y, 340, 40, 343, 120) ? { label: 1, rgb: GREEN } : leafAndCover(x, y)))
    ownShades(s.labels, s.rgba, W, H, s.colors, s.drawn, 16)
    expect(at(s.labels, 301, 80)).toBe(3)
    expect(at(s.labels, 341, 80)).toBe(1)
  })

  it('leaves the labels it is told to skip and faint shading', () => {
    const skipped = scene(leafAndCover)
    expect(ownShades(skipped.labels, skipped.rgba, W, H, skipped.colors, skipped.drawn, 16, (l) => l === 1)).toBe(0)
    const faint = scene(leafAndCover)
    const px = new Uint8Array(W * H)
    for (let y = 40; y < 80; y++) for (let x = 200; x < 260; x++) px[y * W + x] = 1
    expect(ownShades(faint.labels, faint.rgba, W, H, faint.colors, faint.drawn, 16, undefined, px)).toBe(0)
  })

  it('keeps a color you merged into another merged', () => {
    // The orange's pixels, merged into the green: they are orange in the image, and stay green.
    const s = scene((x, y) => (box(x, y, 40, 150, 140, 250) ? { label: 2, rgb: ORANGE } : leafAndCover(x, y)))
    const was = Int32Array.from(s.labels)
    mergeLabels(s.labels, s.colors, { [hex(ORANGE)]: hex(GREEN) })
    const mergedFrom = was.map((l, i) => (l === s.labels[i] ? -1 : l))
    expect(ownShades(s.labels, s.rgba, W, H, s.colors, s.drawn, 16, undefined, null, mergedFrom)).toBe(1)
    expect(at(s.labels, 90, 200)).toBe(1)
    // The cover still gets its own.
    expect(at(s.labels, 230, 60)).toBe(3)
  })
})

describe('a faint stroke inside a flat shape', () => {
  // A 300 by 200 picture: paper (0), a dark green leaf (1) from (40, 30) to (260, 170), and whatever `shape` adds.
  // A pixel has a label and the color it has in the image, which need not be the label's.
  const W = 300
  const H = 200
  const PAPER: [number, number, number] = [251, 242, 220]
  const GREEN: [number, number, number] = [45, 77, 41]
  const LIGHT: [number, number, number] = [125, 149, 68]
  type Px = { label: number; rgb: [number, number, number] }
  const box = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x >= x0 && x < x1 && y >= y0 && y < y1
  const mix = (a: number[], b: number[], t: number) => a.map((v, k) => Math.round(v + (b[k] - v) * t)) as [number, number, number]
  // The vein's color, three parts in ten, over the leaf: what a stroke under a pixel wide comes to.
  const FAINT = mix(GREEN, LIGHT, 0.3)
  const scene = (shape: (x: number, y: number) => Px | null) => {
    const labels = new Int32Array(W * H)
    const rgba = new Uint8Array(W * H * 4).fill(255)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const s = shape(x, y) ?? (box(x, y, 40, 30, 260, 170) ? { label: 1, rgb: GREEN } : { label: 0, rgb: PAPER })
        labels[y * W + x] = s.label
        rgba.set(s.rgb, (y * W + x) * 4)
      }
    return { labels, rgba, colors: [hex(PAPER), hex(GREEN), hex(LIGHT)], drawn: [true, true, true] }
  }
  // A vein 4 px wide from the leaf's left edge to x = 140.
  const vein = (x: number, y: number): Px | null => (box(x, y, 40, 98, 140, 102) ? { label: 2, rgb: LIGHT } : null)
  const at = (labels: Int32Array, x: number, y: number) => labels[y * W + x]

  it("draws a vein's faint end, labelled as the leaf, in the vein's color", () => {
    const s = scene((x, y) => vein(x, y) ?? (box(x, y, 140, 99, 200, 102) ? { label: 1, rgb: FAINT } : null))
    expect(faintStrokes(s.labels, s.rgba, W, H, s.colors, s.drawn)).toBe(1)
    expect(s.colors).toHaveLength(3)
    expect(at(s.labels, 170, 100)).toBe(2)
    expect(at(s.labels, 195, 100)).toBe(2)
    // The leaf beside it, and past its end, is the leaf.
    expect(at(s.labels, 170, 108)).toBe(1)
    expect(at(s.labels, 210, 100)).toBe(1)
  })

  it('draws a faint stroke that stands alone in the color it measures', () => {
    // No vein to carry on: a light green shape 6 px away shows the color is one of the picture's.
    const s = scene((x, y) => (box(x, y, 80, 60, 100, 92) ? { label: 2, rgb: LIGHT } : box(x, y, 60, 99, 200, 102) ? { label: 1, rgb: FAINT } : null))
    expect(faintStrokes(s.labels, s.rgba, W, H, s.colors, s.drawn)).toBe(1)
    expect(s.colors[3]).toBe(hex(FAINT))
    expect(s.drawn[3]).toBe(true)
    expect(at(s.labels, 130, 100)).toBe(3)
    expect(at(s.labels, 130, 110)).toBe(1)
  })

  it('leaves a broad faint band that stands alone: drawn flat it is a blotch', () => {
    const s = scene((x, y) => (box(x, y, 80, 60, 100, 92) ? { label: 2, rgb: LIGHT } : box(x, y, 60, 98, 200, 103) ? { label: 1, rgb: FAINT } : null))
    const before = s.labels.slice()
    expect(faintStrokes(s.labels, s.rgba, W, H, s.colors, s.drawn)).toBe(0)
    expect(s.labels).toEqual(before)
  })

  it("leaves a JPEG's ringing: a band off the shade toward no color near it", () => {
    // As far off the leaf's green as the faint vein, toward blue: nothing near is blue.
    const s = scene((x, y) => vein(x, y) ?? (box(x, y, 140, 99, 200, 102) ? { label: 1, rgb: [45, 70, 75] } : null))
    const before = s.labels.slice()
    expect(faintStrokes(s.labels, s.rgba, W, H, s.colors, s.drawn)).toBe(0)
    expect(s.labels).toEqual(before)
    expect(s.colors).toHaveLength(3)
  })

  it("leaves a band along the leaf's edge, which is the edge's blur", () => {
    const s = scene((x, y) => (box(x, y, 80, 20, 100, 30) ? { label: 2, rgb: LIGHT } : box(x, y, 60, 32, 200, 35) ? { label: 1, rgb: FAINT } : null))
    const before = s.labels.slice()
    expect(faintStrokes(s.labels, s.rgba, W, H, s.colors, s.drawn)).toBe(0)
    expect(s.labels).toEqual(before)
  })

  it('leaves a broad patch: shading, not a stroke', () => {
    const s = scene((x, y) => vein(x, y) ?? (box(x, y, 140, 90, 200, 110) ? { label: 1, rgb: FAINT } : null))
    const before = s.labels.slice()
    expect(faintStrokes(s.labels, s.rgba, W, H, s.colors, s.drawn)).toBe(0)
    expect(s.labels).toEqual(before)
  })

  it('leaves the regions it is told to skip', () => {
    const s = scene((x, y) => vein(x, y) ?? (box(x, y, 140, 99, 200, 102) ? { label: 1, rgb: FAINT } : null))
    const before = s.labels.slice()
    expect(faintStrokes(s.labels, s.rgba, W, H, s.colors, s.drawn, (l) => l === 1)).toBe(0)
    expect(s.labels).toEqual(before)
  })
})
