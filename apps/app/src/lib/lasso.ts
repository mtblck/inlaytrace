/**
 * The Lasso tools: a freehand loop that picks the shapes with at least one node
 * inside it (Lasso), or nodes of one shape without picking the whole of it
 * (Node lasso). The loop closes itself, from its last point back to its first.
 */
import { parsePath, type NodeRef, type Pt, type Subpath } from './pathdata'
import { inPolygon } from './transform'

/** A lasso point closer than this to the last one kept (in SVG units) adds nothing to the loop. */
export function addLassoPoint(points: Pt[], p: Pt, minStep: number): Pt[] {
  const last = points[points.length - 1]
  if (last && Math.hypot(p.x - last.x, p.y - last.y) < minStep) return points
  return [...points, p]
}

/** A loop of fewer than three points holds nothing: it was a click. */
export const isLoop = (points: Pt[]) => points.length >= 3

/** The nodes of `subs` inside the loop. */
export function nodesInLasso(subs: Subpath[], loop: Pt[]): NodeRef[] {
  if (!isLoop(loop)) return []
  const out: NodeRef[] = []
  subs.forEach((s, sub) => s.nodes.forEach((n, index) => inPolygon(n, loop) && out.push({ sub, index })))
  return out
}

/** The loop's bounds, to skip shapes nowhere near it without testing their nodes. */
function bounds(loop: Pt[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of loop) {
    x0 = Math.min(x0, p.x)
    y0 = Math.min(y0, p.y)
    x1 = Math.max(x1, p.x)
    y1 = Math.max(y1, p.y)
  }
  return { x0, y0, x1, y1 }
}

/** Every shape with at least one node inside the loop, each on its own (not widened to its group), in paint order. */
export function pathsInLasso(paths: readonly { id: string; d: string }[], loop: Pt[]): string[] {
  if (!isLoop(loop)) return []
  const b = bounds(loop)
  const near = (n: Pt) => n.x >= b.x0 && n.x <= b.x1 && n.y >= b.y0 && n.y <= b.y1
  return paths.filter((p) => parsePath(p.d).some((s) => s.nodes.some((n) => near(n) && inPolygon(n, loop)))).map((p) => p.id)
}

/**
 * Node lasso: the shape whose nodes it picks, and those nodes. Direct select edits
 * one shape at a time, so the loop works on the shape being edited when it holds
 * any of that shape's nodes, and otherwise on the shape it holds the most nodes
 * of (the one painted on top, where two tie). Null: it holds no node of any shape.
 */
export function lassoNodes(paths: readonly { id: string; d: string }[], loop: Pt[], editing: string | null): { id: string; refs: NodeRef[] } | null {
  if (!isLoop(loop)) return null
  let best: { id: string; refs: NodeRef[] } | null = null
  for (const p of paths) {
    const refs = nodesInLasso(parsePath(p.d), loop)
    if (!refs.length) continue
    if (p.id === editing) return { id: p.id, refs }
    if (!best || refs.length >= best.refs.length) best = { id: p.id, refs }
  }
  return best
}
