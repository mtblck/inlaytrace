import { describe, expect, it } from 'vitest'
import { traceRaw as trace, type InlayOptions } from './inlay'
import { pointAt, type Cubic } from './fit'
import { parsePath, type Pt } from './path'
import { apartFrom, areaApart } from './shapes'

/** A two-colour picture of a shape, anti-aliased like a real render (4×4 samples a pixel). */
function paint(inside: (x: number, y: number) => boolean, w = 100, h = 100) {
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) s += +inside(x + (i + 0.5) / 4, y + (j + 0.5) / 4)
      const t = s / 16
      px.set([245 * (1 - t) + 30 * t, 240 * (1 - t) + 60 * t, 230 * (1 - t) + 140 * t, 255].map(Math.round), (y * w + x) * 4)
    }
  return px
}
const options = { mode: 'palette' as const, palette: ['#f5f0e6', '#1e3c8c'], speckle: 2, tolerance: 0.5, cornerAngle: 45 }
const shapeOf = (px: Uint8ClampedArray, o: Partial<InlayOptions> = {}) => trace(px, 100, 100, { ...options, shapes: true, ...o } as InlayOptions).paths.find((p) => p.fill === '#1e3c8c')!.d

/** The path's cubics, sampled: every point on it. */
function samples(d: string) {
  const out: { x: number; y: number }[] = []
  for (const sp of parsePath(d))
    for (let i = 0; i < sp.nodes.length; i++) {
      const a = sp.nodes[i]
      const b = sp.nodes[(i + 1) % sp.nodes.length]
      const c: Cubic = [a, a.out ?? a, b.in ?? b, b]
      for (let t = 0; t < 1; t += 1 / 32) out.push(pointAt(c, t))
    }
  return out
}

const rotated = (x: number, y: number, deg: number) => {
  const a = (deg * Math.PI) / 180
  return { u: (x - 50) * Math.cos(a) + (y - 50) * Math.sin(a), v: -(x - 50) * Math.sin(a) + (y - 50) * Math.cos(a) }
}

describe('exact shapes', () => {
  it('draw a circle as a circle, closer than the fitted curve', () => {
    const px = paint((x, y) => Math.hypot(x - 50.3, y - 49.6) < 30)
    const worst = (d: string) => Math.max(...samples(d).map((p) => Math.abs(Math.hypot(p.x - 50.3, p.y - 49.6) - 30)))
    const exact = shapeOf(px)
    const fitted = shapeOf(px, { shapes: false })
    expect(parsePath(exact)[0].nodes).toHaveLength(4)
    expect(worst(exact)).toBeLessThan(0.15)
    expect(worst(exact)).toBeLessThan(worst(fitted))
  })

  it('draw a turned ellipse within 0.3 px', () => {
    const px = paint((x, y) => {
      const { u, v } = rotated(x, y, 20)
      return (u / 35) ** 2 + (v / 18) ** 2 < 1
    })
    // Distance to the ellipse, approximately (Sampson).
    const off = Math.max(
      ...samples(shapeOf(px)).map((p) => {
        const { u, v } = rotated(p.x, p.y, 20)
        return Math.abs((u / 35) ** 2 + (v / 18) ** 2 - 1) / (2 * Math.hypot(u / 35 ** 2, v / 18 ** 2))
      }),
    )
    expect(off).toBeLessThan(0.3)
  })

  it('draw rectangles with four exact right angles, upright or turned', () => {
    expect(shapeOf(paint((x, y) => Math.abs(x - 50) < 25 && Math.abs(y - 50) < 15))).toBe('M75 35L25 35L25 65L75 65Z')
    const turned = parsePath(shapeOf(paint((x, y) => Math.abs(rotated(x, y, 15).u) < 30 && Math.abs(rotated(x, y, 15).v) < 18)))[0].nodes
    expect(turned).toHaveLength(4)
    for (let i = 0; i < 4; i++) {
      const [a, b, c] = [turned[i], turned[(i + 1) % 4], turned[(i + 2) % 4]]
      const cos = ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y))
      expect(Math.abs(cos)).toBeLessThan(1e-3) // 90° to within the path data's 2 decimals
    }
  })

  it('draw a rounded rectangle as four sides and four quarter circles', () => {
    const px = paint((x, y) => {
      const qx = Math.abs(x - 50) - 22
      const qy = Math.abs(y - 50) - 12
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 8 < 0
    })
    const d = shapeOf(px)
    expect(d.match(/C/g)).toHaveLength(4)
    expect(d.match(/[LZ]/g)).toHaveLength(4) // the last side may be the closing Z
  })

  it('draw regular polygons with equal sides', () => {
    for (const k of [3, 6]) {
      const px = paint((x, y) => {
        for (let i = 0; i < k; i++) {
          const a = (i * 2 * Math.PI) / k + 0.2
          if ((x - 50) * Math.cos(a) + (y - 50) * Math.sin(a) > 20) return false
        }
        return true
      })
      const nodes = parsePath(shapeOf(px))[0].nodes
      expect(nodes).toHaveLength(k)
      const sides = nodes.map((a, i) => Math.hypot(nodes[(i + 1) % k].x - a.x, nodes[(i + 1) % k].y - a.y))
      expect(Math.max(...sides) - Math.min(...sides)).toBeLessThan(0.05)
    }
  })

  it('draw a regular star with equal points', () => {
    for (const [n, R, r, turn] of [
      [5, 32, 13, 0.3],
      [6, 30, 17, 0.1],
      [8, 34, 20, 0.7],
    ]) {
      const v = Array.from({ length: 2 * n }, (_, i) => ({ x: 50.2 + (i % 2 ? r : R) * Math.cos(turn + (i * Math.PI) / n), y: 49.8 + (i % 2 ? r : R) * Math.sin(turn + (i * Math.PI) / n) }))
      const px = paint((x, y) => {
        let inside = false
        for (let i = 0, j = v.length - 1; i < v.length; j = i++) if (v[i].y > y !== v[j].y > y && x < ((v[j].x - v[i].x) * (y - v[i].y)) / (v[j].y - v[i].y) + v[i].x) inside = !inside
        return inside
      })
      const nodes = parsePath(shapeOf(px))[0].nodes
      expect(nodes).toHaveLength(2 * n)
      expect(nodes.every((p) => !p.in && !p.out)).toBe(true)
      const sides = nodes.map((a, i) => Math.hypot(nodes[(i + 1) % nodes.length].x - a.x, nodes[(i + 1) % nodes.length].y - a.y))
      expect(Math.max(...sides) - Math.min(...sides)).toBeLessThan(0.05)
      // Every corner within half a pixel of a true one.
      for (const p of nodes) expect(Math.min(...v.map((q) => Math.hypot(q.x - p.x, q.y - p.y)))).toBeLessThan(0.5)
    }
  })

  it('draw a small hexagon as a hexagon, not a circle, and a small circle as a circle (#147)', () => {
    for (const R of [5, 6, 8]) {
      const hexagon = paint((x, y) => {
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3 + 0.2
          if ((x - 50.3) * Math.cos(a) + (y - 49.7) * Math.sin(a) > R) return false
        }
        return true
      })
      const nodes = parsePath(shapeOf(hexagon))[0].nodes
      expect(nodes).toHaveLength(6)
      expect(nodes.every((n) => !n.in && !n.out)).toBe(true)
      const circle = paint((x, y) => Math.hypot(x - 50.3, y - 49.7) <= R)
      expect(parsePath(shapeOf(circle))[0].nodes).toHaveLength(4)
    }
  })

  it('keep a large circle quick: no polygon search past a few pixels across', () => {
    const big = paint((x, y) => Math.hypot(x - 300.3, y - 299.6) < 250, 600, 600)
    const t = performance.now()
    const d = trace(big, 600, 600, { ...options, shapes: true } as InlayOptions).paths.find((p) => p.fill === '#1e3c8c')!.d
    expect(parsePath(d)[0].nodes).toHaveLength(4)
    // About 0.3 s here and 1.0 to 1.6 s on CI's runners (it failed there at 1.6 s with no change to this code); the search it guards against took 3.6 s here.
    expect(performance.now() - t).toBeLessThan(3000)
  })

  it('measure how far apart two outlines are by the area only one covers', () => {
    const square = (x: number, y: number, s: number) => [
      { x, y },
      { x: x + s, y },
      { x: x + s, y: y + s },
      { x, y: y + s },
    ]
    expect(areaApart(square(0, 0, 10), square(0, 0, 10))).toBeCloseTo(0)
    // Moved 1 px across: a 1 × 10 strip each side.
    expect(areaApart(square(0, 0, 10), square(1, 0, 10))).toBeCloseTo(20)
    // One inside the other: the ring between them.
    expect(areaApart(square(0, 0, 10), square(2, 2, 6))).toBeCloseTo(64)
    // An empty outline: the other's whole area, or nothing.
    expect(areaApart(square(0, 0, 10), [])).toBeCloseTo(100)
    expect(areaApart([], square(0, 0, 10))).toBeCloseTo(100)
    expect(areaApart([], [])).toBe(0)
  })

  it('measure the same with one region reused for outlines of every size (apartFrom)', () => {
    // A star of `n` points `r` across, turned by `t`: outlines of very different lengths, so the reused buffer grows and shrinks.
    const star = (n: number, r: number, t: number, cx = 40, cy = 40) =>
      Array.from({ length: 2 * n }, (_, k) => {
        const a = t + (k * Math.PI) / n
        const d = k % 2 ? r * 0.55 : r
        return { x: cx + d * Math.cos(a), y: cy + d * Math.sin(a) }
      })
    const region = star(7, 30, 0.1)
    const tries = [star(3, 5, 0.2), star(40, 32, 0.7), star(5, 28, 1.1), star(120, 25, 0.3), star(4, 2, 0), star(9, 31, 2.2, 45, 38)]
    const apart = apartFrom(region)
    const up = tries.map((a) => apart(a))
    const down = [...tries].reverse().map((a) => apart(a)).reverse()
    expect(down).toEqual(up)
    tries.forEach((a, k) => expect(apartFrom(region)(a)).toBe(up[k]))
    tries.forEach((a, k) => expect(areaApart(a, region)).toBe(up[k]))
  })

  it('leave shapes that are only nearly one of these as fitted', () => {
    const near = [
      (x: number, y: number) => Math.hypot(x - 50, y - 50) < 28 + 1.8 * Math.sin(3 * Math.atan2(y - 50, x - 50)), // a wobbly circle
      (x: number, y: number) => ((x - 50) / 28) ** 2 + ((y - 50) / (y < 50 ? 34 : 26)) ** 2 < 1, // an egg
      (x: number, y: number) => Math.hypot(Math.max(Math.abs(x - 50) - 20, 0), y - 50) < 14, // a stadium
      (x: number, y: number) => Math.abs(x - 50) < 25 && Math.abs(y - 50) < 15 && !(x > 65 && y > 55), // a notched rectangle
    ]
    for (const inside of near) {
      const px = paint(inside)
      expect(shapeOf(px)).toBe(shapeOf(px, { shapes: false }))
    }
  })

  it('still tile: a shape and the hole it sits in are the same outline', () => {
    const r = trace(paint((x, y) => Math.hypot(x - 50.3, y - 49.6) < 30), 100, 100, { ...options, shapes: true })
    const paper = parsePath(r.paths.find((p) => p.fill === '#f5f0e6')!.d)
    const disc = parsePath(r.paths.find((p) => p.fill === '#1e3c8c')!.d)[0]
    const hole = paper.find((sp) => !sp.nodes.some((n) => n.x === 0 && n.y === 0))!
    const key = (n: { x: number; y: number }) => `${n.x},${n.y}`
    expect(new Set(hole.nodes.map(key))).toEqual(new Set(disc.nodes.map(key)))
  })
})

describe('a small polygon keeps its corners', () => {
  /** Inside the parallelogram at o spanned by a and b. */
  const inParallelogram = (o: Pt, a: Pt, b: Pt) => (x: number, y: number) => {
    const den = a.x * b.y - a.y * b.x
    const u = ((x - o.x) * b.y - (y - o.y) * b.x) / den
    const v = (a.x * (y - o.y) - a.y * (x - o.x)) / den
    return u >= 0 && u <= 1 && v >= 0 && v <= 1
  }
  const curves = (d: string) => parsePath(d).flatMap((s) => s.nodes).filter((n) => n.in || n.out).length

  it('draws a key cap from an isometric keyboard as four straight sides', () => {
    // 12 × 6 px across: its sides are shorter than the 3–9 px the corner test measures on, so it was a rounded blob.
    const d = shapeOf(paint(inParallelogram({ x: 40, y: 50 }, { x: 10, y: -5 }, { x: 6, y: 3 })), { shapes: false })
    expect(curves(d)).toBe(0)
    expect(parsePath(d)[0].nodes.length).toBe(4)
  })

  it('leaves a small dot round', () => {
    const d = shapeOf(paint((x, y) => Math.hypot(x - 50.3, y - 49.6) < 5), { shapes: false })
    expect(curves(d)).toBeGreaterThan(0)
  })

  it('leaves a dot round in a picture enlarged before tracing, where it is a diamond of pixels', () => {
    // A 5 px pupil enlarged twice: big enough for the least sizes at 1×, though nothing more is known of its shape.
    const diamond = paint((x, y) => Math.abs(x - 50) + Math.abs(y - 50) < 5)
    expect(curves(shapeOf(diamond, { shapes: false }))).toBe(0)
    expect(curves(shapeOf(diamond, { shapes: false, scale: 2 }))).toBeGreaterThan(0)
  })

  it('leaves a key cap curved when the Corners setting asks for sharper turns than it has', () => {
    const d = shapeOf(paint(inParallelogram({ x: 40, y: 50 }, { x: 10, y: -5 }, { x: 6, y: 3 })), { shapes: false, cornerAngle: 135 })
    expect(curves(d)).toBeGreaterThan(0)
  })
})
