/**
 * The Pencil: a path drawn freehand, as few smooth curves as keep to it. Drawn
 * along a selected path it redraws that stretch, or carries a line on from its
 * end, as in Illustrator. Distances are judged in screen pixels (`unit` SVG
 * units each), so a stroke comes out as smooth as it looked when drawn.
 */
import { fitChain } from 'inlaytrace/experimental'
import type { Doc, ShownPath } from './doc'
import { fromCubics, nearestOnPath, sample } from './nodeops'
import { nodeNear, reverseNodes, runOf, swapRun, type Sharing } from './pathRuns'
import { parsePath, serializePath, type PathNode, type Pt, type Subpath } from './pathdata'

/** How much the Pencil smooths, as Illustrator's Fidelity slider: 1 keeps to the hand, 5 is smoothest. */
export const SMOOTHNESS = { min: 1, max: 5, start: 3 }
const LEVELS = [
  { tolerance: 0.6, smoothing: 2, cornerAngle: 35 },
  { tolerance: 1, smoothing: 4, cornerAngle: 45 },
  { tolerance: 1.8, smoothing: 7, cornerAngle: 55 },
  { tolerance: 3, smoothing: 12, cornerAngle: 70 },
  { tolerance: 5, smoothing: 20, cornerAngle: 100 },
]
/** Ends this near on screen (pixels) close the path, as Illustrator's do. */
export const CLOSE_PX = 15

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
const length = (pts: Pt[]) => pts.reduce((n, p, i) => n + (i ? dist(pts[i - 1], p) : 0), 0)

/** The track with a point every `step`, its two ends kept: a quick hand's are far apart. */
export function evenly(track: Pt[], step: number): Pt[] {
  const out: Pt[] = track.length ? [track[0]] : []
  let left = step
  for (let i = 1; i < track.length; i++) {
    let a = track[i - 1]
    const b = track[i]
    for (let d = dist(a, b); d >= left; d = dist(a, b)) {
      a = { x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d }
      out.push(a)
      left = step
    }
    left -= dist(a, b)
  }
  const last = track[track.length - 1]
  if (last && dist(out[out.length - 1], last) > step / 4) out.push(last)
  else if (out.length > 1) out[out.length - 1] = last
  return out
}

/** The track fitted with curves at smoothness `level`, its ends where they were. */
export function fitTrack(track: Pt[], unit: number, level: number, closed = false): PathNode[] {
  // Worked out in screen pixels, which the fitter's distances are meant for.
  const pts = evenly(track, unit).map((p) => ({ x: p.x / unit, y: p.y / unit }))
  if (closed && pts.length > 2 && dist(pts[0], pts[pts.length - 1]) < 1) pts.pop()
  const cubics = fitChain(pts, closed, { ...LEVELS[Math.round(level) - 1], snap: false })
  const back = (p: Pt) => ({ x: p.x * unit, y: p.y * unit })
  return fromCubics(cubics.map((c) => c.map(back) as typeof c), closed).nodes
}

/** Is the track long enough to be a line, and not a slip of a click? */
const tooShort = (track: Pt[], unit: number) => length(track) < 4 * unit

/** A new path from the track: closed if its ends meet, or null if there's nothing to draw. */
export function drawn(track: Pt[], unit: number, level: number): { d: string; open: boolean } | null {
  if (tooShort(track, unit)) return null
  const closed = length(track) > 4 * CLOSE_PX * unit && dist(track[0], track[track.length - 1]) <= CLOSE_PX * unit
  const nodes = fitTrack(track, unit, level, closed)
  return nodes.length < 2 ? null : { d: serializePath([{ closed, nodes }]), open: !closed }
}

/** How far the run is from the track, on average. */
const gap = (run: PathNode[], track: Subpath) => {
  const pts = sample({ closed: false, nodes: run })
  const some = pts.filter((_, i) => i % Math.ceil(pts.length / 24) === 0)
  return some.reduce((n, p) => n + (nearestOnPath([track], p)?.dist ?? 0), 0) / some.length
}

const isEnd = (s: Subpath, i: number) => !s.closed && (i === 0 || i === s.nodes.length - 1)

/**
 * The track as a change to one of `paths` (the selected ones), or null if it
 * starts away from them all: begun and ended on an outline, it takes the place
 * of the stretch between; from a line's loose end, it carries the line on, and
 * to its other end, closes it.
 */
export function redrawn(doc: Doc, paths: readonly Pick<ShownPath, 'id' | 'd' | 'stroke'>[], track: Pt[], unit: number, level: number, reach: number, sharing: Sharing = {}): { doc: Doc; id: string } | null {
  if (tooShort(track, unit)) return null
  const [from, to] = [track[0], track[track.length - 1]]
  const near = paths.map((p) => ({ p, on: nearestOnPath(parsePath(p.d), from) })).filter((x) => x.on && x.on.dist <= reach)
  const best = near.sort((a, b) => a.on!.dist - b.on!.dist)[0]
  if (!best) return null
  const { id, stroke } = best.p
  const start = nodeNear(doc, id, from, reach, sharing)
  if (!start) return null
  const subsOf = (d: Doc) => parsePath(d.paths.find((p) => p.id === id)!.d)
  const at = subsOf(start.doc)[start.ref.sub].nodes[start.ref.index]
  const end = nodeNear(start.doc, id, to, reach, sharing)
  const write = (d: Doc, sub: number, next: Subpath) => ({ id, doc: { ...d, paths: d.paths.map((p) => (p.id === id ? { ...p, d: serializePath(subsOf(d).map((s, k) => (k === sub ? next : s))) } : p)) } })

  if (!end || end.ref.sub !== start.ref.sub) {
    const s = subsOf(doc)[start.ref.sub]
    if (!stroke || start.doc !== doc || !isEnd(s, start.ref.index)) return null
    const more = fitTrack([at, ...track.slice(1)], unit, level)
    const nodes = start.ref.index ? s.nodes : reverseNodes(s.nodes)
    return write(doc, start.ref.sub, { closed: false, nodes: [...nodes.slice(0, -1), { ...nodes[nodes.length - 1], out: more[0].out }, ...more.slice(1)] })
  }
  // The first node's place again: the second may have come before it.
  const again = nodeNear(end.doc, id, at, 0.05, sharing)
  if (!again || again.ref.index === end.ref.index) return null
  const { sub, index: i } = again.ref
  const j = end.ref.index
  const s = subsOf(end.doc)[sub]
  const stop = s.nodes[j]
  const run = fitTrack([at, ...track.slice(1, -1), stop], unit, level)
  if (run.length < 2) return null
  if (stroke && isEnd(s, i) && isEnd(s, j)) {
    // From one loose end of a line to the other, away from it: closed.
    const line: Subpath = { closed: false, nodes: run }
    if (gap(s.nodes, line) > reach) {
      const way = i ? run : reverseNodes(run)
      const [a, b] = [s.nodes[0], s.nodes[s.nodes.length - 1]]
      return write(end.doc, sub, { closed: true, nodes: [{ ...a, in: way[way.length - 1].in }, ...s.nodes.slice(1, -1), { ...b, out: way[0].out }, ...way.slice(1, -1)] })
    }
  }
  const forward = s.closed ? gap(runOf(s, i, j), { closed: false, nodes: run }) <= gap(runOf(s, j, i), { closed: false, nodes: run }) : i < j
  return { id, doc: forward ? swapRun(end.doc, id, sub, i, j, run, sharing) : swapRun(end.doc, id, sub, j, i, reverseNodes(run), sharing) }
}
