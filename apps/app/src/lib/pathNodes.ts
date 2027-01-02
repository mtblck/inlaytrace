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
import { clipChain, type Clip } from './mask'
import { inPolygon } from './transform'

/** What a click may do: only add, only remove, or whichever fits where it lands (the Pen, and the Scissors, which cut at the node). */
export type NodeEdit = 'add' | 'remove' | 'either' | 'cut'
/** What a click does there: a node taken out, or one put in segment `seg` of subpath `sub` at `t`. */
export type NodeHit = { id: string; at: Pt } & ({ kind: 'remove'; ref: NodeRef } | { kind: 'add'; sub: number; seg: number; t: number })

/** Is `p` within `r` of the box round a segment's ends and handles? The curve never leaves that box. */
export function nearSegment(a: PathNode, b: PathNode, p: Pt, r: number): boolean {
  const [q0, q1, q2, q3] = cubicOf(a, b)
  const reaches = (v: number, k: 'x' | 'y') => v >= Math.min(q0[k], q1[k], q2[k], q3[k]) - r && v <= Math.max(q0[k], q1[k], q2[k], q3[k]) + r
  return reaches(p.x, 'x') && reaches(p.y, 'y')
}

/** A whole outline's box, handles included, kept with its parse: a hover looks at every selected shape. */
const extents = new WeakMap<Subpath[], Subpath>()
export function extentOf(subs: Subpath[]): Subpath {
  let e = extents.get(subs)
  if (!e) {
    const lo = { x: Infinity, y: Infinity, in: null, out: null }
    const hi = { x: -Infinity, y: -Infinity, in: null, out: null }
    for (const s of subs)
      for (const n of s.nodes)
        for (const q of [n, n.in, n.out]) if (q) (lo.x = Math.min(lo.x, q.x)), (lo.y = Math.min(lo.y, q.y)), (hi.x = Math.max(hi.x, q.x)), (hi.y = Math.max(hi.y, q.y))
    extents.set(subs, (e = { closed: false, nodes: [lo, hi] }))
  }
  return e
}

/**
 * What a click at `p` does to `shapes` (in paint order), nodes and outlines answering within `reach` SVG units.
 * A node wins over the outline beside it, the nearest wins among several, and the topmost of equals. The open
 * ends of a line aren't the Pen's to remove (a click there starts a new line from that end), nor the Scissors' to cut. `seen` leaves out
 * places that don't show.
 */
export function nodeHit<T extends { id: string; d: string }>(shapes: readonly T[], p: Pt, reach: number, edit: NodeEdit, seen?: (shape: T, at: Pt) => boolean): NodeHit | null {
  let node: { hit: NodeHit; end: boolean } | null = null
  let edge: NodeHit | null = null
  let nodeBy = reach
  let edgeBy = reach
  for (const shape of shapes) {
    const { id } = shape
    const subs = parse(shape.d)
    const [lo, hi] = extentOf(subs).nodes
    if (!nearSegment(lo, hi, p, reach)) continue
    for (const [sub, s] of subs.entries()) {
      if (edit !== 'add')
        for (const [index, n] of s.nodes.entries()) {
          const dist = Math.hypot(n.x - p.x, n.y - p.y)
          if (dist > nodeBy || (seen && !seen(shape, n))) continue
          nodeBy = dist
          node = { hit: { id, kind: 'remove', ref: { sub, index }, at: { x: n.x, y: n.y } }, end: !s.closed && (index === 0 || index === s.nodes.length - 1) }
        }
      if (edit === 'remove') continue
      for (let seg = 0; seg < segmentCount(s); seg++) {
        const [a, b] = ends(s, seg)
        if (!nearSegment(a, b, p, edgeBy)) continue
        const on = nearestOnPath([{ closed: false, nodes: [a, b] }], p)
        // The ends of a segment are nodes already, and so is what's next to them (a hundredth of a long edge can be far off).
        const end = on && (on.t < 0.01 ? a : on.t > 0.99 ? b : null)
        if (!on || on.dist > edgeBy || (end && Math.hypot(end.x - on.at.x, end.y - on.at.y) <= reach) || (seen && !seen(shape, on.at))) continue
        edgeBy = on.dist
        edge = { id, kind: 'add', sub, seg, t: on.t, at: on.at }
      }
    }
  }
  if (node) return node.end && (edit === 'either' || edit === 'cut') ? null : node.hit
  return edge
}

/** An outline as a polygon, kept with its parse: a hover asks about every shape over the pointer. */
const polygons = new WeakMap<Subpath, Pt[]>()
function polygon(s: Subpath): Pt[] {
  let p = polygons.get(s)
  if (!p) polygons.set(s, (p = sample(s)))
  return p
}

type Filled = { d: string; stroke?: number | null }
/** Whether `p` is in a shape's fill, its holes left out. A line has none. */
export function fillHas(s: Filled, p: Pt): boolean {
  if (s.stroke) return false
  const subs = parse(s.d)
  const [lo, hi] = extentOf(subs).nodes
  return nearSegment(lo, hi, p, 0) && subs.reduce((inside, sub) => inside !== inPolygon(p, polygon(sub)), false)
}

/**
 * What shows at a place on `shapes` (in paint order), for a tool that works on any of them: the topmost shape
 * there, and whether a spot on a shape's outline can be seen, not under another shape or cropped by a clip
 * mask. `r` is how far beside the outline to look (SVG units): on one side of it or the other, the shape is on top.
 */
export function showing<T extends Filled & { id: string; clip?: Clip }>(shapes: readonly T[], r: number) {
  const order = new Map(shapes.map((s, i) => [s.id, i]))
  const uncropped = (s: T, p: Pt) => clipChain(s.clip).every((c) => c.masks.some((m) => fillHas(m, p)))
  const has = (s: T, p: Pt) => fillHas(s, p) && uncropped(s, p)
  const around = Array.from({ length: 8 }, (_, k) => ({ x: r * Math.cos((k * Math.PI) / 4 + 0.2), y: r * Math.sin((k * Math.PI) / 4 + 0.2) }))
  return {
    top: (p: Pt): T | undefined => shapes.findLast((s) => has(s, p)),
    seen: (s: T, at: Pt): boolean => {
      const above = shapes.slice(order.get(s.id)! + 1)
      return around.some((o) => {
        const q = { x: at.x + o.x, y: at.y + o.y }
        // A filled shape shows where its own side of the outline does, a line on either.
        return (s.stroke || fillHas(s, q)) && uncropped(s, q) && !above.some((t) => has(t, q))
      })
    },
  }
}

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
