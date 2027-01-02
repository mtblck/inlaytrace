/**
 * Smooth: the stretch of an outline the hand went along, evened out and fitted
 * again with fewer nodes, as Illustrator's Smooth tool. Its two ends stay put
 * and keep their direction, so it runs on into the rest without a kink; going
 * over it again evens it out some more. Distances are in screen pixels (`unit`
 * SVG units each), so zoomed in it works on finer detail.
 */
import { replacePath, type Doc } from './doc'
import { addNode, cubicLength, cubicOf, ends, nearestOnPath, pointAt, segmentCount } from './nodeops'
import { addNodeShared } from './pathNodes'
import { runOf, swapRun, type Sharing } from './pathRuns'
import { parsePath, serializePath, type PathNode, type Pt, type Subpath } from './pathdata'
import { evenly, fitTrack } from './pencil'
import { boxOf, edgeIndex } from './shared'
import { signatures } from './simplify'

/** How much one pass evens out, 1 to 5: how far to each side a point is averaged with its neighbors, in screen pixels. */
const WINDOWS = [9, 17, 28, 42, 64]
/** How near the new curves keep to the evened-out line, in screen pixels: what ripple is left isn't worth nodes of its own. */
const TOLERANCES = [0.5, 0.8, 1.1, 1.3, 1.5]

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

/** A point on an outline: on segment `seg` at `t` of it, as addNode takes it; 0 is that segment's first node. */
type Spot = Pt & { seg: number; t: number }

/** Points about a screen pixel apart along `s`, however far in the view is zoomed or near each other its nodes are. */
function along(s: Subpath, unit: number): Spot[] {
  const out: Spot[] = []
  let since = Infinity
  for (let seg = 0; seg < segmentCount(s); seg++) {
    const [a, b] = ends(s, seg)
    const c = cubicOf(a, b)
    const length = cubicLength(c)
    const k = Math.min(2000, Math.max(1, Math.ceil(length / unit)))
    for (let j = 0; j < k; j++, since += length / k) {
      if (since < 0.5 * unit) continue
      const u = j / k
      // A straight segment's t is how far along it is, not its curve's own.
      out.push({ ...pointAt(c, u), seg, t: a.out || b.in ? u : u * u * (3 - 2 * u) })
      since = 0
    }
  }
  const last = s.nodes.length - 1
  return s.closed ? out : [...out, { x: s.nodes[last].x, y: s.nodes[last].y, seg: last, t: 0 }]
}

/** The part of the outline `pts` the track goes along: the first and last point's index, the last past the end where it goes round a closed one's start. */
function followed(pts: Pt[], closed: boolean, track: Pt[], unit: number, reach: number): [number, number] | null {
  const n = pts.length
  const wrap = (i: number) => ((i % n) + n) % n
  let at = 0
  for (let i = 1; i < n; i++) if (dist(pts[i], track[0]) < dist(pts[at], track[0])) at = i
  let [lo, hi] = [at, at]
  // The next place is looked for near the last, so a thin shape's other side isn't taken along;
  // further off the further the hand has gone since, so it's found again past a notch or a slip.
  const step = 4
  let away = 0
  for (const q of evenly(track, step * unit)) {
    const window = Math.min(32 + 3 * step * away++, closed ? Math.floor((n - 1) / 2) : n)
    let [best, by] = [at, reach]
    for (let i = at - window; i <= at + window; i++) {
      if (!closed && (i < 0 || i >= n)) continue
      const d = dist(pts[wrap(i)], q)
      if (d < by) [best, by] = [i, d]
    }
    if (by < reach) away = 0
    at = best
    ;[lo, hi] = [Math.min(lo, at), Math.max(hi, at)]
  }
  if (hi - lo < 6) return null
  // All the way round, or all but.
  return closed && hi - lo >= n - 4 ? [lo, lo + n] : [lo, hi]
}

/** Each point averaged with those within `w` of it; on a line fewer toward the ends, which stay, and round a `loop` past its start. */
function averaged(pts: Pt[], w: number, loop: boolean): Pt[] {
  const all = loop ? [...pts.slice(-w), ...pts, ...pts.slice(0, w)] : pts
  const sum = [{ x: 0, y: 0 }]
  for (const p of all) sum.push({ x: sum[sum.length - 1].x + p.x, y: sum[sum.length - 1].y + p.y })
  return pts.map((_, k) => {
    const i = loop ? k + w : k
    const r = Math.min(w, i, all.length - 1 - i)
    const [a, b] = [sum[i - r], sum[i + r + 1]]
    return { x: (b.x - a.x) / (2 * r + 1), y: (b.y - a.y) / (2 * r + 1) }
  })
}
/** Evened out without pulling a curve in toward its middle, as averaging alone does: what that took off a broad curve is put back, twice over. */
function evened(pts: Pt[], w: number, loop: boolean): Pt[] {
  // Each time averaged three times, so no ripple comes through.
  const even = (q: Pt[]) => averaged(averaged(averaged(q, w, loop), w, loop), w, loop)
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

/**
 * A run of nodes evened out, or null where that changes nothing to speak of.
 * Its ends keep their direction; a `loop` has none, its last node is its first.
 * `round` is how far round the closed outline it's on is, in screen pixels.
 */
function evenRun(run: PathNode[], unit: number, strength: number, round: number, loop: boolean): PathNode[] | null {
  const even = evenly(along({ closed: false, nodes: run }, unit).map(({ x, y }) => ({ x, y })), unit)
  if (loop) even.pop()
  if (even.length < 6) return null
  // No more than a sixteenth of the way round, or a small shape would shrink to a blob.
  const next = evened(even, Math.max(1, Math.round(Math.min(WINDOWS[strength - 1], round / 16))), loop)
  const before = loop ? run.length - 1 : run.length
  // A little looser each time it would come out with more nodes than were there, but for the two a rounded corner takes.
  let nodes: PathNode[] = []
  for (let k = 0, tolerance = TOLERANCES[strength - 1]; k < 4 && (!k || nodes.length > before + 2); k++, tolerance *= 1.5)
    nodes = fitTrack(next, unit, 1, loop, { tolerance, smoothing: 2, cornerAngle: 60 })
  if (nodes.length < 2) return null
  if (nodes.length >= before && next.every((p, i) => dist(p, even[i]) < 0.3 * unit)) return null
  if (loop) return [...nodes, nodes[0]]
  const last = nodes.length - 1
  nodes[0] = { ...nodes[0], out: turned(nodes[0], nodes[0].out, ways(run[0], run[1]).out) }
  nodes[last] = { ...nodes[last], in: turned(nodes[last], nodes[last].in, ways(run[run.length - 2], run[run.length - 1]).back) }
  return nodes
}

/**
 * Shape `id` with the stretch of its outline along `track` evened out, and its
 * neighbors with it where they share that edge; null if the track went along
 * none of it, or there was nothing to even out. A node where three shapes meet
 * stays, and so does an edge shared with a locked (`frozen`) one: 'held' where
 * that's all there was.
 */
export function smoothed(doc: Doc, id: string, track: Pt[], unit: number, strength: number, reach: number, sharing: Sharing = {}): Doc | 'held' | null {
  const me = doc.paths.find((p) => p.id === id)
  const subs = me && parsePath(me.d)
  const sub = subs && nearestOnPath(subs, track[0])?.sub
  if (sub === undefined) return null
  const s = subs![sub]
  const pts = along(s, unit)
  const part = followed(pts, s.closed, track, unit, reach)
  if (!part) return null
  const all = s.closed && part[1] - part[0] >= pts.length

  const shares = sharing.share && !me!.stroke
  const frozen = sharing.frozen ?? new Set<string>()
  const subOf = (d: Doc) => parsePath(d.paths.find((p) => p.id === id)!.d)[sub]
  const sigsOf = (d: Doc) => {
    const o = subOf(d)
    return shares ? signatures(o, id, edgeIndex(d.paths, [boxOf([o])], id), frozen) : Array.from({ length: segmentCount(o) }, () => '')
  }
  // A node put on an edge shared with a locked shape isn't in that one, so its segments go by what they were `of`.
  const was = sigsOf(doc)
  const of = was.map((_, k) => k)

  // A node at each end of the stretch, the one further on first, so the other's place stays as it was.
  let now = doc
  const at = part.map((i) => pts[((i % pts.length) + pts.length) % pts.length])
  const index = at.map((p) => p.seg)
  if (!all)
    for (const k of at[0].seg > at[1].seg || (at[0].seg === at[1].seg && at[0].t > at[1].t) ? [0, 1] : [1, 0]) {
      const { seg, t } = at[k]
      if (!t) continue
      const other = at[1 - k]
      const on = { sub, seg, t: other.seg === seg && other.t > t ? t / other.t : t }
      now = shares ? addNodeShared(now, id, on, frozen) : replacePath(now, id, serializePath(addNode(parsePath(now.paths.find((p) => p.id === id)!.d), sub, seg, on.t).subs))
      of.splice(seg, 0, of[seg])
      index[k] = seg + 1
      if (other.seg > seg || (other.seg === seg && other.t > t)) index[1 - k]++
    }
  const cut = subOf(now)
  const sigs = sigsOf(now).map((sig, k) => (was[of[k]] === '#frozen' ? '#frozen' : sig))
  // All the way round begins where the neighbor changes, so no run is cut in two; with the one neighbor or none, it's a loop.
  const starts = all ? sigs.findIndex((sig, k) => sig !== sigs[(k || sigs.length) - 1]) : index[0]
  const i = Math.max(0, starts)
  const run = runOf(cut, i, all ? i : index[1])

  // The run, cut where the neighbor changes.
  const runs: { nodes: PathNode[]; sig: string }[] = []
  for (let k = 0; k + 1 < run.length; k++) {
    const sig = sigs[(i + k) % sigs.length]
    const last = runs[runs.length - 1]
    if (last?.sig === sig) last.nodes.push(run[k + 1])
    else runs.push({ nodes: [run[k], run[k + 1]], sig })
  }
  const round = s.closed ? pts.length : Infinity
  let changed = false
  let first = i
  for (const { nodes, sig } of runs) {
    const n = subOf(now).nodes.length
    const last = first + nodes.length - 1
    const next = sig === '#frozen' ? null : evenRun(nodes, unit, strength, round, starts < 0)
    if (next) now = swapRun(now, id, sub, first, s.closed ? last % n : last, next, sharing)
    changed ||= !!next
    // Where the next run starts: a closed outline is written from the start of what was swapped.
    first = next ? (s.closed ? 0 : first) + next.length - 1 : s.closed ? last % n : last
  }
  return changed ? now : runs.every(({ sig }) => sig === '#frozen') ? 'held' : null
}
