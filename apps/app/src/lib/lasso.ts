/**
 * The Lasso tools: a freehand loop that picks the shapes with at least one node
 * inside it (Lasso), or nodes of one shape without picking the whole of it
 * (Node lasso). The loop closes itself, from its last point back to its first.
 */
import { parsePath, type NodeRef, type Pt, type Subpath } from './pathdata'
import { clipChain, type Clip } from './mask'
import { flatten } from './polyline'
import { inPolygon } from './transform'

/** A lasso point closer than this to the last one kept (in SVG units) adds nothing to the loop. */
export function addLassoPoint(points: Pt[], p: Pt, minStep: number): Pt[] {
  const last = points[points.length - 1]
  if (last && Math.hypot(p.x - last.x, p.y - last.y) < minStep) return points
  return [...points, p]
}

/** A loop of fewer than three points holds nothing: it was a click. */
export const isLoop = (points: Pt[]) => points.length >= 3

/** Whether a point is inside the loop, its box tried first: most nodes of a drawing are nowhere near a small loop. */
function within(loop: Pt[]): (p: Pt) => boolean {
  if (!isLoop(loop)) return () => false
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of loop) {
    x0 = Math.min(x0, p.x)
    y0 = Math.min(y0, p.y)
    x1 = Math.max(x1, p.x)
    y1 = Math.max(y1, p.y)
  }
  return (p) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1 && inPolygon(p, loop)
}

function nodesWithin(subs: Subpath[], inside: (p: Pt) => boolean): NodeRef[] {
  const out: NodeRef[] = []
  subs.forEach((s, sub) => s.nodes.forEach((n, index) => inside(n) && out.push({ sub, index })))
  return out
}

/** Every shape with at least one node inside the loop, each on its own (not widened to its group), in paint order. A node a clip mask crops away doesn't count; the mask's own nodes do, for what it crops. */
export function pathsInLasso(paths: readonly { id: string; d: string; clip?: Clip }[], loop: Pt[]): string[] {
  const inside = within(loop)
  const holds = (d: string) => parsePath(d).some((s) => s.nodes.some(inside))
  const shows = new Map<Clip, { edge: boolean; at: (p: Pt) => boolean }>()
  const showsIn = (clip: Clip) => {
    let v = shows.get(clip)
    if (!v) {
      const areas = clipChain(clip).map((c) => c.masks.map((m) => parsePath(m.d).map((s) => {
        const pts = flatten({ ...s, closed: true })
        return { pts, way: Math.sign(pts.reduce((n, a, i) => n + a.x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * a.y, 0)) }
      })))
      // By the nonzero rule, as clips are drawn: a hole in a mask runs the other way.
      const at = (p: Pt) => areas.every((masks) => masks.some((rings) => rings.reduce((n, r) => n + (inPolygon(p, r.pts) ? r.way : 0), 0) !== 0))
      shows.set(clip, (v = { edge: clipChain(clip).some((c) => c.masks.some((m) => holds(m.d))), at }))
    }
    return v
  }
  return paths
    .filter((p) => {
      if (!p.clip) return holds(p.d)
      const { edge, at } = showsIn(p.clip)
      return edge || parsePath(p.d).some((s) => s.nodes.some((n) => inside(n) && at(n)))
    })
    .map((p) => p.id)
}

/**
 * Node lasso: the shape whose nodes it picks, and those nodes. Direct select edits
 * one shape at a time, so the loop works on the shape being edited when it holds
 * any of that shape's nodes, and otherwise on the shape it holds the most nodes
 * of (the one painted on top, where two tie). Null: it holds no node of any shape.
 */
export function lassoNodes(paths: readonly { id: string; d: string }[], loop: Pt[], editing: string | null): { id: string; refs: NodeRef[] } | null {
  const inside = within(loop)
  let best: { id: string; refs: NodeRef[] } | null = null
  for (const p of paths) {
    const refs = nodesWithin(parsePath(p.d), inside)
    if (!refs.length) continue
    if (p.id === editing) return { id: p.id, refs }
    if (!best || refs.length >= best.refs.length) best = { id: p.id, refs }
  }
  return best
}
