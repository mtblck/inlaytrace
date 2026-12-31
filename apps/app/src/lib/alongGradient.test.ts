import { beforeAll, describe, expect, it } from 'vitest'
import { alongParts, checkPoints, loadBands, moveAlong, stopColorAt, tidyLine, type AlongGradient } from './alongGradient'
import { buildSvg, docFromTrace, NO_INKS, type Doc } from './doc'
import { importSvg } from './svgImport'
import { checkGradient, moveGradient } from './svg'
import { buildEps, buildPdf } from './vectorExport'
import { strFromU8 } from 'fflate'
import { withPoints, withType } from './gradientEdit'

const stops = [
  { offset: 0, color: '#ff0000' },
  { offset: 1, color: '#0000ff' },
]
/** A gentle arc across a 200 × 100 box. */
const arc: [number, number][] = Array.from({ length: 21 }, (_, i) => [10 + i * 9, 50 - 30 * Math.sin((i / 20) * Math.PI)])
const g: AlongGradient = { type: 'along', points: arc, stops }
const box = { x: 0, y: 0, w: 200, h: 100 }

const inside = (pt: [number, number], d: string) => {
  const poly = d.slice(1, -1).split('L').map((p) => p.split(' ').map(Number))
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]
    const [xj, yj] = poly[j]
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) hit = !hit
  }
  return hit
}
const red = (hex: string) => parseInt(hex.slice(1, 3), 16)

/** The color the parts paint at a point: the last one painted that holds it. */
beforeAll(() => loadBands())

function paintedAt(parts: NonNullable<ReturnType<typeof alongParts>>, pt: [number, number]): number | null {
  let out: number | null = null
  for (const b of parts.bands) {
    if (!inside(pt, b.d)) continue
    const [dx, dy] = [b.x2 - b.x1, b.y2 - b.y1]
    const t = Math.min(1, Math.max(0, ((pt[0] - b.x1) * dx + (pt[1] - b.y1) * dy) / (dx * dx + dy * dy)))
    out = red(b.from) + (red(b.to) - red(b.from)) * t
  }
  return out
}

/** The color a point should have: the stops' color where the line is nearest. */
function idealAt(pt: [number, number]): number {
  const fine = Array.from({ length: 2001 }, (_, i) => i / 2000)
  const len: number[] = [0]
  for (let i = 1; i < arc.length; i++) len.push(len[i - 1] + Math.hypot(arc[i][0] - arc[i - 1][0], arc[i][1] - arc[i - 1][1]))
  const total = len[len.length - 1]
  let best = Infinity
  let at = 0
  for (const t of fine) {
    const want = t * total
    let k = 1
    while (k < arc.length - 1 && len[k] < want) k++
    const f = (want - len[k - 1]) / (len[k] - len[k - 1])
    const p = [arc[k - 1][0] + (arc[k][0] - arc[k - 1][0]) * f, arc[k - 1][1] + (arc[k][1] - arc[k - 1][1]) * f]
    const d = Math.hypot(p[0] - pt[0], p[1] - pt[1])
    if (d < best) [best, at] = [d, t]
  }
  return red(stopColorAt(stops, at))
}

describe('a gradient along a line', () => {
  it('checks its points: two or more, finite, with some length', () => {
    expect(checkPoints([[0, 0], [10, 0]])).toEqual([[0, 0], [10, 0]])
    expect(checkPoints([[0, 0]])).toBeNull()
    expect(checkPoints([[0, 0], [0, 0]])).toBeNull()
    expect(checkPoints([[0, 0], [0.1, 0]])).toBeNull()
    expect(checkPoints([[0, 0], [NaN, 1]])).toBeNull()
    expect(checkPoints('0,0 1,1')).toBeNull()
    expect(checkGradient({ type: 'along', points: [[0, 0], [5, 5]], stops, transform: [1, 0, 0, 1, 0, 0] })).toBeNull()
    expect(checkGradient({ type: 'along', points: [[0, 0], [5, 5]], stops })).toMatchObject({ type: 'along' })
  })

  it('tidies a drawn line to the points that bend it', () => {
    const drawn = Array.from({ length: 200 }, (_, i) => ({ x: i, y: i < 100 ? 0 : i - 100 }))
    const tidy = tidyLine(drawn, 0.5)
    expect(tidy).toHaveLength(3)
    expect(tidy[1][0]).toBeGreaterThanOrEqual(99)
    expect(tidy[1][0]).toBeLessThanOrEqual(100)
    // Drawn out and back over itself: the turn stays.
    expect(tidyLine([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }, { x: 75, y: 0.05 }, { x: 50, y: 0.1 }], 0.3)).toEqual([[0, 0], [100, 0], [50, 0.1]])
    const wiggle = Array.from({ length: 2000 }, (_, i) => ({ x: i, y: Math.sin(i) * 20 }))
    expect(tidyLine(wiggle, 0.01).length).toBeLessThanOrEqual(256)
  })

  it('paints each point about the color of where the line is nearest', () => {
    const parts = alongParts(g, box)!
    let worst = 0
    let sum = 0
    let n = 0
    for (let x = 2; x < 200; x += 7)
      for (let y = 2; y < 100; y += 7) {
        const got = paintedAt(parts, [x, y])
        expect(got).not.toBeNull()
        const err = Math.abs(got! - idealAt([x, y]))
        worst = Math.max(worst, err)
        sum += err
        n++
      }
    // Out of 255: on average within a level or two, and nowhere a visible jump.
    expect(sum / n).toBeLessThan(2)
    expect(worst).toBeLessThan(12)
  })

  it('carries the end colors on past both ends of the line', () => {
    const parts = alongParts({ type: 'along', points: [[50, 50], [150, 50]], stops }, box)!
    expect(paintedAt(parts, [5, 10])).toBe(255)
    expect(paintedAt(parts, [195, 90])).toBe(0)
  })

  it('moves with its shape: the points, not a matrix', () => {
    expect(moveAlong(g, [2, 0, 0, 2, 10, 0]).points[0]).toEqual([30, 100])
    expect(moveGradient(g, [1, 0, 0, 1, 5, 5])).not.toHaveProperty('transform')
  })

  it('switches from and to linear along the same ends', () => {
    const linear = checkGradient({ type: 'linear', x1: 0, y1: 0, x2: 100, y2: 0, stops })!
    const along = withType(linear, 'along')
    expect(along).toEqual({ type: 'along', points: [[0, 0], [100, 0]], stops })
    expect(withType(withPoints(along, arc.map(([x, y]) => ({ x, y })), 0.1), 'linear')).toMatchObject({ x1: 10, y1: 50, x2: 190, y2: 50 })
  })
})

describe('exporting a gradient along a line', () => {
  const doc: Doc = { ...docFromTrace({ width: 200, height: 100, paths: [{ d: 'M0 0L200 0L200 100L0 100Z', fill: '#800080' }] }) }
  doc.paths = doc.paths.map((p) => ({ ...p, gradient: g, name: 'Sky' }))

  it('writes SVG every program draws: a clip, plain linear gradients, and the line for Inlay', () => {
    const svg = buildSvg(doc, NO_INKS)
    expect(svg).toMatch(/<clipPath id="cl-[^"]+"><path d="M0 0L200 0L200 100L0 100Z"\/><\/clipPath>/)
    expect(svg).toMatch(/<g id="Sky" clip-path="url\(#cl-/)
    expect(svg).toContain('data-inlay-along="10,50')
    expect((svg.match(/<linearGradient /g) ?? []).length).toBeGreaterThan(8)
    expect(svg).not.toContain('<image')
  })

  it('opens again as the one shape with its gradient and name', () => {
    const { trace, notes } = importSvg(buildSvg(doc, NO_INKS))
    expect(notes).toEqual([])
    expect(trace.paths).toHaveLength(1)
    expect(trace.paths[0]).toMatchObject({ d: 'M0 0L200 0L200 100L0 100Z', name: 'Sky', gradient: { type: 'along', stops } })
    expect(trace.paths[0].gradient).toMatchObject({ points: arc.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]) })
  })

  it('keeps the line under a moved group, and says when transparency is lost', () => {
    const svg = buildSvg({ ...doc, paths: doc.paths.map((p) => ({ ...p, opacity: 0.5 })) }, NO_INKS).replace(/<g id="Sky"/, '<g transform="translate(10 0)"><g id="Sky"').replace('</svg>', '</g></svg>')
    const { trace, notes } = importSvg(svg)
    expect(notes).toEqual(['transparency (drawn opaque)'])
    expect(trace.paths[0].gradient).toMatchObject({ type: 'along', points: expect.arrayContaining([[20, 50]]) })
  })

  it('keeps the gradient on at most 200 opened shapes, the rest in their average color', () => {
    const group = buildSvg(doc, NO_INKS)
    const one = /<g id="Sky"[^]*?<\/g>/.exec(group)![0]
    const defs = /<defs>[^]*<\/defs>/.exec(group)![0]
    const { trace, notes } = importSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">${defs}${one.repeat(201)}</svg>`)
    expect(trace.paths.filter((p) => p.gradient).length).toBe(200)
    expect(trace.paths).toHaveLength(201)
    expect(notes).toEqual(['gradient along a line (drawn in its average color)'])
  })

  it('gives its bands ids no named shape can take', () => {
    const svg = buildSvg(doc, NO_INKS)
    const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.some((id) => /^gr-.+\.\d+$/.test(id))).toBe(true)
  })

  it('draws it in PDF and EPS as shadings clipped to the shape', () => {
    const drawing = { width: 200, height: 100, background: null, paths: [{ d: doc.paths[0].d, fill: '#800080', gradient: g }] }
    const size = { width: 200, height: 100, unit: 'px' as const }
    const pdf = buildPdf(drawing, size)
    expect((strFromU8(pdf, true).match(/\/ShadingType 2/g) ?? []).length).toBeGreaterThan(8)
    const eps = buildEps(drawing, size)
    expect(eps).toContain('%%LanguageLevel: 3')
    // Clipped to the shape once, then each band clipped to itself inside it.
    expect(eps).toMatch(/gsave\n[^]*?clip newpath\n0\.502 0 0\.502 setrgbcolor/)
    expect((eps.match(/shfill/g) ?? []).length).toBeGreaterThan(8)
  })
})
