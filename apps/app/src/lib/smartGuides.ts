/**
 * Smart guides: a dragged shape lines up with the edges and centers of the
 * shapes standing still, of the drawing, and with the ruler guides, each axis on
 * its own; a dragged node with its neighbors on the outline, the drawing and the
 * guides. Edges meet edges and centers meet centers; a ruler guide takes either. The lines that hold are drawn while the drag lasts.
 */
import { ancestry, type GroupInfo } from './doc'
import { boxOfShapes } from './mask'
import type { Pt, Subpath } from './pathdata'
import type { Guide } from './rulers'
import { gap, type Box } from './transform'

/** A detailed trace has an edge every few pixels, and would catch a drag everywhere: only this many shapes, the nearest, count. */
const NEAREST = 12
const SAME = 1e-6

type Kind = 'edge' | 'middle' | 'any'
/** What a drag can line up with at one place along an axis; `from` to `to` is how far it reaches along the other. */
type Target = { at: number; kind: Kind; from: number; to: number }
type Targets = { x: Target[]; y: Target[] }
/** A line to draw: vertical at x for axis `x`, level at y for `y`. */
export type GuideLine = { axis: 'x' | 'y'; at: number; from: number; to: number }
/** The part of a box a drag moves, along one axis: its start, middle and end, or for a handle one edge. */
export type Parts = { x: { at: number; kind: Kind }[]; y: { at: number; kind: Kind }[] }

const ofBox = (b: Box): Targets => ({
  x: [
    { at: b.x, kind: 'edge', from: b.y, to: b.y + b.h },
    { at: b.x + b.w / 2, kind: 'middle', from: b.y, to: b.y + b.h },
    { at: b.x + b.w, kind: 'edge', from: b.y, to: b.y + b.h },
  ],
  y: [
    { at: b.y, kind: 'edge', from: b.x, to: b.x + b.w },
    { at: b.y + b.h / 2, kind: 'middle', from: b.x, to: b.x + b.w },
    { at: b.y + b.h, kind: 'edge', from: b.x, to: b.x + b.w },
  ],
})

/** A whole box's parts: both edges and the middle, each way. */
export function partsOf(b: Box): Parts {
  const t = ofBox(b)
  const only = ({ at, kind }: Target) => ({ at, kind })
  return { x: t.x.map(only), y: t.y.map(only) }
}

/**
 * The boxes a drag can line up with: each shape standing still, or whole group
 * of them, as a click selects it. Beside one picked out of a group stand the
 * shapes, and the groups inside, that it shares the group with.
 */
export function stillBoxes(doc: { paths: { id: string; d: string; group?: string; mask?: true }[]; groups?: Record<string, GroupInfo> }, selected: Set<string>): Box[] {
  const tree = ancestry(doc)
  const open = new Set(doc.paths.filter((p) => selected.has(p.id)).flatMap((p) => tree.chain(p.group)))
  const items = new Map<string, typeof doc.paths>()
  for (const p of doc.paths) {
    if (selected.has(p.id)) continue
    const key = tree.chain(p.group).find((g) => !tree.isLayer(g) && !open.has(g)) ?? p.id
    const item = items.get(key)
    if (item) item.push(p)
    else items.set(key, [p])
  }
  return [...items.values()].map((m) => boxOfShapes(doc, m)).filter((b) => b !== null)
}

/** A node's neighbors along its outline, for coming level with them; not any that move with it. */
export function neighborsOf(s: Subpath | undefined, index: number, moves: (index: number) => boolean): Pt[] {
  const n = s?.nodes.length ?? 0
  if (!s) return []
  return [index - 1, index + 1]
    .filter((i) => s.closed || (i >= 0 && i < n))
    .map((i) => (i + n) % n)
    .filter((i) => i !== index && !moves(i))
    .map((i) => s.nodes[i])
}

/** How far apart two boxes' nearest edges are: a background all around is as far as its edges, not touching. */
function apart(a: Box, b: Box): number {
  const within = (i: Box, o: Box) => Math.min(i.x - o.x, i.y - o.y, o.x + o.w - i.x - i.w, o.y + o.h - i.y - i.h)
  return Math.max(gap(a, b), within(a, b), within(b, a))
}

/** What the drag can line up with from where `moving` is now. `points` are other nodes a dragged node can come level with. */
export function targetsNear(moving: Box, still: Box[], page: { width: number; height: number }, rulers: Guide[] = [], points: Pt[] = []): Targets {
  const near = still.length <= NEAREST ? still : still.map((b) => ({ b, d: apart(moving, b) })).sort((a, b) => a.d - b.d).slice(0, NEAREST).map(({ b }) => b)
  const out: Targets = { x: [], y: [] }
  for (const b of [{ x: 0, y: 0, w: page.width, h: page.height }, ...near]) {
    const t = ofBox(b)
    out.x.push(...t.x)
    out.y.push(...t.y)
  }
  for (const g of rulers) out[g.axis].push({ at: g.at, kind: 'any', from: 0, to: g.axis === 'x' ? page.height : page.width })
  for (const p of points) {
    out.x.push({ at: p.x, kind: 'any', from: p.y, to: p.y })
    out.y.push({ at: p.y, kind: 'any', from: p.x, to: p.x })
  }
  return out
}

const fits = (a: Kind, b: Kind) => a === b || a === 'any' || b === 'any'

/** How much further each axis goes to line up with the nearest target within `tol`; null where nothing is that near, or `ok` (given the distance) allows none. */
export function lineUp(parts: Parts, targets: Targets, tol: number, ok?: (axis: 'x' | 'y', by: number) => boolean): { dx: number | null; dy: number | null } {
  const nearest = (axis: 'x' | 'y') => {
    let best: number | null = null
    for (const p of parts[axis])
      for (const t of targets[axis]) {
        const d = t.at - p.at
        if (fits(p.kind, t.kind) && Math.abs(d) <= (best === null ? tol : Math.abs(best) - SAME) && (!ok || ok(axis, d))) best = d
      }
    return best
  }
  return { dx: nearest('x'), dy: nearest('y') }
}

/** The lines that hold with the box at `box`: each reaches over it and everything it lines up with there. */
export function linesAt(box: Box, parts: Parts, targets: Targets): GuideLine[] {
  const out: GuideLine[] = []
  for (const axis of ['x', 'y'] as const) {
    const [start, size] = axis === 'x' ? [box.y, box.h] : [box.x, box.w]
    for (const p of parts[axis]) {
      const met = targets[axis].filter((t) => fits(p.kind, t.kind) && Math.abs(t.at - p.at) <= SAME)
      if (!met.length || out.some((l) => l.axis === axis && Math.abs(l.at - p.at) <= SAME)) continue
      out.push({ axis, at: p.at, from: Math.min(start, ...met.map((t) => t.from)), to: Math.max(start + size, ...met.map((t) => t.to)) })
    }
  }
  return out
}
