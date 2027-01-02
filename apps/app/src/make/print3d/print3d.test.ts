import { describe, expect, it } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { NO_INKS, type Doc } from '../../lib/doc'
import { PRINT_DEFAULTS, PRINT_KINDS, type PrintOptions } from '../options'
import { marchingSquares, ringArea, signedDistance } from './contour'
import { extrude, stlOf, threeMfOf, type Mesh } from './mesh'
import { lightness, printModel, printProblem } from './model'
import { cleanMask } from './masks'
import { APART } from './keychain'
import { rasterize } from './raster'
import { previewSvg } from './preview'

const square = (x: number, y: number, s: number) => `M${x} ${y}L${x + s} ${y}L${x + s} ${y + s}L${x} ${y + s}Z`
// A white page, a black square with a white square on it, and a red dot: three colors, cut out.
const doc: Doc = {
  width: 200,
  height: 100,
  paths: [
    { id: 'bg', d: square(0, 0, 200).replace('L200 200L0 200', 'L200 100L0 100'), fill: '#ffffff' },
    { id: 'a', d: square(20, 20, 60), fill: '#000000' },
    { id: 'b', d: square(35, 35, 30), fill: '#ffffff' },
    { id: 'c', d: 'M150 30C166 30 170 40 170 50C170 60 166 70 150 70C134 70 130 60 130 50C130 40 134 30 150 30Z', fill: '#ff0000' },
  ],
}
const opts = (o: Partial<PrintOptions>): PrintOptions => ({ ...PRINT_DEFAULTS, ...o })

/** Every edge is used once each way: the solid is closed and its faces agree on which side is out. */
function watertight(m: Mesh) {
  const edges = new Map<string, number>()
  const t = m.triangles
  for (let i = 0; i < t.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = t[i + k]
      const b = t[i + ((k + 1) % 3)]
      const key = `${a},${b}`
      edges.set(key, (edges.get(key) ?? 0) + 1)
    }
  for (const [key, n] of edges) {
    const [a, b] = key.split(',')
    if (n !== 1 || edges.get(`${b},${a}`) !== 1) return false
  }
  return true
}

/** The mesh's volume (divergence theorem): positive when its faces point out. */
function volume(m: Mesh) {
  const v = m.vertices
  const t = m.triangles
  let s = 0
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i] * 3, t[i + 1] * 3, t[i + 2] * 3]
    s += v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) - v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c]) + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c])
  }
  return s / 6
}

describe('3D print', () => {
  it('finds outlines one way around and holes the other', () => {
    const w = 10
    const v = new Float32Array(w * w).fill(-1)
    for (let j = 2; j < 8; j++) for (let i = 2; i < 8; i++) v[j * w + i] = i >= 4 && i < 6 && j >= 4 && j < 6 ? -1 : 1
    const rings = marchingSquares({ w, h: w, v })
    expect(rings).toHaveLength(2)
    const areas = rings.map(ringArea).sort((a, b) => a - b)
    expect(areas[0]).toBeLessThan(0)
    expect(areas[1]).toBeGreaterThan(0)
    // 6 × 6 cells and 2 × 2, each edge half a cell out from the cell centers, less the corners cut at 45°.
    expect(areas[1]).toBeCloseTo(35.5, 1)
    expect(-areas[0]).toBeCloseTo(3.5, 1)
  })

  it('measures the signed distance to a region’s edge', () => {
    const w = 20
    const on = new Uint8Array(w * w)
    for (let j = 5; j < 15; j++) for (let i = 5; i < 15; i++) on[j * w + i] = 1
    const sd = signedDistance(on, w, w)
    expect(sd[10 * w + 5]).toBeCloseTo(-0.5)
    expect(sd[10 * w + 4]).toBeCloseTo(0.5)
    expect(sd[10 * w + 1]).toBeCloseTo(3.5)
  })

  it('drops specks and fills pinholes, but not the space around the art', () => {
    const w = 12
    const on = new Uint8Array(w * w)
    for (let j = 2; j < 10; j++) for (let i = 2; i < 10; i++) on[j * w + i] = 1
    on[5 * w + 5] = 0
    on[0] = 1
    const out = cleanMask(on, w, w, 3)
    expect(out[5 * w + 5]).toBe(1)
    expect(out[0]).toBe(0)
    expect(out[w + 1]).toBe(0)
  })

  it('ranks colors by lightness', () => {
    expect(lightness('#000000')).toBeCloseTo(0)
    expect(lightness('#ffffff')).toBeCloseTo(1)
    expect(lightness('#ff0000')).toBeLessThan(lightness('#00ff00'))
  })

  it('says what is wrong with a size', () => {
    expect(printProblem(opts({ width: 5 }))).toMatch(/width/)
    expect(printProblem(opts({ kind: 'cutter', height: 100 }))).toMatch(/height/)
    expect(printProblem(opts({ kind: 'cutter', base: 0 }))).toBeNull()
    expect(printProblem(opts({ raise: Number.NaN }))).toMatch(/relief/)
    expect(() => printModel(doc, NO_INKS, opts({ width: 0 }))).toThrow(/width/)
  })

  it('stands each color of a relief at its own height, darkest tallest, on a plate', () => {
    const m = printModel(doc, NO_INKS, opts({ width: 100 }))!
    expect(m.width).toBeGreaterThan(100)
    expect(m.width).toBeLessThan(102)
    const by = Object.fromEntries(m.parts.map((p) => [p.name, p]))
    expect(Object.keys(by)).toEqual(['Plate', 'Color #FFFFFF', 'Color #FF0000', 'Color #000000'])
    expect(by['Plate'].z1).toBe(2)
    expect(by['Color #000000'].z1).toBeCloseTo(5)
    expect(by['Color #FF0000'].z1).toBeCloseTo(4)
    expect(by['Color #FFFFFF'].z1).toBeCloseTo(3)
    // The black square has the white square cut out of it: what shows, not the whole shape.
    expect(by['Color #000000'].polygons).toHaveLength(1)
    expect(by['Color #000000'].polygons[0].holes).toHaveLength(1)
    const light = printModel(doc, NO_INKS, opts({ tallest: 'light' }))!
    expect(light.parts.find((p) => p.name === 'Color #FFFFFF')!.z1).toBeCloseTo(5)
  })

  it('shares heights when there are more colors than layers in the relief', () => {
    const m = printModel(doc, NO_INKS, opts({ raise: 0.4 }))!
    expect(m.colors).toBe(3)
    expect(m.steps).toBe(2)
    const z = m.parts.slice(1).map((p) => Math.round(p.z1 * 100) / 100)
    expect(z).toEqual([2.2, 2.2, 2.4])
  })

  it('makes closed solids that face out', () => {
    for (const kind of ['relief', 'cutter', 'keychain'] as const) {
      const m = printModel(doc, NO_INKS, opts({ kind, ...PRINT_KINDS[kind] }))!
      expect(m.parts.length).toBeGreaterThan(0)
      for (const p of m.parts) {
        const mesh = extrude(p, m.depth)
        expect(watertight(mesh), `${kind} ${p.name}`).toBe(true)
        expect(volume(mesh), `${kind} ${p.name}`).toBeGreaterThan(0)
      }
    }
  })

  it('leaves out a relief’s background when asked, and a keychain’s always', () => {
    const m = printModel(doc, NO_INKS, opts({ noBackground: true }))!
    // The page is gone; the white square on the black one is art, so it stays.
    expect(m.parts.map((p) => p.name)).toEqual(['Plate', 'Color #FFFFFF', 'Color #FF0000', 'Color #000000'])
    const plate = m.parts[0]
    expect(plate.polygons).toHaveLength(2)
    const key = printModel(doc, NO_INKS, opts({ kind: 'keychain', ...PRINT_KINDS.keychain }))!
    expect(key.parts[0].name).toBe('Plate')
    expect(key.parts[0].color).toBe('#ffffff')
    // The ring's hole is a hole in the plate.
    expect(key.parts[0].polygons.some((p) => p.holes.length > 0)).toBe(true)
  })

  it('prints a dashed line as its dashes', () => {
    const line = (dash?: number[]): Doc => ({ width: 100, height: 20, paths: [{ id: 'l', d: 'M5 10L95 10', fill: '#000000', stroke: 6, line: { cap: 'butt', ...(dash ? { dash } : {}) } }] })
    const pieces = (d: Doc) => printModel(d, NO_INKS, opts({ width: 100 }))!.parts.find((p) => p.name === 'Color #000000')!.polygons.length
    expect(pieces(line())).toBe(1)
    expect(pieces(line([3, 2]))).toBe(3)
    // Too many dashes to work out: printed whole.
    expect(pieces(line([0.001, 0.001]))).toBe(1)
  })

  it('walls a cookie cutter around the outline with a flange at the bottom', () => {
    const m = printModel(doc, NO_INKS, opts({ kind: 'cutter', width: 80, height: 12 }))!
    const [wall, lip] = m.parts
    expect(wall.z1).toBe(12)
    expect(lip.z1).toBeCloseTo(1.6)
    expect(m.tall).toBe(12)
    // One wall around the square (the white square on it is art too, so no wall inside) and one around the dot; a wall is a band, so it has a hole.
    expect(wall.polygons).toHaveLength(2)
    expect(wall.polygons.every((p) => p.holes.length >= 1)).toBe(true)
  })

  it('writes a binary STL and a 3MF a slicer opens', () => {
    const m = printModel(doc, NO_INKS, opts({}))!
    const meshes = m.parts.map((p) => extrude(p, m.depth))
    const stl = stlOf(meshes)
    const count = new DataView(stl.buffer).getUint32(80, true)
    expect(stl.length).toBe(84 + count * 50)
    expect(count).toBe(meshes.reduce((n, x) => n + x.triangles.length / 3, 0))
    const files = unzipSync(threeMfOf(meshes, 'test & co'))
    expect(Object.keys(files).sort()).toEqual(['3D/3dmodel.model', '[Content_Types].xml', '_rels/.rels'])
    const xml = strFromU8(files['3D/3dmodel.model'])
    expect(xml).toContain('unit="millimeter"')
    expect(xml).toContain('displaycolor="#000000FF"')
    expect(xml).toContain('test &amp; co')
    expect(xml.match(/<component /g)).toHaveLength(meshes.length)
  })

  it('draws a preview', () => {
    const m = printModel(doc, NO_INKS, opts({}), false)!
    const svg = previewSvg(m)
    expect(svg).toMatch(/^<svg /)
    expect(svg).toContain('#000000')
  })

  it('has nothing to print with every color removed', () => {
    expect(printModel(doc, { ...NO_INKS, removed: ['#ffffff', '#000000', '#ff0000'] }, opts({}))).toBeNull()
  })
})

describe('3D print shapes', () => {
  const page = (paths: Doc['paths']): Doc => ({ width: 200, height: 100, paths })
  const boundsOfPart = (polys: { outer: { x: number; y: number }[] }[]) => {
    const xs = polys.flatMap((p) => p.outer.map((q) => q.x))
    const ys = polys.flatMap((p) => p.outer.map((q) => q.y))
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
  }

  it('fills lines as bands of their width, a closed line all the way around', () => {
    const g = rasterize([{ rings: [[{ x: 0, y: 5 }, { x: 10, y: 5 }]], stroke: 2, ink: 0 }], 0.1, 1)!
    const at = (x: number, y: number) => g.ink[Math.floor((y - g.oy) / g.cell) * g.w + Math.floor((x - g.ox) / g.cell)]
    expect(at(5, 5)).toBe(0)
    expect(at(5, 5.9)).toBe(0)
    expect(at(5, 6.3)).toBe(-1)
    // Round caps: half the width past each end.
    expect(at(10.8, 5)).toBe(0)
    const ring = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
    const closed = rasterize([{ rings: [[...ring, ring[0]]], stroke: 1, ink: 0 }], 0.1, 1)!
    const on = (x: number, y: number) => closed.ink[Math.floor((y - closed.oy) / closed.cell) * closed.w + Math.floor((x - closed.ox) / closed.cell)]
    expect(on(0, 5)).toBe(0)
    expect(on(5, 5)).toBe(-1)
    const lines = printModel(page([{ id: 'l', d: 'M20 50L180 50', fill: '#112233', stroke: 6 }]), NO_INKS, opts({}))!
    expect(lines.parts.map((p) => p.name)).toEqual(['Plate', 'Color #112233'])
  })

  it('mirrors a cookie cutter, so the cookie comes out the right way around', () => {
    // A big square on the left and a small one on the right: mirrored, the big one's wall is on the right.
    const m = printModel(page([{ id: 'a', d: square(10, 10, 60), fill: '#000000' }, { id: 'b', d: square(150, 30, 20), fill: '#000000' }]), NO_INKS, opts({ kind: 'cutter', width: 80, height: 12 }))!
    const walls = m.parts[0].polygons.map((p) => boundsOfPart([p])).sort((a, b) => a.x0 - b.x0)
    expect(walls).toHaveLength(2)
    expect(walls[0].x1 - walls[0].x0).toBeLessThan(walls[1].x1 - walls[1].x0)
  })

  it('joins a keychain of separate pieces into one plate, with its ring on it', () => {
    const two = page([{ id: 'a', d: square(20, 20, 60), fill: '#000000' }, { id: 'b', d: square(120, 20, 60), fill: '#000000' }])
    const m = printModel(two, NO_INKS, opts({ kind: 'keychain', ...PRINT_KINDS.keychain }))!
    expect(m.parts[0].polygons).toHaveLength(1)
    // The ring's hole is the plate's hole, clear of the art.
    const plate = m.parts[0].polygons[0]
    expect(plate.holes).toHaveLength(1)
    const hole = boundsOfPart([{ outer: plate.holes[0] }])
    for (const piece of m.parts[1].polygons) {
      const p = boundsOfPart([piece])
      expect(hole.x1 < p.x0 || hole.x0 > p.x1 || hole.y1 < p.y0).toBe(true)
    }
    expect(() => printModel(page([{ id: 'a', d: square(0, 0, 10), fill: '#000000' }, { id: 'b', d: square(190, 90, 10), fill: '#000000' }]), NO_INKS, opts({ kind: 'keychain', width: 300, base: 3, raise: 1.2 }))).toThrow(APART)
  })

  it('puts a keychain’s ring where it meets the plate on art that dips in the middle', () => {
    const heart = page([{ id: 'h', d: 'M100 60C100 20 30 10 20 60C15 100 70 140 100 180C130 140 185 100 180 60C170 10 100 20 100 60Z', fill: '#ff0000' }])
    const m = printModel({ ...heart, height: 200 }, NO_INKS, opts({ kind: 'keychain', width: 50, base: 3, raise: 1.2 }))!
    const plate = m.parts[0].polygons
    expect(plate).toHaveLength(1)
    expect(plate[0].holes).toHaveLength(1)
    const art = m.parts[1]
    for (const mesh of [extrude(m.parts[0], m.depth), extrude(art, m.depth)]) expect(watertight(mesh)).toBe(true)
  })

  it('leaves out of a keychain a speck its plate leaves out, so nothing floats', () => {
    const m = printModel(page([{ id: 'a', d: square(20, 20, 60), fill: '#000000' }, { id: 'b', d: square(150, 40, 2), fill: '#ff0000' }]), NO_INKS, opts({ kind: 'keychain', width: 50, base: 3, raise: 1.2 }))!
    expect(m.parts.map((p) => p.name)).toEqual(['Plate', 'Color #000000'])
  })

  it('has nothing to print on a keychain whose pieces are all too small at its width', () => {
    const dots = page(Array.from({ length: 8 }, (_, k) => ({ id: `d${k}`, d: square(5 + k * 25, 45, 10), fill: '#000000' })))
    expect(printModel(dots, NO_INKS, opts({ kind: 'keychain', width: 10, base: 3, raise: 1.2 }))).toBeNull()
  })

  it('fills from the exact rings when thinned ones cross', () => {
    const outer = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
    const hole = [{ x: 2, y: 2 }, { x: 2, y: 8 }, { x: 8, y: 8 }, { x: 8, y: 2 }]
    // A thinned hole that pokes out through the outline.
    const crossing = [{ x: 2, y: 2 }, { x: 2, y: 8 }, { x: 12, y: 8 }, { x: 12, y: 2 }]
    const mesh = extrude({ name: 'x', color: '#000000', polygons: [{ outer, holes: [crossing], exact: { outer, holes: [hole] } }], z0: 0, z1: 1 }, 10)
    expect(watertight(mesh)).toBe(true)
    expect(volume(mesh)).toBeCloseTo(100 - 36)
  })
})

describe('3D print file', () => {
  it('names the file for its kind and type, and says when there is nothing to print', async () => {
    const { printFile } = await import('./file')
    const three = printFile(doc, NO_INKS, opts({}), 'logo')
    expect(three.name).toBe('logo-relief.3mf')
    expect(three.blob.type).toBe('model/3mf')
    const stl = printFile(doc, NO_INKS, opts({ kind: 'cutter', format: 'stl', width: 80 }), 'logo')
    expect(stl.name).toBe('logo-cutter.stl')
    expect(stl.blob.size).toBeGreaterThan(84)
    expect(() => printFile(doc, { ...NO_INKS, removed: ['#ffffff', '#000000', '#ff0000'] }, opts({}), 'logo')).toThrow(/nothing to print/)
    expect(() => printFile(doc, NO_INKS, opts({}), 'logo', 10)).toThrow(/too much fine detail/)
  })
})
