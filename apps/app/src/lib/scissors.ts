/**
 * The Scissors: cut an outline where you click, at a node or between two. A
 * line comes apart there (a closed one opens). A filled shape has no loose
 * ends to show, so its first cut is only a mark; the second, on the same
 * outline, parts it straight across between the two.
 */
import { newId, replacePath, type Doc, type DocPath } from './doc'
import { addNode, sample } from './nodeops'
import { cutAtNodes } from './pathEnds'
import { addNodeShared, fillHas, nodeHit, type NodeHit } from './pathNodes'
import { parsePath, serializePath, type NodeRef, type PathNode, type Pt, type Subpath } from './pathdata'
import { inPolygon } from './transform'

/** Where the first cut of a filled shape is. */
export type CutMark = { id: string; at: Pt }
export type CutDone = { doc: Doc; note: string } | { mark: CutMark; note: string } | { error: string }

export type CutOptions = { /** Shared edges: a node a cut adds goes into the neighbor too. */ share?: boolean; frozen?: ReadonlySet<string> }

/** How far (SVG units) a cut's place may be from the outline it was taken from: path data is rounded to thousandths. */
const ON = 0.05

/** The node at `at` on shape `id`'s outline, put there if there's none. */
function nodeAt(doc: Doc, id: string, at: Pt, { share, frozen }: CutOptions): { doc: Doc; ref: NodeRef } | null {
  const path = doc.paths.find((p) => p.id === id)
  const hit = path && nodeHit([path], at, ON, 'cut')
  if (!hit) return null
  if (hit.kind === 'remove') return { doc, ref: hit.ref }
  const next = share ? addNodeShared(doc, id, hit, frozen) : replacePath(doc, id, serializePath(addNode(parsePath(path.d), hit.sub, hit.seg, hit.t).subs))
  return { doc: next, ref: { sub: hit.sub, index: hit.seg + 1 } }
}

const side = (a: Pt, b: Pt, p: Pt) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
const near = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < ON

/** Whether the straight line from `a` to `b`, both on the outline, stays inside the shape all the way. */
function staysInside(d: string, a: Pt, b: Pt): boolean {
  const len = Math.hypot(b.x - a.x, b.y - a.y)
  /** How far along the cut a place is, from 0 to 1, and how far off its line. */
  const on = (p: Pt) => ({ t: ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len ** 2, off: Math.abs(side(a, b, p)) / len })
  if (near(a, b) || !fillHas({ d }, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })) return false
  return parsePath(d).every((s) => {
    const ring = sample(s)
    return ring.every((p, i) => {
      const q = ring[(i + 1) % ring.length]
      // The outline meets the line at its two ends; anywhere else it's in the way.
      if ([p, q].some((v) => near(v, a) || near(v, b))) return true
      // An edge on the cut's own line (an L's, cut off at its inner corner) is in the way only between the two.
      const [u, v] = [on(p), on(q)]
      if (u.off < ON && v.off < ON) return Math.max(u.t, v.t) * len < ON || Math.min(u.t, v.t) * len > len - ON
      return side(a, b, p) * side(a, b, q) > 0 || side(p, q, a) * side(p, q, b) > 0
    })
  })
}

/** The area a ring goes round, whichever way. */
const areaOf = (ring: Pt[]) => Math.abs(ring.reduce((n, p, i) => n + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0))

/**
 * Part the outline `sub` of a filled shape between its nodes `i` and `j`; each hole goes with the piece round it.
 * Cut on a hole's outline, the part between its two arms comes away and the hole grows into its place.
 */
function part(path: DocPath, sub: number, i: number, j: number): [DocPath, DocPath] {
  const subs = parsePath(path.d)
  const { nodes } = subs[sub]
  const piece = (run: PathNode[]): Subpath => ({ closed: true, nodes: run.map((n, k) => ({ ...n, in: k ? n.in : null, out: k < run.length - 1 ? n.out : null })) })
  let one = piece(nodes.slice(i, j + 1))
  let two = piece([...nodes.slice(j), ...nodes.slice(0, i + 1)])
  // Inside an odd number of the shape's other outlines, it's a hole: the smaller ring is what comes away.
  const hole = subs.filter((s, k) => k !== sub && inPolygon(nodes[0], sample(s))).length % 2 === 1
  if (hole && areaOf(sample(two)) > areaOf(sample(one))) [one, two] = [two, one]
  const ring = sample(two)
  const rest = subs.filter((_, k) => k !== sub)
  const inTwo = (s: Subpath) => inPolygon(s.nodes[0], ring)
  const { name: _, ...style } = path
  return [
    { ...path, d: serializePath([one, ...rest.filter((s) => !inTwo(s))]) },
    { ...style, id: newId(), d: serializePath([two, ...rest.filter(inTwo)]) },
  ]
}

/** Cut at `hit`; `mark` is the first cut already made, if any. */
export function scissorCut(doc: Doc, hit: NodeHit, mark: CutMark | null, options: CutOptions = {}): CutDone {
  const { id, at } = hit
  const path = doc.paths.find((p) => p.id === id)
  const here = nodeAt(doc, id, at, options)
  if (!path || !here) return { error: 'That’s too close to a node. Click the node itself, or further along.' }
  if (path.stroke) {
    const r = cutAtNodes(here.doc, id, [here.ref])
    if ('error' in r) return r
    return { doc: r.doc, note: r.doc.paths.length > doc.paths.length ? 'Cut in two.' : 'Cut: the line is open there.' }
  }
  const first: CutDone = { mark: { id, at }, note: 'Now pick where the cut ends.' }
  if (mark?.id !== id) return first
  const there = nodeAt(here.doc, id, mark.at, options)
  const again = there && nodeAt(there.doc, id, at, options)
  // On another outline of the shape (a hole's): a fresh start there.
  if (!there || !again || again.ref.sub !== there.ref.sub) return first
  const cut = there.doc.paths.find((p) => p.id === id)!
  if (!staysInside(cut.d, mark.at, at)) return { error: 'A straight cut between those two would leave the shape. Click somewhere else on the outline, or use the Knife.' }
  const [i, j] = [there.ref.index, again.ref.index].sort((a, b) => a - b)
  const pieces = part(cut, there.ref.sub, i, j)
  return { doc: { ...there.doc, paths: there.doc.paths.flatMap((p) => (p.id === id ? pieces : [p])) }, note: 'Cut in two.' }
}
