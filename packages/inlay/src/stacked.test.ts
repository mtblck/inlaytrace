import { describe, expect, it } from 'vitest'
import { mergeSpecks, traceRaw as trace, type InlayResult } from './inlay'
import { oklab } from './palette'
import { quantizePalette } from './palette'
import { parsePath, type Pt } from './path'

/** Flatten a path's subpaths to polygons (each cubic as 16 segments). */
function polygons(d: string): Pt[][] {
  return parsePath(d).map((sp) => {
    const pts: Pt[] = []
    const n = sp.nodes
    for (let i = 0; i < n.length; i++) {
      const a = n[i]
      const b = n[(i + 1) % n.length]
      const c1 = a.out ?? a
      const c2 = b.in ?? b
      for (let j = 0; j < 16; j++) {
        const t = j / 16
        const u = 1 - t
        pts.push({
          x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
          y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
        })
      }
    }
    return pts
  })
}

/** Nonzero winding number of a point against polygons, as SVG's default fill rule. */
function inside(polys: Pt[][], x: number, y: number) {
  let wind = 0
  for (const poly of polys)
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]
      const b = poly[(i + 1) % poly.length]
      if (a.y <= y && b.y > y && (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y) > 0) wind++
      else if (a.y > y && b.y <= y && (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y) < 0) wind--
    }
  return wind !== 0
}

/** Paint the trace at every pixel centre, in path order: the colour on top, or '' where nothing is. */
function render(r: InlayResult): string[] {
  const shapes = r.paths.map((p) => ({ polys: polygons(p.d), fill: p.fill }))
  const out: string[] = []
  for (let y = 0; y < r.height; y++)
    for (let x = 0; x < r.width; x++) {
      let top = ''
      for (const s of shapes) if (inside(s.polys, x + 0.5, y + 0.5)) top = s.fill
      out.push(top)
    }
  return out
}

const W = 96
const H = 80
/**
 * Nested shapes: a blue panel holding a red ring, the ring holding a gold disc
 * (three deep), a green bar crossing the panel's edge, and a transparent
 * window cut into the panel.
 */
function picture() {
  const px = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const r = Math.hypot(x - 40, y - 40)
      let c = [245, 240, 230, 255] // paper
      if (x >= 10 && x < 75 && y >= 8 && y < 72) c = [30, 60, 140, 255] // panel
      if (r < 26) c = [210, 50, 40, 255] // ring
      if (r < 13) c = [235, 170, 40, 255] // disc
      if (y >= 34 && y < 44 && x >= 60) c = [40, 140, 70, 255] // bar
      if (x >= 66 && x < 72 && y >= 12 && y < 24) c = [0, 0, 0, 0] // window
      px.set(c, (y * W + x) * 4)
    }
  return px
}
const palette = ['#f5f0e6', '#1e3c8c', '#d23228', '#ebaa28', '#288c46']
const options = { mode: 'palette' as const, palette, speckle: 2, tolerance: 0.5, cornerAngle: 45 }

describe('stacked shapes (photos)', () => {
  const cut = trace(picture(), W, H, { ...options, photo: true })
  const stacked = trace(picture(), W, H, { ...options, photo: true, stacked: true })

  it('paint the same picture as cut-out shapes', () => {
    const a = render(cut)
    const b = render(stacked)
    const differ = a.filter((c, i) => c !== b[i]).length
    expect(differ / a.length).toBeLessThan(0.002)
  })

  it('drop the holes other shapes fill: only holes onto transparency stay', () => {
    // Each shape is its outline, plus the window where it lies under it: the
    // paper and the panel both reach under the window, so both keep it open.
    const subs = Object.fromEntries(stacked.paths.map((p) => [p.fill, parsePath(p.d).length]))
    expect(subs).toEqual({ '#f5f0e6': 2, '#1e3c8c': 2, '#d23228': 1, '#ebaa28': 1, '#288c46': 1 })
  })

  it('lay the earlier shape under every edge, so no seam shows through', () => {
    // Where two colours meet, the one painted first covers both sides of the
    // edge; the later one's anti-aliased edge then blends with it alone, not
    // with whatever lies underneath both (a hairline seam).
    const shapes = stacked.paths.map((p) => polygons(p.d))
    const top = render(stacked)
    const rank = new Map(stacked.paths.map((p, i) => [p.fill, i]))
    let edges = 0
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++)
        for (const [dx, dy] of [[1, 0], [0, 1]]) {
          const a = top[y * W + x]
          const b = top[(y + dy) * W + x + dx]
          if (!a || !b || a === b) continue
          // Only where each side is two pixels deep, so the points tested are clearly a's and b's.
          if (top[(y - dy) * W + x - dx] !== a || top[(y + 2 * dy) * W + x + 2 * dx] !== b) continue
          const under = shapes[Math.min(rank.get(a)!, rank.get(b)!)]
          // One pixel in from the edge on each side, clear of the fitted curve's wobble.
          const inA = inside(under, x + 0.5 - dx, y + 0.5 - dy)
          const inB = inside(under, x + 0.5 + 2 * dx, y + 0.5 + 2 * dy)
          edges++
          expect(inA && inB, `${a} | ${b} at ${x},${y}`).toBe(true)
        }
    expect(edges).toBeGreaterThan(100)
  })

  it('keep a hole that opens onto transparency', () => {
    const panel = stacked.paths.find((p) => p.fill === '#1e3c8c')!
    expect(parsePath(panel.d).length).toBeGreaterThan(1)
    // The window's centre stays empty.
    const shapes = stacked.paths.map((p) => polygons(p.d))
    expect(shapes.some((polys) => inside(polys, 69, 18))).toBe(false)
  })

  it('paint containers before what they contain', () => {
    const order = stacked.paths.map((p) => p.fill)
    expect(order.indexOf('#1e3c8c')).toBeLessThan(order.indexOf('#d23228'))
    expect(order.indexOf('#d23228')).toBeLessThan(order.indexOf('#ebaa28'))
  })
})

describe('stacked shapes around nested transparency', () => {
  // A red panel holding a blue square, holding a transparent window: the
  // window doesn't touch the panel, so only the depth check keeps it open.
  const w = 40
  const h = 40
  const px = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let c = [245, 240, 230, 255]
      if (x >= 4 && x < 36 && y >= 4 && y < 36) c = [210, 50, 40, 255]
      if (x >= 12 && x < 28 && y >= 12 && y < 28) c = [30, 60, 140, 255]
      if (x >= 17 && x < 23 && y >= 17 && y < 23) c = [0, 0, 0, 0]
      px.set(c, (y * w + x) * 4)
    }
  const opts = { mode: 'palette' as const, palette: ['#f5f0e6', '#d23228', '#1e3c8c'], speckle: 0, tolerance: 0.5, cornerAngle: 45 }

  it('leave the window empty, as cut-out shapes do', () => {
    const cut = render(trace(px, w, h, opts))
    const stacked = render(trace(px, w, h, { ...opts, stacked: true }))
    expect(stacked[20 * w + 20]).toBe('')
    expect(stacked).toEqual(cut)
  })

  it('also when the hole is bordered by more than one color', () => {
    // The square is blue, green and gold, so the panel's hole is walked along
    // chains in both directions; the window sits off the square's centre.
    const n = 48
    const many = new Uint8ClampedArray(n * n * 4)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let c = [245, 240, 230, 255]
        if (x >= 4 && x < 44 && y >= 4 && y < 44) c = [210, 50, 40, 255]
        if (x >= 12 && x < 36 && y >= 12 && y < 36) c = y >= 24 ? [235, 170, 40, 255] : x >= 24 ? [40, 140, 70, 255] : [30, 60, 140, 255]
        if (x >= 22 && x < 26 && y >= 18 && y < 22) c = [0, 0, 0, 0]
        many.set(c, (y * n + x) * 4)
      }
    const o = { ...opts, palette: [...opts.palette, '#288c46', '#ebaa28'] }
    const cut = trace(many, n, n, o)
    const stacked = trace(many, n, n, { ...o, stacked: true })
    expect(render(stacked)[20 * n + 23]).toBe('')
    expect(render(stacked)).toEqual(render(cut))
  })
})

describe('quantizePalette', () => {
  /** A smooth gradient with two flat patches: no histogram peaks to speak of. */
  function photoLike() {
    const px = new Uint8ClampedArray(64 * 64 * 4)
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 64; x++) px.set([x * 4, y * 4, 128 + ((x + y) % 7), 255], (y * 64 + x) * 4)
    return px
  }

  it('returns the colors asked for, distinct, as hex', () => {
    const p = quantizePalette(photoLike(), 8)
    expect(p).toHaveLength(8)
    expect(new Set(p).size).toBe(8)
    for (const c of p) expect(c).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('is deterministic', () => {
    expect(quantizePalette(photoLike(), 12)).toEqual(quantizePalette(photoLike(), 12))
  })

  it('returns fewer colors when the image has fewer', () => {
    const two = new Uint8ClampedArray(16 * 4 * 4)
    for (let i = 0; i < 16 * 4; i++) two.set(i % 2 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4)
    expect(quantizePalette(two, 8).sort()).toEqual(['#0000ff', '#ff0000'])
  })

  it('takes at least one color, even for 0 or NaN', () => {
    expect(quantizePalette(photoLike(), 0)).toHaveLength(1)
    expect(quantizePalette(photoLike(), NaN)).toHaveLength(1)
  })

  it('ignores transparent pixels', () => {
    const px = new Uint8ClampedArray(8 * 4)
    for (let i = 0; i < 8; i++) px.set(i < 4 ? [10, 200, 30, 255] : [250, 0, 250, 0], i * 4)
    expect(quantizePalette(px, 4)).toEqual(['#0ac81e'])
  })
})

describe('stacked flat art', () => {
  const area = (d: string) =>
    polygons(d).reduce((s, poly) => s + poly.reduce((a, p, i) => a + p.x * poly[(i + 1) % poly.length].y - poly[(i + 1) % poly.length].x * p.y, 0) / 2, 0)
  // Anti-aliased, as a renderer leaves flat art: each pixel's share of each shape, painted in order.
  const draw = (w: number, h: number, shapes: { inside: (x: number, y: number) => boolean; rgb: number[] }[]) => {
    const px = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let c = [245, 240, 230]
        for (const s of shapes) {
          let cov = 0
          for (let k = 0; k < 16; k++) if (s.inside(x + ((k % 4) + 0.5) / 4, y + (Math.floor(k / 4) + 0.5) / 4)) cov++
          c = c.map((v, i) => v + ((s.rgb[i] - v) * cov) / 16)
        }
        px.set([...c, 255], (y * w + x) * 4)
      }
    return px
  }
  const opts = { mode: 'palette' as const, palette: ['#f5f0e6', '#1e3c8c', '#ebaa28'], speckle: 2, tolerance: 0.75, cornerAngle: 60 }

  it('draw a disc partly behind a bar whole, behind it', () => {
    // A disc of radius 20 at (60, 28), half of it under a bar.
    const px = draw(100, 70, [
      { inside: (x, y) => Math.hypot(x - 60, y - 28) < 20, rgb: [235, 170, 40] },
      { inside: (x, y) => x >= 10 && x < 70 && y >= 20 && y < 50, rgb: [30, 60, 140] },
    ])
    const cut = trace(px, 100, 70, opts)
    const stacked = trace(px, 100, 70, { ...opts, stacked: true })
    const disc = stacked.paths.find((p) => p.fill === '#ebaa28')!
    expect(Math.abs(area(disc.d))).toBeGreaterThan(0.97 * Math.PI * 400)
    expect(Math.abs(area(disc.d))).toBeLessThan(1.03 * Math.PI * 400)
    // Behind: painted before the bar, so the picture is unchanged.
    const order = stacked.paths.map((p) => p.fill)
    expect(order.indexOf('#ebaa28')).toBeLessThan(order.indexOf('#1e3c8c'))
    const a = render(cut)
    const b = render(stacked)
    expect(a.filter((c, i) => c !== b[i]).length / a.length).toBeLessThan(0.002)
  })

  it('complete a square behind another at its hidden corner', () => {
    const px = draw(80, 80, [
      { inside: (x, y) => x >= 10 && x < 50 && y >= 10 && y < 50, rgb: [235, 170, 40] },
      { inside: (x, y) => x >= 30 && x < 70 && y >= 30 && y < 70, rgb: [30, 60, 140] },
    ])
    const stacked = trace(px, 80, 80, { ...opts, stacked: true })
    const back = stacked.paths.find((p) => p.fill === '#ebaa28')!
    expect(Math.abs(area(back.d))).toBeGreaterThan(0.98 * 1600)
    expect(Math.abs(area(back.d))).toBeLessThan(1.02 * 1600)
    expect(parsePath(back.d)[0].nodes.length).toBe(4)
  })

  it('paint the same picture as cut-out shapes, containers first', () => {
    const cut = render(trace(picture(), W, H, options))
    const result = trace(picture(), W, H, { ...options, stacked: true })
    const stacked = render(result)
    expect(cut.filter((c, i) => c !== stacked[i]).length / cut.length).toBeLessThan(0.002)
    const order = result.paths.map((p) => p.fill)
    expect(order.indexOf('#1e3c8c')).toBeLessThan(order.indexOf('#d23228'))
    expect(order.indexOf('#d23228')).toBeLessThan(order.indexOf('#ebaa28'))
  })
})

describe('a drawn outline that Poster sees as several near-blacks', () => {
  // A 10 px black ring on white paper, as a painted drawing has it: the ink
  // is three near-blacks in blotches a few pixels across (brush grain and
  // JPEG noise), which Poster's clusters keep apart. Pieces of one shade at
  // the ring's edge are small enough to be specks, and touch more paper than
  // any one of the other two shades.
  const N = 120
  const INKS = ['#1c1516', '#1c1a1b', '#231c1c']
  const PAPER = '#ffffff'
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const hash = (x: number, y: number) => {
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
    return (h & 0xffff) / 0xffff
  }
  const inRing = (x: number, y: number, margin = 0) => {
    const r = Math.hypot(x - N / 2, y - N / 2)
    return r >= 35 + margin && r <= 45 - margin
  }
  const px = new Uint8ClampedArray(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const ink = INKS[Math.floor(hash(Math.floor(x / 3), Math.floor(y / 3)) * 3)]
      px.set([...rgb(inRing(x + 0.5, y + 0.5) ? ink : PAPER), 255], (y * N + x) * 4)
    }
  const traced = trace(px, N, N, { mode: 'palette', palette: [PAPER, ...INKS], photo: true, stacked: true, speckle: 8, tolerance: 0.75, cornerAngle: 90 })

  it('keeps the ink whole: no piece of it becomes paper, and no notch is left in its edge', () => {
    const top = render(traced)
    let ink = 0
    let lost = 0
    // A pixel and a half in from the ring's edges, clear of the fitted curve's own wobble.
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++)
        if (inRing(x + 0.5, y + 0.5, 1.5)) {
          ink++
          if (top[y * N + x] === PAPER) lost++
        }
    expect(ink).toBeGreaterThan(1500)
    expect(lost).toBe(0)
  })

  it('draws the ink as one shape: shades blotched into each other are one ink', () => {
    // In pieces, each piece's stretch of the ring's edge was fitted on its own, with a kink where two met.
    const inks = traced.paths.filter((p) => p.fill !== PAPER)
    expect(inks.length).toBe(1)
    // Its outer edge is one smooth loop of a few curves, not dozens of short pieces (stacked, the paper inside is painted over it).
    const loops = parsePath(inks[0].d)
    expect(loops.length).toBe(1)
    expect(loops[0].nodes.length).toBeLessThan(16)
  })
})

describe('a drawn outline in a chain of near-blacks, a different few along each stretch', () => {
  // The ring above, in five near-blacks 0.02–0.03 apart and 0.08 end to end: its left half is blotched with the
  // darker three, its right half with the lighter three. Settled a pair at a time each half took its own middle
  // one, and the line was two inks with a seam, a kink and a step in its width where they met.
  const N = 120
  const INKS = ['#151313', '#1c1516', '#1c1a1b', '#231c1c', '#2a2422']
  const PAPER = '#ffffff'
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const hash = (x: number, y: number) => {
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
    return (h & 0xffff) / 0xffff
  }
  const px = new Uint8ClampedArray(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const r = Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2)
      const ink = INKS[(x < N / 2 ? 0 : 2) + Math.floor(hash(Math.floor(x / 3), Math.floor(y / 3)) * 3)]
      px.set([...rgb(r >= 35 && r <= 45 ? ink : PAPER), 255], (y * N + x) * 4)
    }
  const options = { mode: 'palette', palette: [PAPER, ...INKS], photo: true, stacked: true, speckle: 8, tolerance: 0.75, cornerAngle: 90 } as const

  it('is one ink, end to end', () => {
    const inks = trace(px, N, N, options).paths.filter((p) => p.fill !== PAPER)
    expect(inks.length).toBe(1)
    expect(parsePath(inks[0].d).length).toBe(1)
  })

  it('keeps every ink chosen, with faint off', () => {
    expect(new Set(trace(px, N, N, { ...options, faint: false }).paths.map((p) => p.fill)).size).toBeGreaterThan(3)
  })
})

describe('a thin bar that shades evenly from one end to the other', () => {
  // 8 px wide and 360 long, from #1e1e1e to #3c3c3c (0.12 in OKLab) with light noise, in six grays 6 levels apart:
  // each pair along it is close and blotched, so they chain like an outline's inks, but end to end it is a ramp.
  const W = 400
  const H = 40
  const GRAYS = [0x1e, 0x24, 0x2a, 0x30, 0x36, 0x3c].map((v) => '#' + v.toString(16).repeat(3))
  const PAPER = '#ffffff'
  const hash = (x: number, y: number) => {
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
    return (h & 0xffff) / 0xffff
  }
  const px = new Uint8ClampedArray(W * H * 4).fill(255)
  for (let y = 16; y < 24; y++)
    for (let x = 20; x < 380; x++) {
      const v = Math.round(0x1e + ((x - 20) / 359) * 30 + (hash(x >> 1, y >> 1) - 0.5) * 8)
      px.set([v, v, v, 255], (y * W + x) * 4)
    }
  const options = { mode: 'palette', palette: [PAPER, ...GRAYS], photo: true, stacked: true, speckle: 8, tolerance: 0.75, cornerAngle: 90 } as const

  it('keeps its shading: three shades, where settled as one line it was a single flat gray', () => {
    const shades = new Set(trace(px, W, H, options).paths.map((p) => p.fill).filter((f) => f !== PAPER))
    expect(shades.size).toBeGreaterThanOrEqual(3)
  })
})

describe('a fill in a chain of close tints, a different pair along each side', () => {
  // A pot's side: lit on the left, shaded on the right, each blotched with the tint between them (0.033 and 0.019
  // away; lit and shaded are 0.051 apart). The three chain into one region just as an outline's near-blacks do,
  // but it is a fill, not a line, and its two sides stay two shades.
  const N = 120
  const LIT = '#c06845'
  const BETWEEN = '#b16243'
  const SHADED = '#ab5c3d'
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const hash = (x: number, y: number) => {
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
    return (h & 0xffff) / 0xffff
  }
  const px = new Uint8ClampedArray(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const between = hash(Math.floor(x / 3), Math.floor(y / 3)) < 0.3
      px.set([...rgb(between ? BETWEEN : x < N / 2 ? LIT : SHADED), 255], (y * N + x) * 4)
    }
  const traced = trace(px, N, N, { mode: 'palette', palette: [LIT, BETWEEN, SHADED], photo: true, stacked: true, speckle: 8, tolerance: 0.75, cornerAngle: 90 })

  it('stays two shades', () => {
    const top = render(traced)
    expect(top[60 * N + 20]).toBe(LIT)
    expect(top[60 * N + 100]).toBe(SHADED)
  })
})

describe('two close tints that meet along one edge (shading)', () => {
  // A terracotta pot's lit side and a tint of it 0.03 away in OKLab, as close as the near-blacks above, side by
  // side with a little noise at the edge between them: a band of shading, which stays two shapes.
  const N = 96
  const LIT = '#c06845'
  const SHADE = '#b16243'
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const px = new Uint8ClampedArray(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) px.set([...rgb(x < 48 + ((y * 7) % 3) ? LIT : SHADE), 255], (y * N + x) * 4)
  const traced = trace(px, N, N, { mode: 'palette', palette: [LIT, SHADE], photo: true, stacked: true, speckle: 8, tolerance: 0.75, cornerAngle: 90 })

  it('stay two shapes', () => {
    expect(traced.paths.map((p) => p.fill).sort()).toEqual([SHADE, LIT].sort())
    const top = render(traced)
    expect(top[48 * N + 20]).toBe(LIT)
    expect(top[48 * N + 76]).toBe(SHADE)
  })
})

describe('your own colors in a photo', () => {
  // Two chosen colours 0.033 apart, in an 8 px checkerboard: blotched as far as the edge count can tell, but each was picked.
  const N = 96
  const A = '#c06845'
  const B = '#b16243'
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const px = new Uint8ClampedArray(N * N * 4)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) px.set([...rgb(((x >> 3) + (y >> 3)) % 2 ? A : B), 255], (y * N + x) * 4)
  const options = { mode: 'palette', palette: [A, B], photo: true, stacked: true, speckle: 4, tolerance: 0.75, cornerAngle: 90 } as const

  it('are both kept with faint off, and settle into one as clusters', () => {
    expect(new Set(trace(px, N, N, { ...options, faint: false }).paths.map((p) => p.fill)).size).toBe(2)
    expect(new Set(trace(px, N, N, options).paths.map((p) => p.fill)).size).toBe(1)
  })
})

describe('specks in a photo', () => {
  const lab = (hex: string) => oklab([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number])
  // Labels: 0 paper, 1 and 2 two near-blacks (0.05 apart), 3 a mid grey.
  const labs = ['#ffffff', '#151313', '#231c1c', '#808080'].map(lab)
  /** A 20 × 12 page of paper with a 4 px band of ink 1 along rows 4–7, and `speck` painted over it. */
  const page = (speck: (x: number, y: number) => number | undefined) => {
    const labels = new Int32Array(20 * 12)
    for (let y = 0; y < 12; y++) for (let x = 0; x < 20; x++) labels[y * 20 + x] = speck(x, y) ?? (y >= 4 && y < 8 ? 1 : 0)
    return labels
  }

  it('join the near colour, not the far one they touch more of', () => {
    // A 6 × 1 strip of the second near-black along the band's top edge: 6 px of edge on the paper, 8 on the ink (6 below, 2 at its ends)…
    const onEdge = page((x, y) => (y === 4 && x >= 6 && x < 12 ? 2 : undefined))
    mergeSpecks(onEdge, 20, 12, 64, labs, true)
    expect(onEdge[4 * 20 + 8]).toBe(1)
    // …and one standing proud of it, 6 × 2 on top of the band: 10 px of edge on the paper, 6 on the ink. By edge alone it was paper.
    const proud = page((x, y) => ((y === 2 || y === 3) && x >= 6 && x < 12 ? 2 : undefined))
    const byEdge = Int32Array.from(proud)
    mergeSpecks(byEdge, 20, 12, 64)
    expect(byEdge[3 * 20 + 8]).toBe(0)
    mergeSpecks(proud, 20, 12, 64, labs, true)
    expect(proud[3 * 20 + 8]).toBe(1)
    expect(proud[2 * 20 + 8]).toBe(1)
  })

  it('on equal edge, join the nearer colour', () => {
    // A 6 × 2 strip of the second near-black over the band's top edge: 8 px of edge on the paper, 8 on the ink.
    const level = page((x, y) => ((y === 3 || y === 4) && x >= 6 && x < 12 ? 2 : undefined))
    mergeSpecks(level, 20, 12, 64, labs, true)
    expect(level[3 * 20 + 8]).toBe(1)
  })

  it('on a cut-out, a spur of another colour still goes to the transparency it mostly touches', () => {
    // Labels: 0 transparent, 1 blue, 2 red. A 20 × 20 block with a 2 × 5 spur standing on it: 2 px on the block, 12 on nothing.
    const cut = [null, lab('#2040c0'), lab('#c02020')]
    const labels = new Int32Array(40 * 40)
    for (let y = 15; y < 35; y++) for (let x = 10; x < 30; x++) labels[y * 40 + x] = 1
    for (let y = 10; y < 15; y++) for (let x = 19; x < 21; x++) labels[y * 40 + x] = 2
    mergeSpecks(labels, 40, 40, 64, cut, true)
    expect(labels[12 * 40 + 19]).toBe(0)
    // The same spur in a near shade of the block's own colour is the block's edge, and stays opaque.
    const near = [null, lab('#151313'), lab('#231c1c')]
    const ink = new Int32Array(40 * 40)
    for (let y = 15; y < 35; y++) for (let x = 10; x < 30; x++) ink[y * 40 + x] = 1
    for (let y = 10; y < 15; y++) for (let x = 19; x < 21; x++) ink[y * 40 + x] = 2
    mergeSpecks(ink, 40, 40, 64, near, true)
    expect(ink[12 * 40 + 19]).toBe(1)
  })

  it('still join the colour they touch most, of colours equally far', () => {
    // A grey speck between ink and paper is about as far from both: the most edge decides, as before.
    const grey = page((x, y) => (y === 3 && x >= 6 && x < 12 ? 3 : undefined))
    mergeSpecks(grey, 20, 12, 64, labs, true)
    expect(grey[3 * 20 + 8]).toBe(0)
  })
})

describe('stacked shapes: a hole with an earlier shape deep inside it', () => {
  it("keeps an eye's white when only a later shade touches the rim around it", () => {
    // A dark rim round a pale shaded ring round the white of an eye. The rim is in front of a bar outside it, so it waits
    // for the bar and is painted after the white; the shade is in front of a dot on the white, so it is painted after the rim.
    // Only the shade is across the rim's hole, yet the white inside was painted first: without its hole the rim covers it.
    const [BG, RIM, SHADE, WHITE, BAR, DOT] = ['#346293', '#011a3e', '#7da1c3', '#fefefe', '#e58652', '#f34151']
    const color = (x: number, y: number) => {
      const r = Math.hypot(x - 100, y - 100)
      if (r < 26) return r >= 22 ? SHADE : x >= 112 && Math.abs(y - 100) < 4 ? DOT : WHITE
      if (r < 40) return RIM
      return x >= 130 && x < 170 && Math.abs(y - 100) < 6 ? BAR : BG
    }
    const px = new Uint8ClampedArray(200 * 200 * 4)
    for (let p = 0; p < 200 * 200; p++) {
      const c = color(p % 200, Math.floor(p / 200))
      px.set([parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16), 255], p * 4)
    }
    const paths = trace(px, 200, 200, { mode: 'palette', palette: [BG, RIM, SHADE, WHITE, BAR, DOT], speckle: 2, tolerance: 0.5, cornerAngle: 45, stacked: true }).paths
    const at = (fill: string) => paths.findIndex((p) => p.fill === fill)
    expect(at(WHITE)).toBeLessThan(at(RIM))
    expect(at(RIM)).toBeLessThan(at(SHADE))
    expect(parsePath(paths[at(RIM)].d)).toHaveLength(2)
  })
})

describe('a photo’s glint: a small spot that stands out stays (the jay’s eye)', () => {
  // A slate eye on white with a grey glint, 7 px across, in a core and a ring of blend: each a speck, 45 px together.
  const N = 80
  const WHITE = '#ececea'
  const SLATE = '#353f5c'
  const GLINT = '#8a8b93'
  const BLEND = '#5f6577'
  const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const eye = (glint: boolean) => {
    const px = new Uint8ClampedArray(N * N * 4)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const r = Math.hypot(x - 40, y - 40)
        const g = Math.hypot(x - 44, y - 37)
        px.set([...hex(glint && g < 2.6 ? GLINT : glint && g < 3.8 ? BLEND : r < 22 ? SLATE : WHITE), 255], (y * N + x) * 4)
      }
    return px
  }
  const options = { mode: 'palette', palette: [WHITE, SLATE, GLINT, BLEND], photo: true, stacked: true, speckle: 8, tolerance: 0.75, cornerAngle: 90 } as const

  it('keeps the glint as one shape in its core’s colour', () => {
    const traced = trace(eye(true), N, N, options)
    expect(traced.paths.filter((p) => p.fill === GLINT)).toHaveLength(1)
    expect(traced.paths.some((p) => p.fill === BLEND)).toBe(false)
    expect(render(traced)[37 * N + 44]).toBe(GLINT)
  })

  it('still clears a patch of blend on an edge: between its two sides, it is no spot', () => {
    // A 3 × 6 patch of the mix of the eye and the white, straddling the eye's rim: big enough to stand as a spot (18 px) and 0.28 from both sides, but on the way from one to the other.
    const MIX = '#9196a3'
    const mixed = { ...options, palette: [...options.palette, MIX] }
    const px = eye(false)
    for (let y = 37; y < 43; y++) for (let x = 60; x < 63; x++) px.set([...hex(MIX), 255], (y * N + x) * 4)
    expect(trace(px, N, N, mixed).paths.some((p) => p.fill === MIX)).toBe(false)
    // The same patch well inside the eye has one neighbour, and stays.
    const inside = eye(false)
    for (let y = 37; y < 43; y++) for (let x = 30; x < 33; x++) inside.set([...hex(GLINT), 255], (y * N + x) * 4)
    expect(trace(inside, N, N, options).paths.some((p) => p.fill === GLINT)).toBe(true)
  })

  it('leaves a spot on a cut-out’s silhouette to go as a spur', () => {
    // The same glint with the picture cut away beside it: its ring of blend touches transparency.
    const px = eye(true)
    for (let y = 0; y < N; y++) for (let x = 48; x < N; x++) px[(y * N + x) * 4 + 3] = 0
    const traced = trace(px, N, N, options)
    expect(traced.paths.some((p) => p.fill === GLINT || p.fill === BLEND)).toBe(false)
  })
})
