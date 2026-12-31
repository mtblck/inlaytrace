/**
 * The Stencil card's file: the dark parts of the drawing cut out of a sheet,
 * with bridges, so the middles of letters like O, A and B (islands of sheet
 * with nothing round them but cut) stay attached and don't fall out.
 *
 * The parts to cut are what shows of the drawing's dark shapes (or its light
 * ones), joined into one area. Every hole in that area is an island: each gets a bridge,
 * a strip of sheet left across the cut, where the island comes nearest the
 * area's outside edge (the shortest way across, so the bridge crosses only
 * cut), and a second on its far side once it is big enough to need two. The
 * sheet runs past the drawing by a margin, so nothing in it is cut free
 * along the page's edge.
 *
 * The booleans are paper.js's, lazy-loaded (src/lib/paper.ts) and passed in,
 * as for Combine (lib/boolean.ts).
 */
import type PaperNS from 'paper/dist/paper-core'
import { scopeFor } from '../lib/mirror'
import { parsePath, type Subpath } from '../lib/pathdata'
import { flatten } from '../lib/polyline'
import type { Drawable } from '../lib/vectorExport'
import { rgbOf } from '../lib/colors'
import { cutSvgOf } from '../lib/cutFile'
import type { ExportSize } from '../lib/exportSize'

type Paper = typeof PaperNS
type Item = InstanceType<Paper['PathItem']>
type Path = InstanceType<Paper['Path']>
type Point = InstanceType<Paper['Point']>

export type StencilCut = 'dark' | 'light'

/** Drawing px, as the drawing's own shapes. */
export type StencilShape = {
  /** The parts cut out of the sheet, bridges taken out of them. */
  cut: Subpath[]
  /** The sheet's edge: the page and its margin. */
  sheet: { x: number; y: number; width: number; height: number }
  islands: number
  bridges: number
  /** The drawing has no filled shapes at all (a Centerline trace is all lines): nothing to cut either way. */
  noShapes?: boolean
}

/** Points tried along a hole for its bridges, at most: half a bridge apart on a small one. */
const MOST_SAMPLES = 160
/** A hole whose edge is this many bridge widths round gets a second bridge, on its far side. */
const TWO_BRIDGES = 12

const luma = (hex: string) => {
  const [r, g, b] = rgbOf(hex)
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

/** The fills that are cut: those darker (or lighter) than the middle. With none dark, the darkest; with none light, none (a one-ink drawing's light part is the sheet itself). */
export function cutFills(drawing: Drawable, cut: StencilCut): Set<string> {
  const fills = [...new Set(drawing.paths.filter((p) => p.stroke == null).map((p) => p.fill.toLowerCase()))]
  const dark = cut === 'dark'
  const picked = fills.filter((f) => (dark ? luma(f) < 0.5 : luma(f) >= 0.5))
  if (picked.length || !fills.length || !dark) return new Set(picked)
  const sorted = [...fills].sort((a, b) => luma(a) - luma(b))
  return new Set([dark ? sorted[0] : sorted[sorted.length - 1]])
}

/** A ring's points, a fine polyline, in a grid of cells `cell` wide: for the nearest point to many others, quickly. */
function nearIndex(path: Path, cell: number) {
  const pts: { x: number; y: number }[] = []
  for (const sub of parsePath(path.pathData)) {
    const flat = flatten(sub, 12)
    for (let i = 0; i < flat.length; i++) {
      const a = flat[i]
      const b = flat[(i + 1) % flat.length]
      // Densified, so a long straight side has points along it, not only at its ends.
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (cell / 4)))
      for (let k = 0; k < n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n })
    }
  }
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of pts) {
    x0 = Math.min(x0, p.x)
    y0 = Math.min(y0, p.y)
    x1 = Math.max(x1, p.x)
    y1 = Math.max(y1, p.y)
  }
  // No cell finer than the ring's points are spread, so a far point isn't searched for cell by empty cell.
  cell = Math.max(cell, Math.sqrt(((x1 - x0) * (y1 - y0)) / Math.max(1, pts.length)) * 2)
  const reach = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / cell) + 2
  const grid = new Map<string, number[]>()
  pts.forEach((p, i) => {
    const key = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`
    const list = grid.get(key)
    if (list) list.push(i)
    else grid.set(key, [i])
  })
  /** The ring's nearest point to `p`: rings of cells searched outward until none nearer can lie further out. */
  return (p: { x: number; y: number }) => {
    const cx = Math.floor(p.x / cell)
    const cy = Math.floor(p.y / cell)
    let best = -1
    let bestD = Infinity
    const look = (x: number, y: number) => {
      for (const i of grid.get(`${x},${y}`) ?? []) {
        const d = Math.hypot(pts[i].x - p.x, pts[i].y - p.y)
        if (d < bestD) {
          bestD = d
          best = i
        }
      }
    }
    for (let ring = 0; ring <= reach; ring++) {
      // Just the cells on this ring's edge.
      for (let dx = -ring; dx <= ring; dx++) {
        look(cx + dx, cy - ring)
        if (ring) look(cx + dx, cy + ring)
      }
      for (let dy = -ring + 1; dy <= ring - 1; dy++) {
        look(cx - ring, cy + dy)
        look(cx + ring, cy + dy)
      }
      if (best >= 0 && bestD <= ring * cell) break
    }
    return best >= 0 ? pts[best] : null
  }
}

/** Why a stencil has nothing to cut, in words: for the preview and the download. */
export function nothingToCut(st: StencilShape, cut: StencilCut): string {
  if (st.noShapes) return 'The drawing is all lines, with no shapes to cut out: pick a look with shapes, like Logo.'
  return `Nothing in the drawing is ${cut} enough to cut: choose ${cut === 'dark' ? 'Light' : 'Dark'} parts under Cut out.`
}

/** Points along a ring, about `step` apart (at most `most` of them), with how far along each lies. */
function samples(path: Path, step: number, most: number): { at: number; p: Point }[] {
  const n = Math.max(8, Math.min(most, Math.ceil(path.length / step)))
  return Array.from({ length: n }, (_, i) => {
    const at = (path.length * i) / n
    return { at, p: path.getPointAt(at)! }
  })
}

/**
 * The stencil of `drawing`: `bridge` and `margin` in drawing px. `tiled`
 * says no shape overlaps another (Tiled, a photo cut out, one ink), which
 * spares working through the shapes in paint order.
 */
export function stencilOf(paper: Paper, drawing: Drawable, o: { cut: StencilCut; bridge: number; margin: number; tiled?: boolean }): StencilShape {
  const s = scopeFor(paper)
  // At least a bridge wide, so a bridge out to the page's edge still ends on sheet.
  const margin = Math.max(o.margin, o.bridge)
  const sheet = { x: -margin, y: -margin, width: drawing.width + 2 * margin, height: drawing.height + 2 * margin }
  const fills = cutFills(drawing, o.cut)
  const parts = drawing.paths.filter((p) => p.stroke == null && fills.has(p.fill.toLowerCase()))
  if (!drawing.paths.some((p) => p.stroke == null)) return { cut: [], sheet, islands: 0, bridges: 0, noShapes: true }
  const item = (d: string) => new s.CompoundPath({ pathData: d, insert: false }) as Item
  let area: Item | null
  if (o.tiled) {
    // Tiled shapes don't overlap, so what shows of the cut colors is just their shapes, joined (two recolored to
    // one fill can touch) pairwise, so no join is of one big area and a small piece.
    let items = parts.map((p) => item(p.d))
    while (items.length > 1) items = Array.from({ length: Math.ceil(items.length / 2) }, (_, i) => (items[2 * i + 1] ? (items[2 * i].unite(items[2 * i + 1], { insert: false }) as Item) : items[2 * i]))
    area = items[0] ?? null
  } else {
    // Stacked or nested shapes, in paint order: one painted over a shape to cut covers it, so it is taken back out.
    area = null
    for (const p of drawing.paths) {
      if (p.stroke != null) continue
      const cuts = fills.has(p.fill.toLowerCase())
      if (!cuts && !area) continue
      const it = item(p.d)
      if (cuts) area = area ? (area.unite(it, { insert: false }) as Item) : it
      else if (area!.bounds.intersects(it.bounds)) area = area!.subtract(it, { insert: false }) as Item
    }
  }
  if (!area || !area.pathData) return { cut: [], sheet, islands: 0, bridges: 0 }
  const rings = ((area as unknown as { children?: Path[] }).children ?? [area as unknown as Path]).filter((r) => r.length > 0)
  // A ring inside an odd number of others is a hole in the area: an island of sheet.
  const inside = (r: Path, q: Path) => r !== q && Math.abs(q.area) > Math.abs(r.area) && q.bounds.contains(r.bounds) && q.contains(r.interiorPoint ?? r.firstSegment.point)
  const depth = new Map(rings.map((r) => [r, rings.filter((q) => inside(r, q)).length]))
  const holes = rings.filter((r) => depth.get(r)! % 2 === 1)
  const w = o.bridge
  const strips: Item[] = []
  const near = new Map<Path, ReturnType<typeof nearIndex>>()
  for (const hole of w > 0 ? holes : []) {
    // The ring round it: the smallest of those it lies in, one level out.
    const round = rings.filter((q) => depth.get(q) === depth.get(hole)! - 1 && inside(hole, q)).sort((a, b) => Math.abs(a.area) - Math.abs(b.area))[0]
    if (!round) continue
    let nearest = near.get(round)
    if (!nearest) near.set(round, (nearest = nearIndex(round, Math.max(w, 1e-3) * 2)))
    const pts = samples(hole, w / 2, MOST_SAMPLES).map(({ at, p }) => {
      const q = nearest(p) ?? p
      return { at, p, q: new s.Point(q.x, q.y), d: Math.hypot(q.x - p.x, q.y - p.y) }
    })
    const first = pts.reduce((a, b) => (b.d < a.d ? b : a))
    const picks = [first]
    if (hole.length >= TWO_BRIDGES * w) {
      // The far side: at least a third of the way round from the first, either way.
      const apart = (a: number) => Math.min(Math.abs(a - first.at), hole.length - Math.abs(a - first.at))
      const far = pts.filter((x) => apart(x.at) >= hole.length / 3)
      if (far.length) picks.push(far.reduce((a, b) => (b.d < a.d ? b : a)))
    }
    for (const { p, q, d } of picks) {
      if (d < 1e-6) continue
      const u = q.subtract(p).divide(d)
      const n = new s.Point(-u.y, u.x).multiply(w / 2)
      // A little past either end, so no sliver of cut is left along the edges it joins.
      const a = p.subtract(u.multiply(w / 4))
      const b = q.add(u.multiply(w / 4))
      strips.push(new s.Path({ segments: [a.add(n), b.add(n), b.subtract(n), a.subtract(n)], closed: true, insert: false }) as unknown as Item)
    }
  }
  // Every strip in one go: one boolean, however many islands.
  const cut = strips.length ? (area.subtract(new s.CompoundPath({ children: strips, insert: false }) as Item, { insert: false }) as Item) : area
  return { cut: cut.pathData ? parsePath(cut.pathData) : [], sheet, islands: holes.length, bridges: strips.length }
}

/**
 * The stencil as a cut file (lib/cutFile's red hairlines): the sheet's edge and the parts cut out of it.
 * `size` is the drawing's export size; the sheet's margin adds to it at the same scale.
 */
export function stencilSvg(st: StencilShape, drawingWidth: number, size: ExportSize): string {
  const k = st.sheet.width / (drawingWidth || 1)
  const { x, y, width: w, height: h } = st.sheet
  const edge: Subpath = { nodes: [{ x, y, in: null, out: null }, { x: x + w, y, in: null, out: null }, { x: x + w, y: y + h, in: null, out: null }, { x, y: y + h, in: null, out: null }], closed: true }
  return cutSvgOf({ cut: [edge, ...st.cut], score: [] }, st.sheet, { width: size.width * k, height: (size.width * k * h) / w, unit: size.unit })
}
