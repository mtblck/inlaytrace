/**
 * Shared edges (#212). Inlay traces each boundary once, so two neighbouring
 * shapes hold the very same nodes and handles along the edge they share (one
 * running each way). Editing one shape's copy would open a gap; this moves the
 * neighbours' copies with it.
 *
 * It needs nothing from the tracer: a point of another shape that sits exactly
 * where a point of the edited shape was (to the thousandth of a pixel the path
 * data is written to) is the same point, so it moves to where that point went.
 * A node where three shapes meet moves in all three.
 */
import { fitChain } from 'inlaytrace/experimental'
import type { Doc } from './doc'
import { dissolveNodes, fitJoin, fromCubics, nearestOnPath, sample, simplifySubpaths, type Joined } from './nodeops'
import { parsePath, serializePath, type NodeRef, type PathNode, type Pt, type Subpath } from './pathdata'

const key = (p: Pt) => `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`
const same = (a: Pt | null, b: Pt | null) => (!a || !b ? a === b : a.x === b.x && a.y === b.y)
const segCount = (s: Subpath) => (s.closed ? s.nodes.length : s.nodes.length - 1)
const ends = (s: Subpath, i: number): [PathNode, PathNode] => [s.nodes[i], s.nodes[(i + 1) % s.nodes.length]]
/** A segment as it's written: its two ends and two handles (a missing handle is its node). */
export const segKey = (a: PathNode, b: PathNode) => `${key(a)}|${key(a.out ?? a)}|${key(b.in ?? b)}|${key(b)}`

/** Every point of `before` that moved in `after`, old place → new; null when the outline changed shape (nodes added or taken away). */
export function movedPoints(before: Subpath[], after: Subpath[]): Map<string, Pt> | null {
  if (before.length !== after.length) return null
  const moved = new Map<string, Pt>()
  for (let s = 0; s < before.length; s++) {
    const b = before[s].nodes
    const a = after[s].nodes
    if (b.length !== a.length) return null
    for (let i = 0; i < b.length; i++)
      for (const part of ['anchor', 'in', 'out'] as const) {
        const p = part === 'anchor' ? b[i] : b[i][part]
        const q = part === 'anchor' ? a[i] : a[i][part]
        if (p && q && !same(p, q)) moved.set(key(p), { x: q.x, y: q.y })
      }
  }
  return moved
}

// Parsing every shape on every pointer move would be slow on a big trace; most don't change during a drag.
const parsed = new Map<string, Subpath[]>()
export const parse = (d: string) => {
  let subs = parsed.get(d)
  if (!subs) {
    if (parsed.size > 20_000) parsed.clear()
    subs = parsePath(d)
    parsed.set(d, subs)
  }
  return subs
}

/** An outline's nodes' box (a shared edge's ends are nodes of both shapes), kept with the parse. */
type Box = { x0: number; y0: number; x1: number; y1: number }
const boxes = new WeakMap<Subpath[], Box>()
export const boxOf = (subs: Subpath[]): Box => {
  let b = boxes.get(subs)
  if (!b) {
    b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
    for (const s of subs) for (const n of s.nodes) (b.x0 = Math.min(b.x0, n.x)), (b.y0 = Math.min(b.y0, n.y)), (b.x1 = Math.max(b.x1, n.x)), (b.y1 = Math.max(b.y1, n.y))
    boxes.set(subs, b)
  }
  return b
}
/** Can two shapes share an edge? Only if their boxes touch (to the thousandth `key` rounds to). */
export const touch = (a: Box, b: Box) => a.x0 <= b.x1 + 0.001 && b.x0 <= a.x1 + 0.001 && a.y0 <= b.y1 + 0.001 && b.y0 <= a.y1 + 0.001
/**
 * Who runs each segment, over the shapes that can touch `near`: on a big trace
 * a selection's neighbors are a few of thousands, and indexing them all on every
 * edit (and every Simplify preview) took tens of ms.
 */
function edgeIndex(paths: Doc['paths'], near: Box[], skip?: string): Map<string, string[]> {
  const index = new Map<string, string[]>()
  for (const p of paths) {
    if (p.stroke || p.id === skip) continue
    const subs = parse(p.d)
    const b = boxOf(subs)
    if (!near.some((n) => touch(n, b))) continue
    for (const s of subs)
      for (let i = 0; i < segCount(s); i++) {
        const k = segKey(...ends(s, i))
        const list = index.get(k)
        if (list) list.push(p.id)
        else index.set(k, [p.id])
      }
  }
  return index
}

/** A segment as it now runs: its ends and the handles between them (null where there's none). */
type Seg = { a: Pt; ao: Pt | null; bi: Pt | null; b: Pt }

/**
 * Every segment of `before` whose handles changed in `after`, under the key a
 * neighbour's copy (running back the other way) has. This catches a handle
 * added or taken away (Smooth, Sharpen), which `movedPoints` can't: a missing
 * handle has no point to move.
 */
export function changedSegments(before: Subpath[], after: Subpath[]): Map<string, Seg> {
  const out = new Map<string, Seg>()
  for (let s = 0; s < before.length; s++) {
    const b = before[s]
    const a = after[s]
    for (let i = 0; i < segCount(b); i++) {
      const [p, q] = ends(b, i)
      const [p2, q2] = ends(a, i)
      if (same(p.out, p2.out) && same(q.in, q2.in)) continue
      out.set(`${key(q)}|${key(q.in ?? q)}|${key(p.out ?? p)}|${key(p)}`, { a: p2, ao: p2.out, bi: q2.in, b: q2 })
    }
  }
  return out
}

/**
 * `doc` with every other shape's copy of a point that moved in shape `id`
 * (from `before` to `after`) moved with it, and its copy of a segment whose
 * handles changed given the same handles, running the other way. Lines
 * (strokes) and `frozen` shapes (locked ones) stay as they are.
 */
export function followShared(doc: Doc, id: string, before: Subpath[], after: Subpath[], frozen: ReadonlySet<string> = new Set()): Doc {
  const moved = movedPoints(before, after)
  if (!moved) return doc
  const segs = changedSegments(before, after)
  if (!moved.size && !segs.size) return doc
  const to = (p: Pt | null): Pt | null => (p ? (moved.get(key(p)) ?? p) : null)
  const copy = (p: Pt | null): Pt | null => (p ? { x: p.x, y: p.y } : null)
  let changed = false
  const paths = doc.paths.map((p) => {
    if (p.id === id || p.stroke || frozen.has(p.id)) return p
    const subs = parse(p.d)
    let hit = false
    const next = subs.map((s) => {
      const nodes = s.nodes.map((n): PathNode => {
        const m = { at: to(n)!, in: to(n.in), out: to(n.out) }
        if (m.at === n && m.in === n.in && m.out === n.out) return n
        hit = true
        return { x: m.at.x, y: m.at.y, in: m.in, out: m.out }
      })
      // This copy of a changed segment runs from its `b` back to its `a`.
      if (segs.size)
        for (let i = 0; i < segCount(s); i++) {
          const g = segs.get(segKey(...ends(s, i)))
          if (!g) continue
          const j = (i + 1) % nodes.length
          nodes[i] = { ...nodes[i], out: copy(g.bi) }
          nodes[j] = { ...nodes[j], in: copy(g.ao) }
          hit = true
        }
      return { closed: s.closed, nodes }
    })
    if (!hit) return p
    changed = true
    return { ...p, d: serializePath(next) }
  })
  return changed ? { ...doc, paths } : doc
}

// ---- Simplify, one edge at a time ----------------------------------------------------
//
// Simplify re-fits each selected shape's outline in runs: stretches of edge
// shared with the same neighbour (or with none), broken at the nodes where the
// neighbour changes. A shared run is fitted once and written into both shapes,
// one running each way, so neighbours still meet exactly. The run's end nodes
// stay put, since that's where three shapes meet.

const reverseNodes = (nodes: PathNode[]): PathNode[] => [...nodes].reverse().map((n) => ({ x: n.x, y: n.y, in: n.out, out: n.in }))
const loopArea = (nodes: Pt[]) => nodes.reduce((a, p, i) => a + p.x * nodes[(i + 1) % nodes.length].y - nodes[(i + 1) % nodes.length].x * p.y, 0)

type Run = { nodes: PathNode[]; sig: string; loop: boolean }

/** Which other shapes run each segment of `s` back the other way: the segment's neighbours, '' for none. */
function signatures(s: Subpath, id: string, index: Map<string, string[]>, frozen: ReadonlySet<string>): string[] {
  const out: string[] = []
  for (let i = 0; i < segCount(s); i++) {
    const [a, b] = ends(s, i)
    // The neighbour's copy runs b → a, its handles the other way round.
    const back = `${key(b)}|${key(b.in ?? b)}|${key(a.out ?? a)}|${key(a)}`
    const others = [...new Set(index.get(back) ?? [])].filter((o) => o !== id).sort()
    out.push(others.some((o) => frozen.has(o)) ? '#frozen' : others.join(' '))
  }
  return out
}

/** `s` cut into runs at the nodes where the neighbour changes. */
function runsOf(s: Subpath, sigs: string[]): Run[] {
  const segs = segCount(s)
  if (!segs) return [{ nodes: s.nodes, sig: '#fixed', loop: false }]
  if (s.closed && sigs.every((g) => g === sigs[0])) return [{ nodes: s.nodes, sig: sigs[0], loop: true }]
  // Start a closed outline at a node where its neighbour changes, so no run wraps round.
  let start = 0
  if (s.closed) while (sigs[(start - 1 + segs) % segs] === sigs[start]) start++
  const runs: Run[] = []
  for (let k = 0; k < segs; k++) {
    const i = (start + k) % segs
    const [a, b] = ends(s, i)
    const last = runs[runs.length - 1]
    if (last && last.sig === sigs[i]) last.nodes.push(b)
    else runs.push({ nodes: [a, b], sig: sigs[i], loop: false })
  }
  return runs
}

/** An open run re-fitted at `tolerance`, its ends where they were; null if that saves nothing or strays. */
function fitRun(nodes: PathNode[], tolerance: number): PathNode[] | null {
  if (nodes.length < 3) return null
  const open: Subpath = { closed: false, nodes: nodes.map((p, i) => ({ ...p, in: i ? p.in : null, out: i < nodes.length - 1 ? p.out : null })) }
  const pts = sample(open)
  if (pts.length < 4) return null
  const cubics = fitChain(pts, false, { tolerance, cornerAngle: 45, smoothing: 2, snap: false })
  if (!cubics.length) return null
  const next = fromCubics(cubics, false).nodes
  if (next.length >= nodes.length) return null
  // Pin the ends: three shapes meet there.
  const pin = (n: PathNode, to: Pt): PathNode => {
    const dx = to.x - n.x
    const dy = to.y - n.y
    return { x: to.x, y: to.y, in: n.in && { x: n.in.x + dx, y: n.in.y + dy }, out: n.out && { x: n.out.x + dx, y: n.out.y + dy } }
  }
  next[0] = pin(next[0], nodes[0])
  next[next.length - 1] = pin(next[next.length - 1], nodes[nodes.length - 1])
  const worst = Math.max(...pts.filter((_, k) => k % 2 === 0).map((p) => nearestOnPath([{ closed: false, nodes: next }], p)?.dist ?? Infinity))
  return worst <= 2 * tolerance + 0.25 ? next : null
}

/** Runs joined back into one outline: each joint takes its incoming handle from one run and its outgoing from the next. */
function join(runs: PathNode[][], closed: boolean): Subpath {
  const nodes: PathNode[] = []
  for (const r of runs) {
    if (!nodes.length) nodes.push(...r.map((n) => ({ ...n })))
    else {
      nodes[nodes.length - 1] = { ...nodes[nodes.length - 1], out: r[0].out }
      nodes.push(...r.slice(1).map((n) => ({ ...n })))
    }
  }
  if (closed && nodes.length > 1) {
    const last = nodes.pop()!
    nodes[0] = { ...nodes[0], in: last.in }
  }
  return { closed, nodes }
}

/**
 * Simplify the shapes `ids` at `tolerance` px, edge by edge: an edge they share
 * with a neighbour is re-fitted once and changes in the neighbour too, so the
 * shapes still tile exactly. `frozen` (locked) neighbours keep their edge, and
 * so does the selected shape along it.
 */
export function simplifyShared(doc: Doc, ids: string[], tolerance: number, frozen: ReadonlySet<string> = new Set()): Doc {
  const want = new Set(ids)
  const shapes = doc.paths.filter((p) => !p.stroke)
  const index = edgeIndex(shapes, shapes.filter((p) => want.has(p.id)).map((p) => boxOf(parse(p.d))))
  // Each run fitted once, under its nodes in order; looked up either way round.
  const fitted = new Map<string, PathNode[] | null>()
  const loops = new Map<string, Subpath | null>()
  const chainKey = (nodes: Pt[]) => nodes.map(key).join(';')
  const loopKey = (nodes: Pt[]) => nodes.map(key).sort().join(';')
  const partners = new Set<string>()
  const runsFor = (id: string, d: string) => parse(d).map((s) => ({ s, runs: runsOf(s, signatures(s, id, index, frozen)) }))

  for (const p of shapes) {
    if (!want.has(p.id)) continue
    for (const { runs } of runsFor(p.id, p.d))
      for (const r of runs) {
        if (r.sig === '#frozen' || r.sig === '#fixed') continue
        for (const o of r.sig.split(' ').filter(Boolean)) partners.add(o)
        if (r.loop) {
          const k = loopKey(r.nodes)
          if (!loops.has(k)) {
            const next = simplifySubpaths([{ closed: true, nodes: r.nodes }], tolerance)[0]
            loops.set(k, next.nodes === r.nodes ? null : next)
          }
        } else {
          const k = chainKey(r.nodes)
          if (!fitted.has(k) && !fitted.has(chainKey([...r.nodes].reverse()))) fitted.set(k, fitRun(r.nodes, tolerance))
        }
      }
  }

  const rewrite = (id: string, d: string) => {
    let hit = false
    const subs = runsFor(id, d).map(({ s, runs }) => {
      if (runs.length === 1 && runs[0].loop) {
        const f = loops.get(loopKey(runs[0].nodes))
        if (!f) return s
        hit = true
        // A neighbour's copy of the loop runs the other way.
        return Math.sign(loopArea(f.nodes)) === Math.sign(loopArea(s.nodes)) ? f : { closed: true, nodes: reverseNodes(f.nodes) }
      }
      let here = false
      const parts = runs.map((r) => {
        const fwd = fitted.get(chainKey(r.nodes))
        if (fwd) return (here = true), fwd
        const back = fitted.get(chainKey([...r.nodes].reverse()))
        if (back) return (here = true), reverseNodes(back)
        return r.nodes
      })
      if (!here) return s
      hit = true
      return join(parts, s.closed)
    })
    return hit ? serializePath(subs) : d
  }
  let changed = false
  const paths = doc.paths.map((p) => {
    if (p.stroke || (!want.has(p.id) && !partners.has(p.id))) return p
    const d = rewrite(p.id, p.d)
    if (d === p.d) return p
    changed = true
    return { ...p, d }
  })
  return changed ? { ...doc, paths } : doc
}

// ---- Delete nodes on a shared edge ---------------------------------------------------
//
// A node in the middle of an edge two shapes share is in both of them. Deleting
// it re-fits the curve between its neighbors (nodeops' dissolveNodes); the
// neighbor gets the same curve, running the other way, so they still meet.
// A node where the neighbor changes (three shapes meet, or the edge stops
// being shared) can't go without opening a gap, so it stays.

/** What deleting nodes did: the new document, and the selected nodes kept because shapes meet there. */
export type Dissolved = { doc: Doc; kept: NodeRef[] }

const chainKey = (chain: Pt[]) => chain.map(key).join(';')

/**
 * Delete nodes `refs` of shape `id`, keeping its outline continuous, and the
 * same nodes in the shapes that share those edges. Lines (strokes) don't share
 * edges; `frozen` (locked) neighbors keep theirs, so a node on an edge shared
 * with one stays.
 */
export function dissolveShared(doc: Doc, id: string, refs: NodeRef[], frozen: ReadonlySet<string> = new Set()): Dissolved {
  const me = doc.paths.find((p) => p.id === id)
  if (!me) return { doc, kept: [] }
  const subs = parse(me.d)
  // Who else runs each segment back the other way.
  const index = me.stroke ? new Map<string, string[]>() : edgeIndex(doc.paths, [boxOf(subs)], id)
  const back = (a: PathNode, b: PathNode) => `${key(b)}|${key(b.in ?? b)}|${key(a.out ?? a)}|${key(a)}`
  const owners = (a: PathNode, b: PathNode) => [...new Set(index.get(back(a, b)) ?? [])].sort().join(' ')
  const go: NodeRef[] = []
  const kept: NodeRef[] = []
  const partners = new Set<string>()
  for (const r of refs) {
    const s = subs[r.sub]
    if (!s?.nodes[r.index]) continue
    const n = s.nodes.length
    const prev = r.index > 0 || s.closed ? s.nodes[(r.index - 1 + n) % n] : null
    const next = r.index < n - 1 || s.closed ? s.nodes[(r.index + 1) % n] : null
    const node = s.nodes[r.index]
    const before = prev ? owners(prev, node) : null
    const after = next ? owners(node, next) : null
    // An open path's end: fine if nothing shares its one segment.
    const sides = [before, after].filter((x): x is string => x !== null)
    const same = sides.every((x) => x === sides[0])
    const shared = sides[0] ? sides[0].split(' ') : []
    if (!same || (sides.length === 1 && shared.length) || shared.some((o) => frozen.has(o))) {
      kept.push(r)
      continue
    }
    go.push(r)
    for (const o of shared) partners.add(o)
  }
  if (!go.length) return { doc, kept }

  // Fit each stretch once, and hand the neighbors the same curve the other way round.
  const fits = new Map<string, Joined>()
  const join = (chain: PathNode[]): Joined => {
    const f = fitJoin(chain)
    fits.set(chainKey(chain), f)
    return f
  }
  const mine = dissolveNodes(subs, go, join, !!me.stroke)
  const goneKeys = new Set(go.map((r) => key(subs[r.sub].nodes[r.index])))
  const goneSegs = new Set<string>()
  for (const r of go) {
    const s = subs[r.sub]
    const n = s.nodes.length
    const node = s.nodes[r.index]
    if (r.index > 0 || s.closed) goneSegs.add(back(s.nodes[(r.index - 1 + n) % n], node))
    if (r.index < n - 1 || s.closed) goneSegs.add(back(node, s.nodes[(r.index + 1) % n]))
  }
  const theirs = (chain: PathNode[]): Joined => {
    const f = fits.get(chainKey([...chain].reverse()))
    return f ? { out: f.in, in: f.out } : fitJoin(chain)
  }

  const paths = doc.paths.map((p) => {
    if (p.id === id) return { ...p, d: serializePath(mine) }
    if (!partners.has(p.id)) return p
    const theirSubs = parse(p.d)
    const drop: NodeRef[] = []
    theirSubs.forEach((s, si) => {
      const n = s.nodes.length
      s.nodes.forEach((node, i) => {
        if (!goneKeys.has(key(node))) return
        const prev = i > 0 || s.closed ? s.nodes[(i - 1 + n) % n] : null
        const next = i < n - 1 || s.closed ? s.nodes[(i + 1) % n] : null
        // Their copy runs the other way, so their segments are ours written back to front.
        if (prev && next && goneSegs.has(segKey(prev, node)) && goneSegs.has(segKey(node, next))) drop.push({ sub: si, index: i })
      })
    })
    if (!drop.length) return p
    return { ...p, d: serializePath(dissolveNodes(theirSubs, drop, theirs)) }
  })
  // A shape with nothing left goes, a neighbor's too.
  return { doc: { ...doc, paths: paths.filter((p) => p.d) }, kept }
}
