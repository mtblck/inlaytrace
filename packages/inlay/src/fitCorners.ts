/** Step 1 of fitting (fit.ts): finding the corners, two straight sides that meet at a point. */
import type { Pt } from './path'
import { add, dist, dot, mul, norm, sub } from './cubic'

export const R = 6 // arc length either side for measuring a turn, in px

// ---- Corners ---------------------------------------------------------------------

export type Corner = { index: number; at: Pt }

/**
 * The point `ds` px along the chain from sample i (negative = backwards).
 * Open chains stop at their ends; `null` means the chain ran out.
 */
export function along(pts: Pt[], closed: boolean, i: number, ds: number): Pt | null {
  const n = pts.length
  let k = i
  let left = Math.abs(ds)
  const step = ds >= 0 ? 1 : -1
  while (left > 1e-9) {
    const next = k + step
    if (!closed && (next < 0 || next >= n)) return null
    const a = pts[k]
    const b = pts[(next + n) % n]
    const l = dist(a, b)
    if (l >= left) return add(a, mul(sub(b, a), left / l))
    left -= l
    k = (next + n) % n
  }
  return pts[k]
}

/** Px of chain available before (side -1) or after (side 1) sample i. Points are ≈ 1 px apart. */
export const room = (n: number, closed: boolean, i: number, side: -1 | 1) => (closed ? Infinity : side < 0 ? i : n - 1 - i)

/**
 * How far the chain turns at sample i over r px each side, in degrees. Near an
 * open chain's end (a junction, where a peak often sits) it measures over what
 * is there, down to MIN_REACH px; null when even that is missing.
 */
export function turn(pts: Pt[], closed: boolean, i: number, r: number) {
  const p = pts[i]
  const reach = Math.min(r, room(pts.length, closed, i, -1), room(pts.length, closed, i, 1))
  if (reach < Math.min(r, MIN_REACH)) return null
  const before = along(pts, closed, i, -reach)
  const after = along(pts, closed, i, reach)
  if (!before || !after) return null
  const a = norm(sub(p, before))
  const b = norm(sub(after, p))
  return (Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180) / Math.PI
}

export function findCorners(pts: Pt[], closed: boolean, cornerAngle: number, maxRounding = MAX_ROUNDING, tips?: Pt[]): Corner[] {
  const n = pts.length
  const score = new Array<number>(n).fill(0)
  const meet: (Pt | null)[] = new Array(n).fill(null)
  // Sides are measured on a lightly smoothed copy, so pixel steps along a
  // straight edge don't read as bending.
  const sm = lightly(pts, closed)
  for (let i = 0; i < n; i++) {
    const wide = turn(pts, closed, i, R)
    if (wide === null || wide < cornerAngle) continue
    // A corner is two straight sides meeting at a point. Fit a line to each
    // side (3–9 px out, past the anti-aliased rounding) and require them to
    // be straight, to meet at the corner's own angle, and to cross within
    // 3 px of it. A curve's sides bend; a stroke's round end has sides that
    // run parallel; both fail, where measuring the turn alone could not tell
    // a 4 px round end from two right angles.
    const a = arm(sm, closed, i, -1)
    const b = arm(sm, closed, i, 1)
    if (!a || !b || a.rms > ARM_RMS || a.bend > ARM_BEND || b.rms > ARM_RMS || b.bend > ARM_BEND) continue
    // Both directions point away from the corner: straight on is 180° between them.
    const interior = (Math.acos(Math.max(-1, Math.min(1, dot(a.dir, b.dir)))) * 180) / Math.PI
    const bend = 180 - interior
    if (bend < cornerAngle) continue
    const x = intersect(a.at, add(a.at, a.dir), b.at, add(b.at, b.dir))
    // The narrower the point, the further its pixels stop short of the real
    // tip (a 15° sliver is under a pixel wide for its last 4–7 px), so the
    // sides may meet further out, by as much as the allowed rounding implies.
    const half = ((interior / 2) * Math.PI) / 180
    const reachOut = 1 / Math.sin(half) - 1
    // But not without limit: where the sides run parallel (the end of a 1–2 px
    // rule, two corners too close to measure apart) they meet hundreds of
    // pixels away. MAX_REACH_OUT still allows a 10° sliver its full reach.
    if (!x || dist(x, pts[i]) > Math.min(MAX_REACH_OUT, R / 2 + maxRounding * reachOut)) continue
    // Sides nearly parallel can meet behind the point, out along both of them: the tip of a 1 px column drawn
    // as a spike the other way, over the shape it stood on (#375).
    if (dot(sub(x, a.at), a.dir) > 0 || dot(sub(x, b.at), b.dir) > 0) continue
    // How rounded is it? An outline that misses the meeting point by d at an
    // interior angle θ is rounded with radius d / (1/sin(θ/2) − 1). Anti-aliasing
    // rounds a real corner by about a pixel; a stroke's round end by its
    // half-width (4 px on the sample's arc), which is a curve, not a corner.
    let d = Infinity
    let tip = i
    for (let k = -R; k <= R; k++) {
      const j = closed ? (((i + k) % n) + n) % n : i + k
      if (j >= 0 && j < n && dist(pts[j], x) < d) (d = dist(pts[j], x)), (tip = j)
    }
    const nearest = pts[tip]
    const rounding = d / Math.max(1e-6, reachOut)
    // A wide corner magnifies noise in that formula (at 120°, half a pixel of
    // JPEG error reads as 3 px of rounding), so an outline that passes within
    // 0.75 px of the meeting point is a corner however wide it is.
    if (rounding > maxRounding && d > 0.75) continue
    // And a narrow point's pixels stop where it is under a pixel wide, at most
    // 0.5 / tan(θ/2) px short of the tip, plus a pixel of anti-aliasing. The
    // end of a 3 px stem (two corners too close to measure, sides nearly
    // parallel) met 13 px past its pixels: a spike under every r and n.
    if (d > 0.5 / Math.tan(half) + 1) continue
    score[i] = bend
    // Where a taper's fading pixels were followed to its point (tapers.ts), the outline already runs out to it,
    // a pixel wide: the place its sides would meet is the point drawn half as long again, so the corner is held
    // to POINT_PAST of the outline. Any other sliver's corner stays where its sides meet.
    const followed = d > POINT_PAST && !!tips?.some((t) => dist(t, nearest) <= POINT_AT)
    meet[i] = followed ? add(nearest, mul(norm(sub(x, nearest)), POINT_PAST)) : x
  }
  // Keep only the sharpest point within R of each candidate.
  const corners: Corner[] = []
  for (let i = 0; i < n; i++) {
    if (!score[i]) continue
    let best = true
    for (let k = -R; k <= R && best; k++) {
      if (k === 0) continue
      let j = i + k
      if (closed) j = (j + n) % n
      else if (j < 0 || j >= n) continue
      if (score[j] > score[i] || (score[j] === score[i] && j < i)) best = false
    }
    // The corner goes where the two sides meet, undoing the anti-aliased rounding.
    if (best) corners.push({ index: i, at: meet[i]! })
  }
  // Two corners within R px of each other (a tip blunted by blur, measured as
  // two) are one corner: keep the sharper, so a point stays a point.
  return corners.filter((c) => !corners.some((o) => o !== c && dist(o.at, c.at) < R && (score[o.index] > score[c.index] || (score[o.index] === score[c.index] && o.index < c.index))))
}

/** ±2-point moving average; an open chain keeps its ends. Same length and indices as the input. */
export function lightly(pts: Pt[], closed: boolean): Pt[] {
  const n = pts.length
  if (n < 6) return pts
  return pts.map((p, i) => {
    const reach = closed ? 2 : Math.min(2, i, n - 1 - i)
    if (!reach) return p
    let x = 0
    let y = 0
    for (let k = -reach; k <= reach; k++) {
      const q = pts[(((i + k) % n) + n) % n]
      x += q.x
      y += q.y
    }
    return { x: x / (2 * reach + 1), y: y / (2 * reach + 1) }
  })
}

/** A turn of at least this (degrees) within TIP_REACH px each way, at least TIP_GAP px from a chain's end, is a tip. */
export const TIP_TURN = 100
export const TIP_REACH = 2.5
export const TIP_GAP = 2
/** A turn of at least this (degrees) within POINT_REACH px each way is a point: the outline doubling back on itself. */
export const POINT_TURN = 140
export const POINT_REACH = 3
/** A crest in a row of them turns at least this (degrees, and the corner angle) within POINT_REACH px, lies within CREST_APART px of the next, and no nearer than CREST_GAP px to another corner. */
export const CREST_TURN = 60
export const CREST_APART = 8
export const CREST_GAP = 2.5
export const CREST_DEEP = 2
/** A fitted piece shorter than this (px) is a stub. */
export const STUB = 3
/** The corner of a point whose pixels were followed (one within POINT_AT px of the outline's tip) is placed no more than POINT_PAST px past the outline. */
export const POINT_AT = 1.5
export const POINT_PAST = 1.5
export const MIN_GAP = 4 // px: the closest two nodes may be where one of them is a junction
export const MIN_REACH = 4 // px: the least chain a corner can be measured on, near a junction
export const ARM_RMS = 0.6 // px: how far a corner's side may wander from a straight line
export const ARM_BEND = 14 // degrees: how much a corner's side may change direction along its length
export const MAX_ROUNDING = 1.5 // px: a bend rounded more than this is a curve
export const MAX_REACH_OUT = 3 * R // px: the furthest a corner's sides may meet from the outline

/**
 * A least-squares line through the chain from R/2 to 1.5R px before (side -1)
 * or after (side 1) sample i: a point on it, its direction pointing away from
 * i, and the RMS distance of the points from it. Null near an open end.
 */
export function arm(pts: Pt[], closed: boolean, i: number, side: -1 | 1) {
  // Near an open end, the side is whatever chain is left (at least MIN_REACH px).
  const avail = room(pts.length, closed, i, side)
  if (avail < MIN_REACH) return null
  const reach = Math.min(1.5 * R, avail)
  const sample: Pt[] = []
  for (let d = Math.min(R / 2, reach / 3); d <= reach + 1e-9; d += 1) {
    const p = along(pts, closed, i, side * d)
    if (!p) break
    sample.push(p)
  }
  if (sample.length < 3) return null
  const cx = sample.reduce((s, p) => s + p.x, 0) / sample.length
  const cy = sample.reduce((s, p) => s + p.y, 0) / sample.length
  let sxx = 0
  let sxy = 0
  let syy = 0
  for (const p of sample) {
    sxx += (p.x - cx) ** 2
    sxy += (p.x - cx) * (p.y - cy)
    syy += (p.y - cy) ** 2
  }
  // Principal direction of the points.
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  let dir = { x: Math.cos(theta), y: Math.sin(theta) }
  const outward = sub(sample[sample.length - 1], sample[0])
  if (dot(dir, outward) < 0) dir = mul(dir, -1)
  const rms = Math.sqrt(sample.reduce((s, p) => s + ((p.x - cx) * dir.y - (p.y - cy) * dir.x) ** 2, 0) / sample.length)
  // Direction of the near half against the far half: a side that curves away
  // (an arc leaving a round end) bends; a straight side doesn't.
  const mid = Math.floor(sample.length / 2)
  const near = norm(sub(sample[mid], sample[0]))
  const far = norm(sub(sample[sample.length - 1], sample[mid]))
  const bend = (Math.acos(Math.max(-1, Math.min(1, dot(near, far)))) * 180) / Math.PI
  return { at: { x: cx, y: cy }, dir, rms, bend }
}

export function intersect(a0: Pt, a1: Pt, b0: Pt, b1: Pt): Pt | null {
  const d1 = sub(a1, a0)
  const d2 = sub(b1, b0)
  const den = d1.x * d2.y - d1.y * d2.x
  if (Math.abs(den) < 1e-9) return null
  const t = ((b0.x - a0.x) * d2.y - (b0.y - a0.y) * d2.x) / den
  return add(a0, mul(d1, t))
}
