/**
 * Step 3 of fitting (fit.ts): a run between corners as lines and cubic Béziers fitted by least squares
 * (Schneider, Graphics Gems, 1990), settled onto the outline, with arcs for long even bends.
 */
import type { Pt } from './path'
import type { Smoothed } from './fit'
import { add, type Cubic, dist, dot, isFlat, len, line, mul, norm, pointAt, sub } from './cubic'
import { intersect, MIN_GAP, R } from './fitCorners'
import { hypot2 } from './hypot'
import { maxBy, pushAll } from './bulk'

export const END_TRIM = 3 // px at each end of a run that the straight-line test ignores
/**
 * A straight line is accepted at 1.5× the curve tolerance. Straight edges are
 * common in flat art, and a ripple along one is almost always JPEG noise (its
 * colour is stored in 16 px blocks), not a shape the artist drew.
 */
export const LINE_BIAS = 1.5

// ---- Fitting ---------------------------------------------------------------------

/** A run between two fixed points: a line if it is one, else curves with free end tangents. */
export function fitBetween(smoothed: Smoothed, tolerance: number, placed: boolean): Cubic[] {
  // A scalloped edge is no line, though its wide average is one.
  const run = smoothed.rippled ? smoothed.true : smoothed.flat
  const a = run[0]
  const b = run[run.length - 1]
  // The last few px into a corner or junction are where anti-aliasing blurs
  // the outline most, so the line test ignores them: a straight edge stays one
  // line even when its ends are smudged.
  const trim = Math.min(END_TRIM, Math.floor(run.length / 4))
  if (run.length <= 2 || maxOffLine(run.slice(trim, run.length - trim), a, b) <= tolerance * LINE_BIAS) return [line(a, b)]
  const curve = smoothed.true
  // Like the line test, the curve fit forgives the last few px into each end,
  // so a corner doesn't sprout a second node a pixel or two beside it.
  return fitMixed(smoothed, tolerance, endTangent(curve, false), endTangent(curve, true), END_TRIM, placed ? 'ends' : 'no')
}

/**
 * A run that is neither one line nor one smooth curve, like a stroke's
 * straight side running into its round end. Find the straight stretches first
 * (at least MIN_LINE px, every point within tolerance), make each a line, and
 * fit curves only between them, leaving and arriving along the lines' own
 * directions so every join is smooth. Without this a curve would cover the
 * end of the straight and the bend together and overshoot the bend.
 */
export function fitMixed(s: Smoothed, tolerance: number, t1: Pt, t2: Pt, skipEnds: number, settling: 'no' | 'inner' | 'ends'): Cubic[] {
  const curve = s.true
  const n = curve.length
  const tol = curveTolerance(tolerance, s.minRadius)
  const lines = straights(curve, s.radius, tolerance)
  const on = settling !== 'no'
  const free = settling === 'ends'
  if (!lines.length) return fitRun(curve, t1, t2, tol, 0, skipEnds, skipEnds, on && { start: free, end: free })

  const out: Cubic[] = []
  // Curve pieces between the lines; the run's own ends keep their tangents.
  let from = 0
  let tFrom = t1
  let fromAt = curve[0]
  for (const [i, j] of lines) {
    // A line starting within MIN_GAP px of the previous node starts at it: a
    // curve piece that short is only a stub. Short both as the crow flies and
    // along the outline (points ≈ 1 px apart), so a hairpin like a round end,
    // whose ends are close but whose outline is long, never counts.
    const isStub = (p: number, q: number) => dist(curve[p], curve[q]) < MIN_GAP && Math.abs(q - p) < 3 * MIN_GAP
    // Except where the outline turns back on itself: the end of a line a
    // pixel or two wide. Joined there, its two sides met at a point and the
    // line tapered to nothing at each end, so a thin outline read as broken.
    const back = dot(tFrom, norm(sub(curve[j], curve[i]))) < 0
    const short = i > from && isStub(from, i) && !back
    const b = curve[j]
    // After another line, that node is where the two lines cross: a corner too slight to be found as one
    // (a hairline box's, cut by a pixel). Started from the earlier line's end, a few px along it, this line
    // left its own edge to get there, and a 190 px side then snapped upright a pixel and a half inside.
    const last = out[out.length - 1]
    const cross = short && last && from > 0 && isFlat(last) ? intersect(last[0], last[3], curve[i], b) : null
    if (cross && dist(cross, fromAt) < MIN_GAP && dist(cross, curve[i]) < MIN_GAP) {
      out[out.length - 1] = line(last[0], cross)
      fromAt = cross
    }
    const a = short ? fromAt : curve[i]
    const dir = norm(sub(b, a))
    if (i > from && !short) {
      const piece = curve.slice(from, i + 1)
      piece[0] = fromAt
      piece[piece.length - 1] = a
      pushAll(out, fitRun(piece, tFrom, mul(dir, -1), tol, 0, from === 0 ? skipEnds : 0, 0, on && { start: from === 0 && free, end: false }))
    }
    out.push(line(i > from && !short ? a : fromAt, b))
    from = j
    fromAt = b
    tFrom = dir
  }
  if (from < n - 1 && out.length && dist(fromAt, curve[n - 1]) < MIN_GAP && n - 1 - from < 3 * MIN_GAP) {
    // Same at the far end: the last line runs to the end rather than leave a stub.
    out[out.length - 1] = line(out[out.length - 1][0], curve[n - 1])
  } else if (from < n - 1) {
    const piece = curve.slice(from)
    piece[0] = fromAt
    pushAll(out, fitRun(piece, tFrom, t2, tol, 0, 0, skipEnds, on && { start: false, end: free }))
  } else if (out.length) out[out.length - 1] = line(out[out.length - 1][0], curve[n - 1])
  return out
}

export const MAX_SWEEP = 100 // degrees one cubic may turn through
export const MIN_LINE = 12 // px: shorter straight stretches are left to the curve fit

/**
 * Maximal straight stretches [start, end] (indices), greedily from the start,
 * on the shape-true points (fully smoothed along straight stretches anyway,
 * and unlike the flat ones they don't sag near a bend). Each end is then
 * trimmed back until the outline sits on the line (within 0.3 px): otherwise a
 * line would run a few px into the bend that follows and chamfer it.
 */
export function straights(exact: Pt[], radius: Float64Array, tolerance: number): [number, number][] {
  const n = exact.length
  // Within tolerance of the chord, and not bowed to one side: an arc bows all
  // along, a straight edge's ripple averages out, so a gentle curve that
  // happens to fit within tolerance is still left to the curve fit.
  const straight = (i: number, j: number) => {
    const a = exact[i]
    const d = norm(sub(exact[j], a))
    let worst = 0
    let bow = 0
    for (let k = i + 1; k < j; k++) {
      const o = (exact[k].x - a.x) * d.y - (exact[k].y - a.y) * d.x
      worst = Math.max(worst, Math.abs(o))
      bow += o
    }
    return worst <= tolerance && Math.abs(bow / Math.max(1, j - i - 1)) <= 0.12
  }
  const found: [number, number][] = []
  let i = 0
  while (i < n - MIN_LINE) {
    let j = i + MIN_LINE
    if (!straight(i, j)) {
      i++
      continue
    }
    // Grow until the next point would break either rule.
    while (j + 1 < n && straight(i, j + 1)) j++
    // Then trim each end back to where the outline actually sits on the line
    // (within 0.3 px), so the line doesn't chamfer the bend that follows.
    const a = exact[i]
    const d = norm(sub(exact[j], a))
    const off = (p: Pt) => Math.abs((p.x - a.x) * d.y - (p.y - a.y) * d.x)
    let s = i
    let e = j
    while (e - s > MIN_LINE && off(exact[s]) > 0.3) s++
    while (e - s > MIN_LINE && off(exact[e]) > 0.3) e--
    // A pixelated circle has flat runs about 2√r px long at its top, bottom
    // and sides, which are not edges. A real straight edge is long compared
    // with the curves either side of it (a stroke's 80 px side next to its
    // 4 px round end), so it must be at least 2.5√r for the curve beside it.
    // The same goes for its own curvature: 20 px of a big gentle arc is within
    // half a pixel of straight, but it is still part of the arc.
    const beside = [s - R, e + R].filter((k) => k >= 0 && k < n).map((k) => radius[k])
    const own = [...radius.slice(s + 1, e)].sort((x, y) => x - y)[Math.floor((e - s - 1) / 2)] ?? 1e9
    const context = beside.length ? Math.min(own, maxBy(beside, (v) => v)) : own
    const needed = 2.5 * Math.sqrt(Math.min(1e6, context))
    if (e - s >= MIN_LINE && dist(exact[s], exact[e]) >= needed) found.push([s, e])
    i = j
  }
  return found
}

export function maxOffLine(run: Pt[], a: Pt, b: Pt) {
  const d = sub(b, a)
  const l = len(d)
  let worst = 0
  for (const p of run) {
    const off = l < 1e-9 ? dist(p, a) : Math.abs((p.x - a.x) * d.y - (p.y - a.y) * d.x) / l
    if (off > worst) worst = off
  }
  return worst
}

/**
 * A 1 px tolerance lets one curve cut across a bend only 4 px in radius (the
 * round end of a stroke) and overshoot it, which reads as a hook. Runs with a
 * tight bend are fitted to a fraction of their tightest radius instead.
 */
export const curveTolerance = (tolerance: number, minRadius: number) => Math.min(tolerance, Math.max(0.3, minRadius / 8))

/** Tangent at an end, pointing into the run, from the point R px in. */
export function endTangent(run: Pt[], atEnd: boolean): Pt {
  const n = run.length
  const k = Math.min(n - 1, R)
  return atEnd ? norm(sub(run[n - 1 - k], run[n - 1])) : norm(sub(run[k], run[0]))
}

/** A piece of a run: the cubic over points `a` to `b`, leaving along `t1` and arriving against `t2`. */
export type Piece = { a: number; b: number; t1: Pt; t2: Pt; bez: Cubic }

/** The turn (degrees) from leaving along `t1` to arriving against `t2`: t2 points backwards from the end, so straight on is t1 = -t2. */
export const sweepOf = (t1: Pt, t2: Pt) => (Math.acos(Math.max(-1, Math.min(1, -dot(t1, t2)))) * 180) / Math.PI

/** One cubic over `pts` if it stays within tolerance (after a few rounds of reparameterising when it is close), with where it is worst. */
export function fitOne(pts: Pt[], t1: Pt, t2: Pt, tolerance: number, skipStart: number, skipEnd: number): { bez: Cubic; ok: boolean; split: number } {
  let { u, arc } = chordParams(pts)
  let cubes = cubesOf(u)
  let bez = generate(pts, u, cubes, t1, t2, arc)
  let { error, split } = maxError(pts, bez, u, cubes, skipStart, skipEnd)
  const tol2 = tolerance * tolerance
  if (error <= tol2) return { bez, ok: true, split }
  if (error <= tol2 * 4) {
    for (let it = 0; it < 4; it++) {
      u = u.map((ui, i) => newton(bez, pts[i], ui, cubes[2 * i], cubes[2 * i + 1]))
      cubes = cubesOf(u)
      bez = generate(pts, u, cubes, t1, t2, arc)
      ;({ error, split } = maxError(pts, bez, u, cubes, skipStart, skipEnd))
      if (error <= tol2) return { bez, ok: true, split }
    }
  }
  return { bez, ok: false, split }
}

/**
 * Schneider's recursive fit (one cubic, or split at the worst point and
 * recurse), then neighbours joined back where one cubic does for both.
 * Splitting at the worst point is greedy from the top: it often cuts a stretch
 * in two where a cut a little further along would have left one piece, and
 * each needless cut is a node on a smooth curve. So after splitting, each pair
 * of neighbours is tried as one cubic, under the same tolerance and the same
 * quarter-turn limit, and joined when it fits.
 */
export function fitRun(pts: Pt[], t1: Pt, t2: Pt, tolerance: number, depth = 0, skipStart = 0, skipEnd = 0, settling: false | { start: boolean; end: boolean } = false): Cubic[] {
  const pieces = splitRun(pts, 0, pts.length - 1, t1, t2, tolerance, depth, skipStart, skipEnd)
  const last = pts.length - 1
  for (let i = 0; i < pieces.length - 1; ) {
    const p = pieces[i]
    const q = pieces[i + 1]
    const n = q.b - p.a + 1
    const joined = n >= 4 && sweepOf(p.t1, q.t2) <= MAX_SWEEP ? fitOne(pts.slice(p.a, q.b + 1), p.t1, q.t2, tolerance, p.a === 0 ? skipStart : 0, q.b === last ? skipEnd : 0) : null
    if (joined?.ok) {
      pieces.splice(i, 2, { a: p.a, b: q.b, t1: p.t1, t2: q.t2, bez: joined.bez })
      // The piece before may now join this longer one.
      if (i > 0) i--
    } else i++
  }
  if (settling) settle(pts, pieces, settling.start, settling.end)
  return arcs(pts, pieces, tolerance, skipStart, skipEnd).map((p) => p.bez)
}

/** How far across its curve a node is tried (px) and how far its direction is turned (degrees), coarse to fine. */
export const SETTLE_STEPS: readonly (readonly [number, number])[] = [
  [0.3, 6],
  [0.1, 2],
  [0.04, 0.8],
]
/** A node settles at most this far (px) from where the split put it, and its direction this far (degrees) from the one it was given. */
export const SETTLE_REACH = 0.75
export const SETTLE_TURN = 20
/** Times one node may move at one step size before the next node has its turn. */
export const SETTLE_TRIES = 6

/** One piece of a run as `settle` weighs it: its points, where each lies along its cubic, and how well the cubic fits. */
export type Settled = { x: Float64Array; y: Float64Array; u: Float64Array; arc: number; bez: Cubic; sse: number; max: number }

/**
 * The nodes between a run's cubics, settled where the curves fit best. The
 * split puts each node on the point that was worst and gives it the direction
 * of the chord three points either side; both are guesses, and each cubic then
 * had only its two handle lengths to make up for them, which left it up to the
 * whole tolerance off the outline. Here each node in turn is tried a little to
 * either side across the curve, and turned a little either way, and keeps
 * whatever lowers the squared distance of its two cubics from their points,
 * as long as neither ends up further off at its worst point than the worse of
 * the two already was. A run's own end is turned the same way where it is
 * free to (`freeStart`, `freeEnd`: a corner or a junction, not the seam of a
 * smooth loop or the end of a straight). Only for chains placed between
 * pixels (`fine`): on the pixel grid the points are half a pixel of staircase
 * either way, and a hairline's two sides, settled apart, pinched it in two.
 * Same nodes, nearer the outline: on PerfectVector's benchmark the matching
 * pixels went from 98.44% to 98.56%, with 19 fewer anchors.
 */
export function settle(pts: Pt[], pieces: Piece[], freeStart: boolean, freeEnd: boolean) {
  if (pieces.length < 2 && !freeStart && !freeEnd) return
  const cur = pieces.map((p) => {
    const n = p.b - p.a + 1
    const x = new Float64Array(n)
    const y = new Float64Array(n)
    const u = new Float64Array(n)
    let arc = 0
    for (let i = 0; i < n; i++) {
      x[i] = pts[p.a + i].x
      y[i] = pts[p.a + i].y
      if (i) arc += hypot2(x[i] - x[i - 1], y[i] - y[i - 1])
      u[i] = arc
    }
    if (arc) for (let i = 0; i < n; i++) u[i] /= arc
    return settled({ x, y, u, arc, bez: p.bez, sse: 0, max: 0 }, p.bez[0], p.bez[3], p.t1, p.t2)
  })
  // Where each node and each direction started, to hold them within reach.
  const home = pieces.map((p) => p.bez[3])
  const homeStart = pieces.map((p) => p.t1)
  const homeEnd = pieces.map((p) => p.t2)
  const least = Math.cos((SETTLE_TURN * Math.PI) / 180)
  for (const [step, turn] of SETTLE_STEPS) {
    for (let k = 0; k < pieces.length - 1; k++) {
      const p = pieces[k]
      const q = pieces[k + 1]
      for (let tries = 0; tries < SETTLE_TRIES; tries++) {
        const at = p.bez[3]
        const t = q.t1
        const limit = Math.max(cur[k].max, cur[k + 1].max)
        let best: { t: Pt; fp: Settled; fq: Settled } | null = null
        let sse = cur[k].sse + cur[k + 1].sse - 1e-9
        for (const [move, angle] of [[step, 0], [-step, 0], [0, turn], [0, -turn]] as const) {
          const at2 = move ? { x: at.x - t.y * move, y: at.y + t.x * move } : at
          const t2 = angle ? turned(t, angle) : t
          if (move ? dist(at2, home[k]) > SETTLE_REACH : dot(t2, homeStart[k + 1]) < least) continue
          const fp = settled(cur[k], p.bez[0], at2, p.t1, mul(t2, -1))
          if (fp.max > limit || fp.sse >= sse) continue
          const fq = settled(cur[k + 1], at2, q.bez[3], t2, q.t2)
          if (fq.max > limit || fp.sse + fq.sse >= sse) continue
          sse = fp.sse + fq.sse
          best = { t: t2, fp, fq }
        }
        if (!best) break
        p.t2 = mul(best.t, -1)
        q.t1 = best.t
        p.bez = best.fp.bez
        q.bez = best.fq.bez
        cur[k] = best.fp
        cur[k + 1] = best.fq
      }
    }
    for (const end of [0, 1] as const) {
      if (!(end ? freeEnd : freeStart)) continue
      const k = end ? pieces.length - 1 : 0
      const p = pieces[k]
      for (let tries = 0; tries < SETTLE_TRIES; tries++) {
        let best: { t: Pt; f: Settled } | null = null
        let sse = cur[k].sse - 1e-9
        const limit = cur[k].max
        for (const angle of [turn, -turn]) {
          const t = turned(end ? p.t2 : p.t1, angle)
          if (dot(t, end ? homeEnd[k] : homeStart[k]) < least) continue
          const f = end ? settled(cur[k], p.bez[0], p.bez[3], p.t1, t) : settled(cur[k], p.bez[0], p.bez[3], t, p.t2)
          if (f.max > limit || f.sse >= sse) continue
          sse = f.sse
          best = { t, f }
        }
        if (!best) break
        if (end) p.t2 = best.t
        else p.t1 = best.t
        p.bez = best.f.bez
        cur[k] = best.f
      }
    }
  }
}

export function turned(t: Pt, degrees: number): Pt {
  const r = (degrees * Math.PI) / 180
  const c = Math.cos(r)
  const k = Math.sin(r)
  return { x: t.x * c - t.y * k, y: t.x * k + t.y * c }
}

/**
 * A piece's cubic from `p0` to `p3` along the unit directions `t1` and `t2`,
 * starting from where its points lay along the cubic it had (`from`): the
 * least-squares handle lengths as `generate` finds them, one Newton step for
 * each point, and how far the points then are. Without objects: it runs a
 * dozen times for every node.
 */
export function settled(from: Settled, p0: Pt, p3: Pt, t1: Pt, t2: Pt): Settled {
  const { x, y, arc } = from
  const n = x.length
  const tt = t1.x * t2.x + t1.y * t2.y
  let c00 = 0
  let c01 = 0
  let c11 = 0
  let x0 = 0
  let x1 = 0
  for (let i = 1; i < n - 1; i++) {
    const v = from.u[i]
    const w = 1 - v
    const b1 = 3 * v * w * w
    const b2 = 3 * v * v * w
    const near = w * w * w + b1
    const far = 1 - near
    const dx = x[i] - (p0.x * near + p3.x * far)
    const dy = y[i] - (p0.y * near + p3.y * far)
    c00 += b1 * b1
    c01 += b1 * b2 * tt
    c11 += b2 * b2
    x0 += b1 * (t1.x * dx + t1.y * dy)
    x1 += b2 * (t2.x * dx + t2.y * dy)
  }
  const det = c00 * c11 - c01 * c01
  let alpha1 = Math.abs(det) > 1e-12 ? (x0 * c11 - x1 * c01) / det : 0
  let alpha2 = Math.abs(det) > 1e-12 ? (c00 * x1 - c01 * x0) / det : 0
  const seg = hypot2(p3.x - p0.x, p3.y - p0.y)
  // The same guard as `generate`: no backwards, vanishing or overlong handles.
  if (alpha1 < 1e-6 * seg || alpha2 < 1e-6 * seg || alpha1 > arc || alpha2 > arc) alpha1 = alpha2 = seg / 3
  const ax = p0.x
  const ay = p0.y
  const bx = p0.x + t1.x * alpha1
  const by = p0.y + t1.y * alpha1
  const cx = p3.x + t2.x * alpha2
  const cy = p3.y + t2.y * alpha2
  const dx = p3.x
  const dy = p3.y
  const u = new Float64Array(n)
  u[n - 1] = 1
  let sse = 0
  let max = 0
  for (let i = 1; i < n - 1; i++) {
    let v = from.u[i]
    let w = 1 - v
    // One Newton step towards the nearest point of the cubic.
    const qx = w * w * w * ax + 3 * v * w * w * bx + 3 * v * v * w * cx + v * v * v * dx - x[i]
    const qy = w * w * w * ay + 3 * v * w * w * by + 3 * v * v * w * cy + v * v * v * dy - y[i]
    const q1x = 3 * (w * w * (bx - ax) + 2 * v * w * (cx - bx) + v * v * (dx - cx))
    const q1y = 3 * (w * w * (by - ay) + 2 * v * w * (cy - by) + v * v * (dy - cy))
    const q2x = 6 * (w * (cx - 2 * bx + ax) + v * (dx - 2 * cx + bx))
    const q2y = 6 * (w * (cy - 2 * by + ay) + v * (dy - 2 * cy + by))
    const den = q1x * q1x + q1y * q1y + qx * q2x + qy * q2y
    if (Math.abs(den) >= 1e-12) v = Math.min(1, Math.max(0, v - (qx * q1x + qy * q1y) / den))
    u[i] = v
    w = 1 - v
    const ex = w * w * w * ax + 3 * v * w * w * bx + 3 * v * v * w * cx + v * v * v * dx - x[i]
    const ey = w * w * w * ay + 3 * v * w * w * by + 3 * v * v * w * cy + v * v * v * dy - y[i]
    const e = ex * ex + ey * ey
    sse += e
    if (e > max) max = e
  }
  return { x, y, u, arc, bez: [p0, { x: bx, y: by }, { x: cx, y: cy }, p3], sse, max }
}

/** An arc's ends may leave the directions its neighbours were fitted with by this much (degrees): too little to see. */
export const ARC_KINK = 2
/** Gentler bends than this (degrees) are left as the curves they were. */
export const ARC_MIN = 15
/** One arc is tried over at most this many pieces, and turns at most this far (degrees). */
export const ARC_PIECES = 8
export const ARC_MAX = 300

/**
 * Round stretches drawn as true arcs. Wherever a circle's arc from one node to
 * a later one stays within tolerance of the outline and leaves and arrives
 * along the directions the curves either side were fitted with (within
 * ARC_KINK), the pieces between become that arc: one cubic per quarter turn,
 * each the standard cubic for a circular arc (handles 4/3 tan(a/4) r long,
 * off a true circle by under 0.03% of its radius), which SVG writers can save
 * as an `A`. Never more pieces than there were.
 */
export function arcs(pts: Pt[], pieces: Piece[], tolerance: number, skipStart: number, skipEnd: number): Piece[] {
  const last = pts.length - 1
  const out: Piece[] = []
  for (let i = 0; i < pieces.length; ) {
    let done = false
    for (let q = Math.min(pieces.length - 1, i + ARC_PIECES - 1); q >= i && !done; q--) {
      const a = pieces[i].a
      const b = pieces[q].b
      const from = a === 0 ? Math.max(1, Math.min(skipStart, (b - a) >> 2)) : 1
      const to = b - a - (b === last ? Math.min(skipEnd, (b - a) >> 2) : 0)
      // A run's own ends are corners or junctions (the ends the fit forgives a few px at): nothing smooth to keep there.
      const arc = arcOver(pts, a, b, pieces[i].t1, pieces[q].t2, tolerance, from, to, a === 0 && skipStart > 0, b === last && skipEnd > 0)
      if (!arc || arc.length > q - i + 1) continue
      for (const bez of arc) out.push({ a, b, t1: pieces[i].t1, t2: pieces[q].t2, bez })
      i = q + 1
      done = true
    }
    if (!done) out.push(pieces[i++])
  }
  return out
}

/** The circular arc from `pts[a]` to `pts[b]` as cubics, if one follows the points between (`from` to `to`, counted from `a`) and the end directions. */
export function arcOver(pts: Pt[], a: number, b: number, t1: Pt, t2: Pt, tolerance: number, from: number, to: number, freeStart: boolean, freeEnd: boolean): Cubic[] | null {
  const p0 = pts[a]
  const p3 = pts[b]
  const h = dist(p0, p3) / 2
  if (h < 1e-6 || b - a < 3) return null
  const m = mul(add(p0, p3), 0.5)
  const u = norm(sub(p3, p0))
  const nrm = { x: -u.y, y: u.x }
  // An arc through both ends is set by one number, its bulge: how far its middle stands off the chord, as a share of half the chord.
  const circle = (bulge: number) => {
    const g = bulge * h
    return { c: add(m, mul(nrm, (g * g - h * h) / (2 * g))), r: (h * h + g * g) / (2 * Math.abs(g)) }
  }
  const error = (bulge: number) => {
    const { c, r } = circle(bulge)
    let e = 0
    for (let k = a + from; k < a + to; k++) e = Math.max(e, Math.abs(dist(pts[k], c) - r))
    return e
  }
  // The bulge that leaves along t1, the one that arrives against t2, and between them the one closest to the points.
  const bulgeOf = (t: Pt, side: number) => Math.tan(Math.atan2(side * (u.x * t.y - u.y * t.x), dot(u, t)) / 2)
  const b1 = bulgeOf(t1, 1)
  const b2 = bulgeOf(mul(t2, -1), -1)
  if (b1 * b2 <= 0) return null
  // An arc leaves at 2·atan(bulge) off the chord and arrives at the same, so with both ends held within ARC_KINK
  // of their directions, those directions lie within 2 × ARC_KINK of each other. Further apart (most tries), no
  // bulge would pass that test below, so none is searched for (half a degree spare, for rounding).
  if (!freeStart && !freeEnd && 2 * Math.abs(Math.atan(b1) - Math.atan(b2)) > ((2 * ARC_KINK + 0.5) * Math.PI) / 180) return null
  // A free end's direction is only measured roughly, so the search reaches a little past it.
  let lo = Math.min(b1, b2) * (freeStart || freeEnd ? 0.75 : 1)
  let hi = Math.max(b1, b2) * (freeStart || freeEnd ? 1.33 : 1)
  for (let it = 0; it < 12; it++) {
    const x1 = lo + (hi - lo) / 3
    const x2 = hi - (hi - lo) / 3
    if (error(x1) < error(x2)) hi = x2
    else lo = x1
  }
  const bulge = (lo + hi) / 2
  const sweep = (4 * Math.atan(Math.abs(bulge)) * 180) / Math.PI
  if (sweep < ARC_MIN || sweep > ARC_MAX || error(bulge) > tolerance) return null
  const half = 2 * Math.atan(bulge)
  const turned = (v: Pt, by: number): Pt => ({ x: v.x * Math.cos(by) - v.y * Math.sin(by), y: v.x * Math.sin(by) + v.y * Math.cos(by) })
  const ta = turned(u, half)
  const tb = turned(u, -half)
  const off = (p: Pt, q: Pt) => (Math.acos(Math.max(-1, Math.min(1, dot(p, q)))) * 180) / Math.PI
  if ((!freeStart && off(ta, t1) > ARC_KINK) || (!freeEnd && off(tb, mul(t2, -1)) > ARC_KINK)) return null
  const { c, r } = circle(bulge)
  const parts = Math.ceil(sweep / MAX_SWEEP - 1e-9)
  const step = (-2 * half) / parts
  const k = (4 / 3) * Math.tan(Math.abs(step) / 4) * r
  const out: Cubic[] = []
  for (let j = 0; j < parts; j++) {
    const s = j === 0 ? p0 : add(c, turned(sub(p0, c), step * j))
    const e = j === parts - 1 ? p3 : add(c, turned(sub(p0, c), step * (j + 1)))
    out.push([s, add(s, mul(turned(ta, step * j), k)), sub(e, mul(turned(ta, step * (j + 1)), k)), e])
  }
  return out
}

/** `fitRun`'s splitting, over points `a` to `b` of `all`. */
export function splitRun(all: Pt[], a: number, b: number, t1: Pt, t2: Pt, tolerance: number, depth: number, skipStart: number, skipEnd: number): Piece[] {
  const pts = a === 0 && b === all.length - 1 ? all : all.slice(a, b + 1)
  const n = pts.length
  if (n === 2) {
    const d = dist(pts[0], pts[1]) / 3
    return [{ a, b, t1, t2, bez: [pts[0], add(pts[0], mul(t1, d)), add(pts[1], mul(t2, d)), pts[1]] }]
  }
  // One cubic per quarter turn at most, the way circles are drawn by hand: a
  // single cubic across half a circle can stay within tolerance and still look
  // squashed.
  // (Not for bends under 2 × MIN_GAP across: splitting those only stacks nodes.)
  if (sweepOf(t1, t2) > MAX_SWEEP && n >= 8 && depth <= 12 && dist(pts[0], pts[n - 1]) >= 2 * MIN_GAP) {
    const mid = Math.floor(n / 2)
    const span = Math.min(3, mid, n - 1 - mid)
    const tm = norm(sub(pts[mid - span], pts[mid + span]))
    return [...splitRun(all, a, a + mid, t1, tm, tolerance, depth + 1, skipStart, 0), ...splitRun(all, a + mid, b, mul(tm, -1), t2, tolerance, depth + 1, 0, skipEnd)]
  }
  const one = fitOne(pts, t1, t2, tolerance, skipStart, skipEnd)
  if (one.ok || depth > 12 || n < 4) return [{ a, b, t1, t2, bez: one.bez }]
  const split = Math.min(n - 2, Math.max(1, one.split))
  // The tangent where two curves meet, from a few points either side: one
  // point either side is too noisy and leaves a visible kink or hook.
  const span = Math.min(3, split, n - 1 - split)
  const tc = norm(sub(pts[split - span], pts[split + span]))
  return [...splitRun(all, a, a + split, t1, tc, tolerance, depth + 1, skipStart, 0), ...splitRun(all, a + split, b, mul(tc, -1), t2, tolerance, depth + 1, 0, skipEnd)]
}

/** Each point's share of the way along the run, and the run's length. */
export function chordParams(pts: Pt[]) {
  const u = [0]
  for (let i = 1; i < pts.length; i++) u.push(u[i - 1] + dist(pts[i], pts[i - 1]))
  const arc = u[u.length - 1]
  return { u: u.map((x) => x / (arc || 1)), arc }
}

/** (1 - t)³ and t³ for each parameter, in pairs: the slow part of a point on a cubic, and a fit asks for each three times over. */
export function cubesOf(u: number[]): Float64Array {
  const out = new Float64Array(2 * u.length)
  for (let i = 0; i < u.length; i++) (out[2 * i] = (1 - u[i]) ** 3), (out[2 * i + 1] = u[i] ** 3)
  return out
}
/** Least-squares handle lengths along the given tangents (Schneider's GenerateBezier); `arc` is the run's length. */
export function generate(pts: Pt[], u: number[], cubes: Float64Array, t1: Pt, t2: Pt, arc: number): Cubic {
  const p0 = pts[0]
  const p3 = pts[pts.length - 1]
  let c00 = 0
  let c01 = 0
  let c11 = 0
  let x0 = 0
  let x1 = 0
  for (let i = 0; i < pts.length; i++) {
    const t = u[i]
    const k1 = 3 * t * (1 - t) ** 2
    const k2 = 3 * t * t * (1 - t)
    const a1 = mul(t1, k1)
    const a2 = mul(t2, k2)
    c00 += dot(a1, a1)
    c01 += dot(a1, a2)
    c11 += dot(a2, a2)
    const tmp = sub(pts[i], add(mul(p0, cubes[2 * i] + k1), mul(p3, k2 + cubes[2 * i + 1])))
    x0 += dot(a1, tmp)
    x1 += dot(a2, tmp)
  }
  const det = c00 * c11 - c01 * c01
  let alpha1 = Math.abs(det) > 1e-12 ? (x0 * c11 - x1 * c01) / det : 0
  let alpha2 = Math.abs(det) > 1e-12 ? (c00 * x1 - c01 * x0) / det : 0
  const seg = dist(p0, p3)
  // Handles longer than the run itself overshoot it: on a thin letter stem a
  // least-squares fit put one 100 px out, and the stem grew a 40 px spike.
  // Degenerate, backwards or overlong handles: fall back to a third of the chord.
  if (alpha1 < 1e-6 * seg || alpha2 < 1e-6 * seg || alpha1 > arc || alpha2 > arc) alpha1 = alpha2 = seg / 3
  return [p0, add(p0, mul(t1, alpha1)), add(p3, mul(t2, alpha2)), p3]
}

/** Worst squared distance, ignoring `skipStart` / `skipEnd` points at the ends. */
export function maxError(pts: Pt[], b: Cubic, u: number[], cubes: Float64Array, skipStart = 0, skipEnd = 0) {
  let error = 0
  let split = Math.floor(pts.length / 2)
  const from = Math.max(1, Math.min(skipStart, Math.floor(pts.length / 4)))
  const to = pts.length - 1 - Math.min(skipEnd, Math.floor(pts.length / 4))
  for (let i = from; i < Math.max(from, to); i++) {
    const p = pointAt(b, u[i], cubes[2 * i], cubes[2 * i + 1])
    const e = (p.x - pts[i].x) ** 2 + (p.y - pts[i].y) ** 2
    if (e >= error) {
      error = e
      split = i
    }
  }
  return { error, split }
}

/** One Newton–Raphson step towards the parameter of the point on `b` nearest `p`. */
export function newton(b: Cubic, p: Pt, u: number, first: number, last: number) {
  const d1: Pt[] = [mul(sub(b[1], b[0]), 3), mul(sub(b[2], b[1]), 3), mul(sub(b[3], b[2]), 3)]
  const d2: Pt[] = [mul(sub(d1[1], d1[0]), 2), mul(sub(d1[2], d1[1]), 2)]
  const q = pointAt(b, u, first, last)
  const q1 = add(add(mul(d1[0], (1 - u) ** 2), mul(d1[1], 2 * u * (1 - u))), mul(d1[2], u * u))
  const q2 = add(mul(d2[0], 1 - u), mul(d2[1], u))
  const num = dot(sub(q, p), q1)
  const den = dot(q1, q1) + dot(sub(q, p), q2)
  if (Math.abs(den) < 1e-12) return u
  return Math.min(1, Math.max(0, u - num / den))
}
