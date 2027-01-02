/**
 * A stroked line as the area its stroke covers: each segment moved half the
 * width to either side, corners joined, and the ends capped.
 *
 * The rings returned can cross themselves where the line bends tighter than
 * its width, or runs over itself. Filled by the nonzero rule they cover the
 * stroke and nothing else, but for a pinhole inside a bend that tight, where its inner side
 * comes out backwards. lib/outline.ts runs them through paper.js to leave
 * clean outlines, and drops those holes.
 */
import type { Cubic } from 'inlaytrace/experimental'
import { cubicOf, pointAt, segmentCount, splitCubic } from './nodeops'
import type { PathNode, Pt, Subpath } from './pathdata'

export type Join = 'round' | 'miter' | 'bevel'
export type Cap = 'round' | 'butt' | 'square'

/** SVG's own default: a corner sharper than about 29° is cut off rather than run to a far point. */
export const MITER_LIMIT = 4

const sub = (a: Pt, b: Pt) => ({ x: a.x - b.x, y: a.y - b.y })
const len = (v: Pt) => Math.hypot(v.x, v.y)
const along = (p: Pt, v: Pt, k: number): Pt => ({ x: p.x + v.x * k, y: p.y + v.y * k })
const unit = (v: Pt): Pt => {
  const l = len(v) || 1
  return { x: v.x / l, y: v.y / l }
}
/** The unit normal on the left of travel (y down). */
const normal = (t: Pt): Pt => ({ x: t.y, y: -t.x })
const MIN = 1e-6

/** The directions a cubic leaves and arrives in, past any handle lying on its end; null for a point. */
function tangents(c: Cubic): [Pt, Pt] | null {
  const from = [c[1], c[2], c[3]].find((q) => len(sub(q, c[0])) > MIN)
  const to = [c[2], c[1], c[0]].find((q) => len(sub(c[3], q)) > MIN)
  return from && to ? [unit(sub(from, c[0])), unit(sub(c[3], to))] : null
}

type Piece = { c: Cubic; t0: Pt; t1: Pt; line: boolean }

/** A piece moved `d` to its left: its ends along their normals, its handles scaled as its chord is (exact for an arc). */
function moved({ c, t0, t1, line }: Piece, d: number): Cubic {
  const a = along(c[0], normal(t0), d)
  const b = along(c[3], normal(t1), d)
  if (line) return [a, a, b, b]
  const chord = sub(c[3], c[0])
  const k = len(chord) > MIN ? ((b.x - a.x) * chord.x + (b.y - a.y) * chord.y) / (chord.x * chord.x + chord.y * chord.y) : 1
  return [a, along(a, sub(c[1], c[0]), k), along(b, sub(c[2], c[3]), k), b]
}

/** How far the moved piece strays from where the curve's own points move to. */
function stray(p: Piece, d: number): number {
  const m = moved(p, d)
  let worst = 0
  for (const t of [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9]) {
    const v = sub(pointAt(p.c, t + 1e-3), pointAt(p.c, t - 1e-3))
    if (len(v) < 1e-9) return Infinity
    const at = along(pointAt(p.c, t), normal(unit(v)), d)
    // The same point of the moved curve may come a little sooner or later: what counts is how far off the curve it is.
    const near = sub(pointAt(m, Math.min(1, t + 1e-3)), pointAt(m, t - 1e-3))
    const off = sub(at, pointAt(m, t))
    worst = Math.max(worst, len(near) > 1e-9 ? Math.abs(off.x * unit(near).y - off.y * unit(near).x) : len(off))
  }
  return worst
}

/** A subpath's segments, curves split until each piece moves to both sides within `tolerance`. */
function piecesOf(s: Subpath, half: number, tolerance: number): Piece[] {
  const out: Piece[] = []
  const add = (c: Cubic, line: boolean, depth: number) => {
    const t = tangents(c)
    if (!t) return
    const p: Piece = { c, t0: t[0], t1: t[1], line }
    const turns = p.t0.x * p.t1.x + p.t0.y * p.t1.y
    if (line || depth > 7 || (turns > 0 && stray(p, half) < tolerance && stray(p, -half) < tolerance)) return void out.push(p)
    for (const q of splitCubic(c, 0.5)) add(q, false, depth + 1)
  }
  for (let i = 0; i < segmentCount(s); i++) {
    const a = s.nodes[i]
    const b = s.nodes[(i + 1) % s.nodes.length]
    add(cubicOf(a, b), !a.out && !b.in, 0)
  }
  return out
}

/** A ring drawn node by node. */
export class Ring {
  nodes: PathNode[] = []
  to(p: Pt) {
    const last = this.nodes.at(-1)
    if (!last || len(sub(last, p)) > MIN) this.nodes.push({ x: p.x, y: p.y, in: null, out: null })
  }
  curve(c: Cubic) {
    this.to(c[0])
    this.nodes.at(-1)!.out = c[1]
    this.nodes.push({ x: c[3].x, y: c[3].y, in: c[2], out: null })
  }
  /** Round `at` from `a` (an offset from it) through `angle` radians. */
  arc(at: Pt, a: Pt, angle: number) {
    const n = Math.max(1, Math.ceil(Math.abs(angle) / (Math.PI / 2) - 1e-6))
    const step = angle / n
    const k = (4 / 3) * Math.tan(step / 4)
    let v = a
    for (let i = 0; i < n; i++) {
      const w = { x: v.x * Math.cos(step) - v.y * Math.sin(step), y: v.x * Math.sin(step) + v.y * Math.cos(step) }
      this.curve([along(at, v, 1), { x: at.x + v.x - k * v.y, y: at.y + v.y + k * v.x }, { x: at.x + w.x + k * w.y, y: at.y + w.y - k * w.x }, along(at, w, 1)])
      v = w
    }
  }
  close(): Subpath {
    const first = this.nodes[0]
    const last = this.nodes.at(-1)!
    if (this.nodes.length > 1 && len(sub(first, last)) <= MIN) {
      first.in = last.in
      this.nodes.pop()
    }
    return { nodes: this.nodes, closed: true }
  }
}

/** From the left side of one piece's end to the left side of the next one's start, round their shared node. */
export function joinAt(ring: Ring, at: Pt, t0: Pt, t1: Pt, half: number, join: Join) {
  const a = normal(t0)
  const b = normal(t1)
  const turn = Math.atan2(t0.x * t1.y - t0.y * t1.x, t0.x * t1.x + t0.y * t1.y)
  if (Math.abs(turn) < 1e-4) return
  ring.to(along(at, a, half))
  // Turning left, this side is the inner one: through the node, so the crossing it leaves stays inside the stroke.
  if (turn < 0) ring.to(at)
  else if (join === 'round') ring.arc(at, { x: a.x * half, y: a.y * half }, turn)
  else if (join === 'miter' && 1 / Math.cos(turn / 2) <= MITER_LIMIT) ring.to(along(at, { x: a.x + b.x, y: a.y + b.y }, half / (1 + a.x * b.x + a.y * b.y)))
  ring.to(along(at, b, half))
}

/** The left side of the pieces, in order; `closed` joins the last to the first. */
function side(ring: Ring, pieces: Piece[], half: number, join: Join, closed: boolean) {
  pieces.forEach((p, i) => {
    const m = moved(p, half)
    if (p.line) {
      ring.to(m[0])
      ring.to(m[3])
    } else ring.curve(m)
    const next = pieces[i + 1] ?? (closed ? pieces[0] : null)
    if (next) joinAt(ring, p.c[3], p.t1, next.t0, half, join)
  })
}

const turned = (pieces: Piece[]): Piece[] =>
  [...pieces].reverse().map(({ c, t0, t1, line }) => ({ c: [c[3], c[2], c[1], c[0]], t0: { x: -t1.x, y: -t1.y }, t1: { x: -t0.x, y: -t0.y }, line }))

/** The area a stroke `width` wide covers along `subs`, as closed rings for the nonzero rule. */
export function strokeRings(subs: Subpath[], width: number, { cap = 'round', join = 'round' }: { cap?: Cap; join?: Join } = {}): Subpath[] {
  const half = width / 2
  const tolerance = Math.min(0.05, Math.max(0.005, half / 200))
  return subs.flatMap((s) => {
    const pieces = piecesOf(s, half, tolerance)
    if (!pieces.length) {
      // A point: a dot, or with flat ends nothing.
      if (!s.nodes.length || cap === 'butt') return []
      const ring = new Ring()
      const [p] = s.nodes
      if (cap === 'round') ring.arc(p, { x: half, y: 0 }, 2 * Math.PI)
      else for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) ring.to({ x: p.x + x * half, y: p.y + y * half })
      return [ring.close()]
    }
    const back = turned(pieces)
    if (s.closed) {
      return [pieces, back].map((way) => {
        const ring = new Ring()
        side(ring, way, half, join, true)
        return ring.close()
      })
    }
    const ring = new Ring()
    for (const way of [pieces, back]) {
      side(ring, way, half, join, false)
      const { c, t1 } = way.at(-1)!
      const n = normal(t1)
      if (cap === 'round') ring.arc(c[3], { x: n.x * half, y: n.y * half }, Math.PI)
      else if (cap === 'square') for (const k of [half, -half]) ring.to(along(along(c[3], n, k), t1, half))
    }
    return [ring.close()]
  })
}
