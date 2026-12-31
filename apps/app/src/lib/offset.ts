/**
 * Grows a filled shape's outline by a small distance, curves kept: each
 * segment's ends and handles move out along the segment's own normal there
 * (the Tiller–Hanson offset, close for distances well under a curve's
 * radius), and a corner's node goes to where the two moved edges meet. Holes
 * shrink as the outside grows, so the shape as a whole gets `by` fatter all
 * round: what a laser's kerf takes back off a piece cut along it.
 *
 * Which side of a ring is inside is read from the whole path's winding
 * (doc paths are nonzero-filled), not from the ring's direction, so a hole
 * drawn either way round shrinks.
 */
import type { PathNode, Pt, Subpath } from './pathdata'

/** A corner sharper than this many offsets out is bevelled, so a spike's offset doesn't run off to a far point. */
const MITER_LIMIT = 4

const sub = (a: Pt, b: Pt) => ({ x: a.x - b.x, y: a.y - b.y })
const len = (v: Pt) => Math.hypot(v.x, v.y)
const near = (a: Pt, b: Pt) => len(sub(a, b)) < 1e-9

/** A ring's points along its curves, `per` to a segment: enough to tell inside from out. */
export function flatten(s: Subpath, per = 8): Pt[] {
  const n = s.nodes
  const out: Pt[] = []
  const count = s.closed ? n.length : n.length - 1
  for (let i = 0; i < count; i++) {
    const a = n[i]
    const b = n[(i + 1) % n.length]
    out.push({ x: a.x, y: a.y })
    if (!a.out && !b.in) continue
    const c1 = a.out ?? a
    const c2 = b.in ?? b
    for (let k = 1; k < per; k++) {
      const t = k / per
      const u = 1 - t
      out.push({ x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y })
    }
  }
  if (!s.closed && n.length) out.push({ x: n[n.length - 1].x, y: n[n.length - 1].y })
  return out
}

/** The nonzero winding number of rings round `p`. */
export function winding(rings: Pt[][], p: Pt): number {
  let w = 0
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i]
      const b = r[(i + 1) % r.length]
      if (a.y <= p.y) {
        if (b.y > p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) > 0) w++
      } else if (b.y <= p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) < 0) w--
    }
  }
  return w
}

/** The unit normal to the left of travel along `t` (x right, y down: (t.y, -t.x) turned the other way). */
const left = (t: Pt) => {
  const l = len(t) || 1
  return { x: t.y / l, y: -t.x / l }
}

type Seg = { a: PathNode; b: PathNode; curved: boolean; t0: Pt; t1: Pt }

/** A closed ring's segments with the tangent at each end (a handle on its node falls back to the other points). */
function segments(s: Subpath): Seg[] {
  const n = s.nodes
  const out: Seg[] = []
  for (let i = 0; i < n.length; i++) {
    const a = n[i]
    const b = n[(i + 1) % n.length]
    if (near(a, b) && !a.out && !b.in) continue
    const curved = !!(a.out || b.in)
    const pts = [a, a.out ?? a, b.in ?? b, b]
    const t0 = curved ? sub(pts.slice(1).find((q) => !near(q, a)) ?? b, a) : sub(b, a)
    const t1 = curved ? sub(b, [...pts.slice(0, 3)].reverse().find((q) => !near(q, b)) ?? a) : sub(b, a)
    if (len(t0) < 1e-9 || len(t1) < 1e-9) continue
    out.push({ a, b, curved, t0, t1 })
  }
  return out
}

/**
 * The ring moved `by` outward, `side` (1 or -1) saying which way its left normal points: out of the fill (1) or in.
 * Each node goes where its two moved edges meet; past the miter limit, the corner is bevelled with a second node.
 */
function offsetRing(s: Subpath, by: number, side: number): Subpath {
  const segs = segments(s)
  if (!segs.length) return s
  const d = by * side
  const nodes: PathNode[] = []
  for (let i = 0; i < segs.length; i++) {
    const prev = segs[(i + segs.length - 1) % segs.length]
    const seg = segs[i]
    const nIn = left(prev.t1)
    const nOut = left(seg.t0)
    const p = seg.a
    const cos = nIn.x * nOut.x + nIn.y * nOut.y
    const inHandle = prev.curved ? { x: (prev.b.in ?? prev.b).x + d * nIn.x, y: (prev.b.in ?? prev.b).y + d * nIn.y } : null
    const outHandle = seg.curved ? { x: (p.out ?? p).x + d * nOut.x, y: (p.out ?? p).y + d * nOut.y } : null
    const k = 1 + cos
    const miter = k > 1e-6 ? { x: (d * (nIn.x + nOut.x)) / k, y: (d * (nIn.y + nOut.y)) / k } : null
    if (miter && len(miter) <= MITER_LIMIT * Math.abs(d)) {
      nodes.push({ x: p.x + miter.x, y: p.y + miter.y, in: inHandle, out: outHandle })
    } else {
      nodes.push({ x: p.x + d * nIn.x, y: p.y + d * nIn.y, in: inHandle, out: null })
      nodes.push({ x: p.x + d * nOut.x, y: p.y + d * nOut.y, in: null, out: outHandle })
    }
  }
  return { nodes, closed: true }
}

/** Which way a ring's left normal points: 1 out of the fill, -1 into it, 0 when neither side reads as filled (a sliver). */
function sideOf(s: Subpath, rings: Pt[][]): number {
  const segs = segments(s)
  // Test beside the longest segment's middle, where the ring is least likely to be near another.
  let best: Seg | null = null
  let most = -1
  for (const g of segs) {
    const l = len(sub(g.b, g.a)) + len(g.t0) * 0.01
    if (l > most) {
      most = l
      best = g
    }
  }
  if (!best) return 0
  const pts = best.curved ? flatten({ nodes: [best.a, best.b], closed: false }, 4) : null
  const mid = pts ? pts[2] : { x: (best.a.x + best.b.x) / 2, y: (best.a.y + best.b.y) / 2 }
  const t = pts ? sub(pts[3], pts[1]) : best.t0
  const n = left(len(t) > 1e-9 ? t : best.t0)
  const eps = Math.max(1e-3, Math.min(0.05, most / 20))
  const onLeft = winding(rings, { x: mid.x + eps * n.x, y: mid.y + eps * n.y }) !== 0
  const onRight = winding(rings, { x: mid.x - eps * n.x, y: mid.y - eps * n.y }) !== 0
  if (onLeft === onRight) return 0
  return onLeft ? -1 : 1
}

/** A filled path's closed rings, each grown `by` (its holes shrunk by as much). Open subpaths are left out: they enclose nothing. */
export function growShape(subs: Subpath[], by: number): Subpath[] {
  const closed = subs.filter((s) => s.closed && s.nodes.length > 1)
  if (by === 0) return closed
  const rings = closed.map((s) => flatten(s))
  return closed.map((s) => {
    const side = sideOf(s, rings)
    return side ? offsetRing(s, by, side) : s
  })
}
