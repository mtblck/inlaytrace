/**
 * The laser cut file: outlines only, no fills. Every edge is written once, so
 * a laser never goes over the same line twice: two shapes that meet share
 * their edge exactly (Inlay fits each color boundary once), and here that edge
 * is kept once and the kept edges are joined end to end into long paths.
 *
 * Cut lines are red hairlines and score lines blue ones, the convention laser
 * software reads (LightBurn, Glowforge, Epilog and Trotec drivers pick
 * operations by stroke color and treat a 0.001 in stroke as a vector line).
 * Shape outlines are cuts; a stroke (a Centerline trace, a hairline drawn on
 * top of the shapes) is a score line. With a sticker, its edge is the cut and
 * the art's outlines are scored on the piece.
 *
 * With a kerf (the width the beam burns away), the file is cut piece by
 * piece instead: every shape gets its own closed outline, grown by half the
 * kerf (its holes shrunk as much), so a piece comes out its drawn size and
 * pieces cut from different sheets fit snugly into each other, as an inlay
 * needs. A shared edge is then cut once for each piece either side of it.
 * That holds for Tiled shapes, each just what shows of it: Cut out writes a
 * shape whole under those painted on it, so its piece would have no hole for
 * them (the Laser cut card says so, `KERF_NESTED`).
 */
import { parsePath, serializePath, type PathNode, type Pt, type Subpath } from './pathdata'
import { toPt, type ExportSize } from './exportSize'
import { centerline } from './dashes'
import { dxfOf } from './dxf'
import { pageOf, type Drawable } from './vectorExport'
import { growShape } from './offset'

export const CUT_RED = '#ff0000'
export const SCORE_BLUE = '#0000ff'
/** A hairline: 0.001 in, the width laser drivers take as "follow this line". */
export const HAIRLINE_IN = 0.001
/** Two points this close (in drawing px) are one: path data is written to three decimals. */
const SAME = 0.002
/** An edge this close to the page's side lies on it. */
const ON_FRAME = 0.01
/** A score line within this of a cut (drawing px) is the same line; shapes meet under a stroke within about half a pixel. */
const SCORE_NEAR = 0.75
/** A curved score piece goes when the cut covers this share of it. */
const SCORE_COVERED = 0.8
/** A stretch of score line shorter than this, left between cuts, is dropped. */
const SCORE_LEAST = 2

type Edge = { a: Pt; b: Pt; c1: Pt | null; c2: Pt | null }

const keyOf = (p: Pt) => `${Math.round(p.x / SAME)},${Math.round(p.y / SAME)}`

/** The segments of a path's subpaths, a closed one's closing edge included. */
function edgesOf(d: string): Edge[] {
  const out: Edge[] = []
  for (const s of parsePath(d)) {
    const n = s.nodes
    const count = s.closed ? n.length : n.length - 1
    for (let i = 0; i < count; i++) {
      const a = n[i]
      const b = n[(i + 1) % n.length]
      if (a === b) continue
      const curved = !!(a.out || b.in)
      if (!curved && keyOf(a) === keyOf(b)) continue
      out.push({ a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, c1: curved ? (a.out ?? { x: a.x, y: a.y }) : null, c2: curved ? (b.in ?? { x: b.x, y: b.y }) : null })
    }
  }
  return out
}

/** One name for an edge whichever way it runs. */
function nameOf(e: Edge) {
  const a = keyOf(e.a)
  const b = keyOf(e.b)
  const mid = e.c1 && e.c2 ? [keyOf(e.c1), keyOf(e.c2)] : []
  return a < b || (a === b && (mid[0] ?? '') <= (mid[1] ?? '')) ? [a, ...mid, b].join(' ') : [b, ...mid.reverse(), a].join(' ')
}

const flip = (e: Edge): Edge => ({ a: e.b, b: e.a, c1: e.c2, c2: e.c1 })

/** Edges joined end to end into as few paths as they make: a loop where they close, open otherwise. */
function chain(edges: Edge[]): Subpath[] {
  const at = new Map<string, number[]>()
  edges.forEach((e, i) => {
    for (const k of [keyOf(e.a), keyOf(e.b)]) at.set(k, [...(at.get(k) ?? []), i])
  })
  const used = new Uint8Array(edges.length)
  /** An unused edge leaving `p`, turned to start there. */
  const next = (p: Pt): Edge | null => {
    for (const i of at.get(keyOf(p)) ?? []) {
      if (used[i]) continue
      used[i] = 1
      return keyOf(edges[i].a) === keyOf(p) ? edges[i] : flip(edges[i])
    }
    return null
  }
  const out: Subpath[] = []
  // Start where a line ends or lines branch, so a path is not begun in its own middle.
  const order = edges.map((_, i) => i).sort((i, j) => Number(at.get(keyOf(edges[i].a))!.length === 2) - Number(at.get(keyOf(edges[j].a))!.length === 2))
  for (const i of order) {
    if (used[i]) continue
    used[i] = 1
    const run: Edge[] = [edges[i]]
    for (let e = next(run[run.length - 1].b); e; e = next(e.b)) run.push(e)
    for (let e = next(run[0].a); e; e = next(run[0].a)) run.unshift(flip(e))
    const closed = keyOf(run[0].a) === keyOf(run[run.length - 1].b)
    const nodes: PathNode[] = run.map((e, k) => ({ x: e.a.x, y: e.a.y, in: k ? run[k - 1].c2 : null, out: e.c1 }))
    const last = run[run.length - 1]
    if (closed) nodes[0].in = last.c2
    else nodes.push({ x: last.b.x, y: last.b.y, in: last.c2, out: null })
    out.push({ nodes, closed })
  }
  return out
}

const bezier = (a: Pt, c1: Pt, c2: Pt, b: Pt, t: number): Pt => {
  const u = 1 - t
  const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
  return { x: k[0] * a.x + k[1] * c1.x + k[2] * c2.x + k[3] * b.x, y: k[0] * a.y + k[1] * c1.y + k[2] * c2.y + k[3] * b.y }
}
/** Points along an edge about `step` apart, both ends included. */
function along(e: Edge, step: number): Pt[] {
  const c1 = e.c1 ?? e.a
  const c2 = e.c2 ?? e.b
  const len = Math.hypot(c1.x - e.a.x, c1.y - e.a.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(e.b.x - c2.x, e.b.y - c2.y) || Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y)
  const n = Math.max(1, Math.ceil(len / step))
  return Array.from({ length: n + 1 }, (_, i) => (e.c1 ? bezier(e.a, c1, c2, e.b, i / n) : { x: e.a.x + ((e.b.x - e.a.x) * i) / n, y: e.a.y + ((e.b.y - e.a.y) * i) / n }))
}

/**
 * Score lines less the stretches a cut already follows: where shapes meet
 * under a line drawn on top of them, their shared edge and the line are the
 * same move for a laser. A straight piece is trimmed to what the cut leaves;
 * a curved one goes when the cut covers most of it. A line, or a dash, that
 * no cut comes near stays as it is, however short.
 */
function apartFromCuts(strokes: Subpath[], cuts: Edge[]): Subpath[] {
  const cell = (x: number, y: number) => `${Math.floor(x / SCORE_NEAR)},${Math.floor(y / SCORE_NEAR)}`
  const marks: Pt[] = []
  for (const e of cuts) for (const p of along(e, SCORE_NEAR / 2)) marks.push(p)
  const grid = new Map<string, Pt[]>()
  for (const p of marks) {
    const k = cell(p.x, p.y)
    grid.set(k, [...(grid.get(k) ?? []), p])
  }
  const near = (p: Pt) => {
    const cx = Math.floor(p.x / SCORE_NEAR)
    const cy = Math.floor(p.y / SCORE_NEAR)
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const q of grid.get(`${cx + dx},${cy + dy}`) ?? []) if (Math.hypot(q.x - p.x, q.y - p.y) <= SCORE_NEAR) return true
    return false
  }
  const left: Edge[] = []
  for (const s of strokes) {
    const n = s.nodes
    const edges: Edge[] = []
    let clear = true
    const kept: Edge[] = []
    for (let i = 0; i < (s.closed ? n.length : n.length - 1); i++) {
      const a = n[i]
      const b = n[(i + 1) % n.length]
      const curved = !!(a.out || b.in)
      if (!curved && keyOf(a) === keyOf(b)) continue
      const e: Edge = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, c1: curved ? (a.out ?? a) : null, c2: curved ? (b.in ?? b) : null }
      const pts = along(e, SCORE_NEAR / 2)
      const on = pts.map(near)
      edges.push(e)
      if (on.includes(true)) clear = false
      if (curved) {
        if (on.filter(Boolean).length < SCORE_COVERED * on.length) kept.push(e)
        continue
      }
      // Keep each run of the line the cut leaves bare, if long enough to be a line.
      for (let j = 0; j < pts.length; j++) {
        if (on[j]) continue
        let k = j
        while (k + 1 < pts.length && !on[k + 1]) k++
        const from = pts[Math.max(0, j - 1)]
        const to = pts[Math.min(pts.length - 1, k + 1)]
        if (Math.hypot(to.x - from.x, to.y - from.y) >= SCORE_LEAST) kept.push({ a: from, b: to, c1: null, c2: null })
        j = k
      }
    }
    left.push(...(clear ? edges : kept))
  }
  return chain(left)
}

/** The cut file's own options: `kerf` is the beam's cut width in drawing px (0, the default, cuts each shared edge once). */
export type CutOptions = { frame?: boolean; kerf?: number }

/**
 * A drawing's lines for a laser: `cut` (shape outlines, each shared edge
 * once) and `score` (strokes). The page's own frame is left out unless
 * `frame` is set: the picture's rectangle is rarely the piece to cut. With a
 * `kerf`, each shape's whole outline is cut, grown by half of it.
 */
export function cutLines(drawing: Drawable, o: CutOptions = {}): { cut: Subpath[]; score: Subpath[] } {
  const half = Math.max(0, o.kerf ?? 0) / 2
  const { width: w, height: h } = drawing
  const side = (p: Pt) => (Math.abs(p.x) <= ON_FRAME ? 1 : Math.abs(p.x - w) <= ON_FRAME ? 2 : 0) | (Math.abs(p.y) <= ON_FRAME ? 4 : Math.abs(p.y - h) <= ON_FRAME ? 8 : 0)
  const outlines = new Map<string, Edge>()
  const strokes: Subpath[] = []
  for (const p of drawing.paths) {
    if (p.stroke != null) {
      strokes.push(...centerline(parsePath(p.d), p.line, p.stroke).filter((s) => s.nodes.length > 1))
      continue
    }
    for (const e of edgesOf(p.d)) {
      if (!o.frame && !e.c1 && side(e.a) & side(e.b)) continue
      const name = nameOf(e)
      if (!outlines.has(name)) outlines.set(name, e)
    }
  }
  const edges = [...outlines.values()]
  const art = chain(edges)
  const lines = apartFromCuts(strokes, edges)
  const sticker = drawing.sticker
  if (sticker) return { cut: half ? growShape(parsePath(sticker.cut ?? sticker.backing), half) : parsePath(sticker.cut ?? sticker.backing), score: [...art, ...lines] }
  if (!half) return { cut: art, score: lines }
  // The background's own rectangle is the sheet, left out as without a kerf unless the frame is asked for.
  const onFrame = (s: Subpath) =>
    s.nodes.every((n, i) => {
      const m = s.nodes[(i + 1) % s.nodes.length]
      // Every edge straight along one side, as for the edges left out without a kerf.
      return !n.out && !m.in && (side(n) & side(m)) !== 0
    })
  const pieces = drawing.paths.filter((p) => p.stroke == null).flatMap((p) => growShape(parsePath(p.d).filter((s) => o.frame || !onFrame(s)), half))
  return { cut: pieces, score: lines }
}

/** Shown by the Laser cut card's kerf when shapes may lie on one another, so a piece has no hole for those on it. */
export const KERF_NESTED = 'A kerf fits pieces together only when no shape lies on another, as with Shapes set to Tiled and no shapes drawn or moved since: here a piece would have no hole for those on it.'

/** Shown by the Laser cut buttons when the trace is stacked. */
export const CUT_OVERLAPS = 'These shapes are stacked, so the file also holds the outlines hidden under them. For a cut file, set Shapes to Cut out or Tiled.'

const fmt = (n: number) => String(Math.round(n * 1000) / 1000)

/** Cut and score lines as an SVG of `page` (drawing px) at `size`: a red `Cut` group and, with strokes, a blue `Score` group, hairlines with no fill. */
export function cutSvgOf(lines: { cut: Subpath[]; score: Subpath[] }, page: { x: number; y: number; width: number; height: number }, size: ExportSize): string {
  const unit = size.unit === 'px' ? '' : size.unit
  // The hairline in the viewBox's units, so it is 0.001 in at the export size.
  const hair = (HAIRLINE_IN * 72) / (toPt(size.width, size.unit) / page.width)
  const group = (id: string, color: string, subs: Subpath[]) =>
    subs.length ? `<g id="${id}" fill="none" stroke="${color}" stroke-width="${Number(hair.toPrecision(3))}">${subs.map((s) => `<path d="${serializePath([s])}"/>`).join('')}</g>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(size.width)}${unit}" height="${fmt(size.height)}${unit}" viewBox="${fmt(page.x)} ${fmt(page.y)} ${fmt(page.width)} ${fmt(page.height)}">${group('Score', SCORE_BLUE, lines.score)}${group('Cut', CUT_RED, lines.cut)}</svg>\n`
}

/** The cut file as an SVG at the export size. */
export const buildCutSvg = (drawing: Drawable, size: ExportSize, o: CutOptions = {}): string => cutSvgOf(cutLines(drawing, o), pageOf(drawing), size)

/** The cut file as a DXF: a red `CUT` layer and a blue `SCORE` layer, curves as in the DXF export. */
export function buildCutDxf(drawing: Drawable, size: ExportSize, o: CutOptions & { curves?: 'arcs' | 'lines' } = {}): string {
  const lines = cutLines(drawing, o)
  const items = [...lines.score.map((s) => ({ d: serializePath([s]), layer: 'SCORE', aci: 5 })), ...lines.cut.map((s) => ({ d: serializePath([s]), layer: 'CUT', aci: 1 }))]
  return dxfOf(items, pageOf(drawing), size, o)
}
