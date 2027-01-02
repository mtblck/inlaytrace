/**
 * Smooth: the stretch of an outline the hand went along, evened out and fitted
 * again with fewer nodes, as Illustrator's Smooth tool. Its two ends stay put
 * and keep their direction, so it runs on into the rest without a kink; going
 * over it again evens it out some more. Distances are in screen pixels (`unit`
 * SVG units each), so zoomed in it works on finer detail.
 */
import type { Doc } from './doc'
import { cubicLength, cubicOf, ends, nearestOnPath, pointAt, segmentCount } from './nodeops'
import { nodeNear, runOf, swapRun, type Sharing } from './pathRuns'
import { parsePath, type PathNode, type Pt, type Subpath } from './pathdata'
import { evenly, fitTrack } from './pencil'
import { boxOf, edgeIndex, key } from './shared'
import { signatures } from './simplify'

/** How much one pass evens out, 1 to 5: how far to each side a point is averaged with its neighbors, in screen pixels. */
const WINDOWS = [9, 17, 28, 42, 64]
/** How near the new curves keep to the evened-out line, in screen pixels: what ripple is left isn't worth nodes of its own. */
const TOLERANCES = [0.5, 0.8, 1.1, 1.3, 1.5]

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

/** Points about a screen pixel apart along `s`, however far in the view is zoomed. */
function along(s: Subpath, unit: number): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i < segmentCount(s); i++) {
    const c = cubicOf(...ends(s, i))
    const k = Math.min(2000, Math.max(1, Math.ceil(cubicLength(c) / unit)))
    for (let j = 0; j < k; j++) out.push(pointAt(c, j / k))
  }
  const last = s.nodes[s.nodes.length - 1]
  return s.closed ? out : [...out, { x: last.x, y: last.y }]
}

/** The part of the outline `pts` the track goes along: the first and last point's index, the last past the end where it goes round a closed one's start. */
function followed(pts: Pt[], closed: boolean, track: Pt[], unit: number, reach: number): [number, number] | null {
  const n = pts.length
  let at = 0
  for (let i = 1; i < n; i++) if (dist(pts[i], track[0]) < dist(pts[at], track[0])) at = i
  let [lo, hi] = [at, at]
  // The next place is looked for near the last, so a thin shape's other side isn't taken along.
  for (const q of evenly(track, 4 * unit)) {
    let [best, by] = [at, reach]
    for (let i = at - 24; i <= at + 24; i++) {
      if (!closed && (i < 0 || i >= n)) continue
      const d = dist(pts[((i % n) + n) % n], q)
      if (d < by) [best, by] = [i, d]
    }
    at = best
    ;[lo, hi] = [Math.min(lo, at), Math.max(hi, at)]
  }
  if (closed && hi - lo >= n) hi = lo + n
  if (hi - lo < 6) return null
  return [lo, hi]
}

/** Each point averaged with those within `w` of it, fewer toward the ends, which stay. */
function averaged(pts: Pt[], w: number): Pt[] {
  const sum = [{ x: 0, y: 0 }]
  for (const p of pts) sum.push({ x: sum[sum.length - 1].x + p.x, y: sum[sum.length - 1].y + p.y })
  return pts.map((_, i) => {
    const r = Math.min(w, i, pts.length - 1 - i)
    const [a, b] = [sum[i - r], sum[i + r + 1]]
    return { x: (b.x - a.x) / (2 * r + 1), y: (b.y - a.y) / (2 * r + 1) }
  })
}
/** Evened out without pulling a curve in toward its middle, as averaging alone does: what that took off a broad curve is put back, twice over. */
function evened(pts: Pt[], w: number): Pt[] {
  // Each time averaged three times, so no ripple comes through.
  const even = (q: Pt[]) => averaged(averaged(averaged(q, w), w), w)
  let out = even(pts)
  for (let k = 0; k < 2; k++) {
    const lost = even(pts.map((p, i) => ({ x: p.x - out[i].x, y: p.y - out[i].y })))
    out = out.map((p, i) => ({ x: p.x + lost[i].x, y: p.y + lost[i].y }))
  }
  return out
}

type Way = { from: Pt; to: Pt }
const ways = (a: PathNode, b: PathNode): { out: Way; back: Way } => {
  const some = (p: Pt, ...qs: (Pt | null)[]): Way => ({ from: p, to: qs.find((q) => q && dist(p, q) > 1e-6) ?? p })
  return { out: some(a, a.out, b.in, b), back: some(b, b.in, a.out, a) }
}
/** Handle `h` of the node at `p`, turned to lie along `way`. */
const turned = (p: Pt, h: Pt | null, { from, to }: Way): Pt | null => {
  const l = dist(from, to)
  return h && l ? { x: p.x + ((to.x - from.x) / l) * dist(p, h), y: p.y + ((to.y - from.y) / l) * dist(p, h) } : h
}

/** A run of nodes evened out, or null where that changes nothing to speak of. Its ends keep their direction. */
function evenRun(run: PathNode[], unit: number, strength: number): PathNode[] | null {
  const pts = along({ closed: false, nodes: run }, unit)
  const even = evenly(pts, unit)
  if (even.length < 6) return null
  const next = evened(even, WINDOWS[strength - 1])
  // A little looser each time it would come out with more nodes than were there, but for the two a rounded corner takes.
  let nodes: PathNode[] = []
  for (let k = 0, tolerance = TOLERANCES[strength - 1]; k < 4 && (!k || nodes.length > run.length + 2); k++, tolerance *= 1.5)
    nodes = fitTrack(next, unit, 1, false, { tolerance, smoothing: 2, cornerAngle: 60 })
  if (nodes.length < 2) return null
  if (nodes.length >= run.length && next.every((p, i) => dist(p, even[i]) < 0.3 * unit)) return null
  const last = nodes.length - 1
  nodes[0] = { ...nodes[0], out: turned(nodes[0], nodes[0].out, ways(run[0], run[1]).out) }
  nodes[last] = { ...nodes[last], in: turned(nodes[last], nodes[last].in, ways(run[run.length - 2], run[run.length - 1]).back) }
  return nodes
}

/**
 * Shape `id` with the stretch of its outline along `track` evened out, and its
 * neighbors with it where they share that edge; null if the track went along
 * none of it, or there was nothing to even out. A node where three shapes meet
 * stays, and so does an edge shared with a locked (`frozen`) one.
 */
export function smoothed(doc: Doc, id: string, track: Pt[], unit: number, strength: number, reach: number, sharing: Sharing = {}): Doc | null {
  const subsOf = (d: Doc) => parsePath(d.paths.find((p) => p.id === id)!.d)
  const from = nodeNear(doc, id, track[0], Infinity, sharing)
  if (!from) return null
  const { sub } = from.ref
  const s = subsOf(doc)[sub]
  const pts = along(s, unit)
  const part = followed(pts, s.closed, track, unit, reach)
  if (!part) return null
  const [a, b] = part.map((i) => pts[i < 0 ? i + pts.length : i % pts.length])
  const all = part[1] - part[0] >= pts.length

  // A node at each end, then the run between cut where the neighbor changes.
  const near = 0.02 * unit
  let now = nodeNear(doc, id, a, near, sharing)?.doc ?? doc
  now = nodeNear(now, id, b, near, sharing)?.doc ?? now
  const [i, j] = [a, all ? a : b].map((p) => nodeNear(now, id, p, near)?.ref.index ?? -1)
  if (i < 0 || j < 0 || (!all && i === j)) return null
  const cut = subsOf(now)[sub]
  const run = runOf(cut, i, j)
  const me = now.paths.find((p) => p.id === id)!
  const shares = sharing.share && !me.stroke
  const sigsOf = (d: Doc, o: Subpath) => (shares ? signatures(o, id, edgeIndex(d.paths, [boxOf([o])], id), sharing.frozen ?? new Set()) : [])
  const sigs = sigsOf(now, cut)
  // A node put on an edge shared with a locked shape isn't in that one, so go by the outline as it was there.
  const before = sigsOf(doc, s)
  const held = (k: number) => before.includes('#frozen') && before[nearestOnPath([s], pointAt(cubicOf(run[k], run[k + 1]), 0.5))!.seg] === '#frozen'
  const runs: { nodes: PathNode[]; sig: string }[] = []
  for (let k = 0; k + 1 < run.length; k++) {
    const sig = held(k) ? '#frozen' : (sigs[(i + k) % cut.nodes.length] ?? '')
    const last = runs[runs.length - 1]
    if (last?.sig === sig) last.nodes.push(run[k + 1])
    else runs.push({ nodes: [run[k], run[k + 1]], sig })
  }
  let changed = false
  for (const { nodes, sig } of runs) {
    const next = sig === '#frozen' ? null : evenRun(nodes, unit, strength)
    if (!next) continue
    const at = subsOf(now)[sub].nodes
    const index = (n: Pt) => at.findIndex((m) => key(m) === key(n))
    now = swapRun(now, id, sub, index(nodes[0]), index(nodes[nodes.length - 1]), next, sharing)
    changed = true
  }
  return changed ? now : null
}
