/**
 * Simplify: shapes re-fitted with the tracer's own fitter. With shared edges on
 * (#212), edge by edge, so a neighbour's side of a re-fitted edge changes with
 * it and no gap opens; off, each shape on its own. The panel's Simplify, its
 * count and its preview all come here, so what's shown is what's done.
 *
 * Loaded when first used: the fitter would be a good part of the app's first load.
 */
import { fitChain } from 'inlaytrace/experimental'
import type { Doc } from './doc'
import { fromCubics, nearestOnPath, sample } from './nodeops'
import { nodeCount, parsePath, serializePath, type PathNode, type Pt, type Subpath } from './pathdata'
import { boxOf, edgeIndex, ends, key, parse, segCount } from './shared'

/**
 * Re-fit a shape with the tracer's own fitter at `tolerance` px: the outline
 * is sampled about a pixel apart and fitted again, keeping corners sharper
 * than 45°. Smoothing is light (the input is already smooth, not a pixel
 * staircase). A subpath that would come out with fewer nodes than before is
 * replaced; one that wouldn't is kept as it was.
 */
export function simplifySubpaths(subs: Subpath[], tolerance: number): Subpath[] {
  return subs.map((s) => {
    if (s.nodes.length < 3) return s
    const pts = sample(s)
    if (pts.length < 4) return s
    const cubics = fitChain(pts, s.closed, { tolerance, cornerAngle: 45, smoothing: 2, snap: false })
    if (!cubics.length) return s
    const next = fromCubics(cubics, s.closed)
    if (next.nodes.length < (s.closed ? 3 : 2) || next.nodes.length >= s.nodes.length) return s
    // The fitter smooths before it fits, which can fold a thin shape's two long
    // sides into one line (a 4 px bar became a two-node sliver with no area).
    // Keep the result only if every point of the old outline is still near it.
    const worst = Math.max(...pts.filter((_, k) => k % 2 === 0).map((p) => nearestOnPath([next], p)?.dist ?? Infinity))
    return worst <= 2 * tolerance + 0.25 ? next : s
  })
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

/** Simplify the shapes `ids` at `tolerance` px. */
export function simplifyDoc(doc: Doc, ids: string[], tolerance: number, shareEdges: boolean, frozen: ReadonlySet<string> = new Set()): Doc {
  if (shareEdges) return simplifyShared(doc, ids, tolerance, frozen)
  const chosen = new Set(ids)
  return { ...doc, paths: doc.paths.map((p) => (chosen.has(p.id) ? { ...p, d: serializePath(simplifySubpaths(parsePath(p.d), tolerance)) } : p)) }
}

/** How many nodes the shapes `ids` would have after simplifying, for the panel's button. */
export function simplifiedCount(doc: Doc, ids: string[], tolerance: number, shareEdges: boolean, frozen?: ReadonlySet<string>): number {
  const chosen = new Set(ids)
  const only = shareEdges ? doc : { ...doc, paths: doc.paths.filter((p) => chosen.has(p.id)) }
  return simplifyDoc(only, ids, tolerance, shareEdges, frozen).paths.reduce((n, p) => n + (chosen.has(p.id) ? nodeCount(parsePath(p.d)) : 0), 0)
}
