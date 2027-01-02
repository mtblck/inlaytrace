/**
 * Adding and removing nodes straight on a path, as Illustrator's Pen and its
 * Add and Delete Anchor Point tools do: what a click there would do, and the
 * edit that adds a node to both shapes along an edge they share. Removing is
 * shared.ts's dissolveShared.
 */
import { replacePath, type Doc } from './doc'
import { addNode, cubicOf, ends, nearestOnPath, sample, segmentCount } from './nodeops'
import { serializePath, type NodeRef, type PathNode, type Pt, type Subpath } from './pathdata'
import { boxOf, parse, segKey, touch } from './shared'
import { inPolygon, pathBounds } from './transform'

/** What a click may do: only add, only remove, or (the Pen) whichever fits where it lands. */
export type NodeEdit = 'add' | 'remove' | 'either'
/** What a click does there: a node taken out, or one put in segment `seg` of subpath `sub` at `t`. */
export type NodeHit = { id: string; at: Pt } & ({ kind: 'remove'; ref: NodeRef } | { kind: 'add'; sub: number; seg: number; t: number })

/** Is `p` within `r` of the box round a segment's ends and handles? The curve never leaves that box. */
function nearSegment(a: PathNode, b: PathNode, p: Pt, r: number): boolean {
  const pts = cubicOf(a, b)
  const xs = pts.map((q) => q.x)
  const ys = pts.map((q) => q.y)
  return p.x >= Math.min(...xs) - r && p.x <= Math.max(...xs) + r && p.y >= Math.min(...ys) - r && p.y <= Math.max(...ys) + r
}

/**
 * What a click at `p` does to `shapes` (in paint order), nodes and outlines answering within `reach` SVG units.
 * A node wins over the outline beside it, the nearest wins among several, and the topmost of equals. The open
 * ends of a line aren't the Pen's to remove: a click there starts a new line from that end.
 */
export function nodeHit(shapes: readonly { id: string; d: string }[], p: Pt, reach: number, edit: NodeEdit): NodeHit | null {
  let node: { hit: NodeHit; end: boolean; dist: number } | null = null
  let edge: { hit: NodeHit; dist: number } | null = null
  for (const { id, d } of shapes)
    parse(d).forEach((s, sub) => {
      if (edit !== 'add')
        s.nodes.forEach((n, index) => {
          const dist = Math.hypot(n.x - p.x, n.y - p.y)
          if (dist > (node?.dist ?? reach)) return
          node = { hit: { id, kind: 'remove', ref: { sub, index }, at: { x: n.x, y: n.y } }, end: !s.closed && (index === 0 || index === s.nodes.length - 1), dist }
        })
      if (edit === 'remove') return
      for (let seg = 0; seg < segmentCount(s); seg++) {
        const [a, b] = ends(s, seg)
        if (!nearSegment(a, b, p, edge?.dist ?? reach)) continue
        const on = nearestOnPath([{ closed: false, nodes: [a, b] }], p)
        // The ends of a segment are nodes already.
        if (!on || on.dist > (edge?.dist ?? reach) || on.t < 0.01 || on.t > 0.99) continue
        edge = { hit: { id, kind: 'add', sub, seg, t: on.t, at: on.at }, dist: on.dist }
      }
    })
  // Assigned in callbacks, which TypeScript doesn't follow.
  const n = node as { hit: NodeHit; end: boolean } | null
  if (n) return n.end && edit === 'either' ? null : n.hit
  return (edge as { hit: NodeHit } | null)?.hit ?? null
}

/** The topmost of `shapes` (in paint order) whose fill is under `p`, its holes left out. Lines have none. */
export const shapeAt = <T extends { d: string; stroke?: number | null }>(shapes: readonly T[], p: Pt): T | undefined =>
  shapes.findLast((s) => {
    const b = s.stroke ? null : pathBounds(s.d)
    if (!b || p.x < b.x || p.y < b.y || p.x > b.x + b.w || p.y > b.y + b.h) return false
    return parse(s.d).reduce((inside, sub) => inside !== inPolygon(p, sample(sub)), false)
  })

/** `n` as a shape running the other way has it. */
const turned = (n: PathNode): PathNode => ({ x: n.x, y: n.y, in: n.out, out: n.in })

/**
 * Add a node to shape `id`, at `t` of a segment, and the same node to every shape that runs that segment
 * back the other way: without it there, moving the new node would open a gap. Lines and `frozen` (locked)
 * shapes stay as they are.
 */
export function addNodeShared(doc: Doc, id: string, at: { sub: number; seg: number; t: number }, frozen: ReadonlySet<string> = new Set()): Doc {
  const me = doc.paths.find((p) => p.id === id)
  const subs = me && parse(me.d)
  if (!me || !subs?.[at.sub]?.nodes[at.seg]) return doc
  const mine = addNode(subs, at.sub, at.seg, at.t).subs
  const next = replacePath(doc, id, serializePath(mine))
  if (me.stroke) return next
  const [a, b] = ends(subs[at.sub], at.seg)
  const back = segKey(turned(b), turned(a))
  const [a2, mid] = ends(mine[at.sub], at.seg)
  const b2 = ends(mine[at.sub], at.seg + 1)[1]
  const near = boxOf(subs)
  const paths = next.paths.map((p) => {
    if (p.id === id || p.stroke || frozen.has(p.id)) return p
    const theirs = parse(p.d)
    if (!touch(near, boxOf(theirs))) return p
    let hit = false
    const out = theirs.map((s): Subpath => {
      const i = Array.from({ length: segmentCount(s) }, (_, k) => k).find((k) => segKey(...ends(s, k)) === back)
      if (i === undefined) return s
      hit = true
      // Written from our own halves, back to front, so both copies round to the same numbers.
      const nodes = s.nodes.map((n) => ({ ...n }))
      const j = (i + 1) % nodes.length
      nodes[i].out = b2.in
      nodes[j].in = a2.out
      nodes.splice(i + 1, 0, turned(mid))
      return { closed: s.closed, nodes }
    })
    return hit ? { ...p, d: serializePath(out) } : p
  })
  return { ...next, paths }
}
