/**
 * Curve fitting: turn a pixel outline into the fewest straight lines and
 * curves that follow it, with sharp corners kept sharp.
 *
 * Input is a chain of points about one pixel apart: either an open run
 * between two fixed ends (a boundary between two colours, ending where a third
 * colour meets it) or a closed loop. The steps follow Potrace and Illustrator's
 * Image Trace in spirit:
 *
 *  1. Find the corners. A corner is two straight sides meeting at a point:
 *     fit a line to each side (3–9 px out, past the anti-aliased rounding)
 *     and require both to be straight, to turn by more than `cornerAngle`,
 *     and to meet close to the outline (implied rounding ≤ 1.5 px). That keeps
 *     curves, small circles and a stroke's 4 px round end from reading as
 *     corners, and puts each corner where its sides actually meet.
 *  2. Smooth the pixel staircase between corners, never across one: fully
 *     for deciding what is straight, and only as much as the local curvature
 *     allows for fitting curves, so tight bends keep their shape.
 *  3. Fit each run between corners: one straight line if every point is
 *     within 1.5× tolerance of it (straight edges are favoured). Otherwise
 *     find the straight stretches inside it, make those lines, and fit cubic
 *     Béziers between them by least squares (Schneider, "An Algorithm for
 *     Automatically Fitting Digitized Curves", Graphics Gems, 1990), joining
 *     the lines smoothly and turning at most ~90° per curve, as circles are
 *     drawn by hand. Curves that came out flat are written as lines.
 *  4. Snap lines within 1° of horizontal, vertical or 45° to exactly that.
 *
 * Everything is in trace pixels, so a tolerance means the same at any size.
 * Measurements live open-chain-aware: near an open chain's ends, neighbourhoods
 * are clamped to the chain, so the result depends only on the chain's own
 * points. That is what lets two shapes share one fitted edge exactly.
 *
 * Step 1 is in fitCorners.ts, step 3's curve fitting in fitCurves.ts, small polygons in
 * fitPolygon.ts, and what they share in cubic.ts; this file chains them.
 */
import type { Pt } from './path'
import { apartFrom, fitShape } from './shapes'
import { pushAll } from './bulk'
import { fitBetween, fitMixed, straights } from './fitCurves'
import { along, CREST_APART, CREST_DEEP, CREST_GAP, CREST_TURN, findCorners, intersect, MIN_GAP, POINT_REACH, POINT_TURN, STUB, TIP_GAP, TIP_REACH, TIP_TURN, turn } from './fitCorners'
import { grownBy, smallPolygon } from './fitPolygon'
import { add, type Cubic, dense, dist, dot, isFlat, line, loopArea, mul, norm, pointAt, resample, sub } from './cubic'

export { isFlat, line, pointAt, type Cubic } from './cubic'

export type FitOptions = {
  /** Max distance in pixels between the outline and the fitted path. */
  tolerance: number
  /** Turns sharper than this (degrees from straight) are corners. */
  cornerAngle: number
  /** Half-window in px of the smoothing over the pixel staircase (default 12). */
  smoothing?: number
  /**
   * Draw a closed outline that is a circle, an ellipse, a (rounded) rectangle
   * or a regular polygon as that exact shape (see shapes.ts). Default false.
   */
  shapes?: boolean
  /** Whether a small closed loop is tried as a polygon. Default true; false for a line's middle, which is no outline. */
  polygons?: boolean
  /**
   * Make lines within 1° of horizontal, vertical or 45° exactly that (see
   * `snapLines`). Default true; exact shapes are never snapped.
   */
  snap?: boolean
  /**
   * How rounded (px) a bend may be and still be drawn as a sharp corner where its sides meet (default 1.5).
   * At 0 a corner goes no further than 3 px from the outline's pixels, so it can't reach into a neighbor (#375).
   */
  maxRounding?: number
  /** The outline was read from an image saved with loss (a JPEG), whose blur rounds a small bar's corners. */
  lossy?: boolean
  /** The pixels a taper was followed through to its point (tapers.ts): a corner there is held to them. */
  tips?: Pt[]
  /** Stacked shapes (Poster): outlines of the bands a shaded picture was cut into, whose wobble is noise and not a scalloped edge. */
  stacked?: boolean
  /** False to leave out the corners a JPEG's points get where the outline doubles back (the fit's own retry). */
  points?: boolean
}

/** A point this far (px) from the wide average of the outline round it is on a ripple, not on noise. */
const RIPPLE = 0.7
const SMOOTH = 12 // default half-window, in px, of the smoothing over the pixel staircase

/**
 * Fit a chain. Open: from points[0] to the last point, which stay fixed.
 * Closed: points[0] is not repeated at the end; the result is a loop that starts
 * at a corner if there is one. `fine`, if given, is the same chain placed more
 * exactly (between pixels) and is what gets fitted, exact shapes included;
 * `points` stays the pixel outline that the area check measures.
 */
export function fitChain(points: Pt[], closed: boolean, o: FitOptions, fine?: Pt[]): Cubic[] {
  const out = fitOnce(points, closed, o, false, fine)
  if (!closed || !out.length) return out
  // A small loop's sides are shorter than the corner test's reach, so a key cap or a chip's
  // corners go unmeasured and it came out a rounded blob. Try it as a polygon too.
  if (o.cornerAngle < 180 && o.polygons !== false && !shapes.has(out)) {
    const poly = smallPolygon(fine ?? points, out, o.cornerAngle, o.lossy, grownBy((o as { scale?: number }).scale))
    if (poly) return poly
  }
  // A thin closed shape can collapse: the ends of a 3 px stem (an i, a dash)
  // are too narrow to measure as corners, so its two long sides were fitted
  // between the same two nodes, as one line, and the shape had no area at
  // all. Then fit it as a smooth loop, and failing that keep its pixel outline.
  const want = Math.abs(loopArea(points))
  if (Math.abs(loopArea(sampled(out))) >= want / 2) return out
  const loop = fitOnce(points, closed, o, true, fine)
  if (loop.length && Math.abs(loopArea(sampled(loop))) >= want / 2) return loop
  return polygon(turns(points), true)
}

/** Fits that are an exact shape (a circle, a rectangle, a regular polygon): left as they are. */
const shapes = new WeakSet<Cubic[]>()
const fitted = (cubics: Cubic[]) => (shapes.add(cubics), cubics)

/** A shape within the loose limits is kept if it's off the region by no more than this share of the free fit's area apart. */
const LOOSE_WINS = 0.9

/** A fitted loop as points, four along each cubic. */
const sampled = (cubics: Cubic[]) => cubics.flatMap((c) => [0, 0.25, 0.5, 0.75].map((t) => pointAt(c, t)))

/** The points of a closed outline where it changes direction. */
function turns(pts: Pt[]) {
  const n = pts.length
  const dir = (a: Pt, b: Pt) => Math.atan2(b.y - a.y, b.x - a.x)
  const out = pts.filter((p, i) => Math.abs(dir(pts[(i - 1 + n) % n], p) - dir(p, pts[(i + 1) % n])) > 1e-9)
  return out.length >= 3 ? out : pts
}

function fitOnce(points: Pt[], closed: boolean, o: FitOptions, smoothLoop: boolean, fine?: Pt[]): Cubic[] {
  const pts = resample(fine ?? points, closed)
  const n = pts.length
  if (n < 2) return []
  if (!closed && n === 2) return [line(pts[0], pts[1])]

  // An open chain's ends are junctions, already nodes: a corner within
  // MIN_GAP px of one would only add a stub segment beside it.
  const corners = smoothLoop ? [] : findCorners(pts, closed, o.cornerAngle, o.maxRounding, o.tips).filter((c) => closed || (dist(c.at, pts[0]) >= MIN_GAP && dist(c.at, pts[n - 1]) >= MIN_GAP))

  // A shape's tip a few px from a junction (a facet between two thin lines that meet just past it): too near the
  // chain's end to measure as a corner, so the chain turned back on itself inside one run, and the fit cut straight
  // across the tip. Where placed points turn back that sharply near an end, that point is a corner.
  if (!closed && fine && !smoothLoop) {
    for (const end of [0, n - 1]) {
      let best = -1
      let most = TIP_TURN
      for (let i = 1; i < n - 1; i++) {
        const gap = dist(pts[i], pts[end])
        if (Math.abs(i - end) > 2 * MIN_GAP || gap < TIP_GAP) continue
        const t = turn(pts, false, i, TIP_REACH)
        if (t !== null && t > most) (most = t), (best = i)
      }
      if (best >= 0 && !corners.some((c) => Math.abs(c.index - best) <= 2 * TIP_REACH)) corners.push({ index: best, at: pts[best] })
    }
    corners.sort((a, b) => a.index - b.index)
  }
  // A point: where the outline runs out along a taper and straight back (a whisker's tip, a fang's), it turns
  // right round within a few px. Too tight to measure as two straight sides meeting, it was fitted as one smooth
  // run, and the point came out as a round knob. The sharpest sample of such a turn is a corner.
  let pointed = false
  if (!smoothLoop && o.lossy && o.points !== false) {
    const sharp: number[] = []
    for (let i = closed ? 0 : 1; i < n - (closed ? 0 : 1); i++) {
      const t = turn(pts, closed, i, POINT_REACH) ?? 0
      sharp.push(t >= POINT_TURN ? t : 0)
    }
    const off = closed ? 0 : 1
    for (let q = 0; q < sharp.length; q++) {
      if (!sharp[q]) continue
      // The run of sharp samples round the point: its middle is the tip.
      let e = q
      while (e + 1 < sharp.length && sharp[e + 1]) e++
      const i = off + ((q + e) >> 1)
      q = e
      if (!closed && (dist(pts[i], pts[0]) < MIN_GAP || dist(pts[i], pts[n - 1]) < MIN_GAP)) continue
      const near = corners.findIndex((c) => Math.min(Math.abs(c.index - i), closed ? n - Math.abs(c.index - i) : Infinity) <= 2 * POINT_REACH)
      if (near >= 0 || corners.some((c) => dist(c.at, pts[i]) < MIN_GAP)) continue
      corners.push({ index: i, at: pts[i] })
      pointed = true
    }
    corners.sort((a, b) => a.index - b.index)
  }
  // A row of crests: where the outline turns sharply one way, the other and back every few px (teeth, a saw
  // edge), each crest bends within a pixel or two, tighter than the pixels can show a curve. Fitted smooth, the
  // row is a soft wave; each crest is a corner.
  if (!smoothLoop && o.lossy && o.points !== false && !o.stacked) {
    const least = Math.max(o.cornerAngle, CREST_TURN)
    const crests: { i: number; side: number }[] = []
    for (let i = closed ? 0 : 1; i < n - (closed ? 0 : 1); i++) {
      if ((turn(pts, closed, i, POINT_REACH) ?? 0) < least) continue
      // The run of sharp samples round the crest: its middle is the crest.
      let e = i
      while (e + 1 < n - (closed ? 0 : 1) && (turn(pts, closed, e + 1, POINT_REACH) ?? 0) >= least) e++
      const at = (i + e) >> 1
      i = e
      const before = along(pts, closed, at, -POINT_REACH)
      const after = along(pts, closed, at, POINT_REACH)
      if (!before || !after) continue
      const u = sub(pts[at], before)
      const v = sub(after, pts[at])
      crests.push({ i: at, side: Math.sign(u.x * v.y - u.y * v.x) })
    }
    // Kept where three in a row alternate, each within CREST_APART px of the next, the middle one standing
    // CREST_DEEP px off the line through the other two: a wobble along a noisy edge turns as sharply, a pixel deep.
    const next = (a: number, b: number) => crests[a].side === -crests[b].side && dist(pts[crests[a].i], pts[crests[b].i]) <= CREST_APART
    const three = (a: number) => {
      if (a < 0 || a + 2 >= crests.length || !next(a, a + 1) || !next(a + 1, a + 2)) return false
      const p = pts[crests[a].i]
      const along = norm(sub(pts[crests[a + 2].i], p))
      const out = sub(pts[crests[a + 1].i], p)
      return Math.abs(along.x * out.y - along.y * out.x) >= CREST_DEEP
    }
    for (let q = 0; q < crests.length; q++) {
      const row = three(q - 2) || three(q - 1) || three(q)
      if (!row) continue
      const i = crests[q].i
      // The last tooth of a row ends at a junction (the next shape's corner), nearer than two nodes otherwise sit:
      // left out, its tip is rounded off into the junction.
      if (!closed && (dist(pts[i], pts[0]) < CREST_GAP || dist(pts[i], pts[n - 1]) < CREST_GAP)) continue
      if (corners.some((c) => Math.min(Math.abs(c.index - i), closed ? n - Math.abs(c.index - i) : Infinity) <= POINT_REACH || dist(c.at, pts[i]) < CREST_GAP)) continue
      corners.push({ index: i, at: pts[i] })
    }
    corners.sort((a, b) => a.index - b.index)
  }
  if (closed && o.shapes) {
    const at = corners.map((c) => c.at)
    const shape = fitShape(fine ?? points, at)
    if (shape) return fitted(shape.cubics)
    // Near enough to a shape to be worth drawing both (#147): keep the shape if it covers the region as well as the free fit does.
    const loose = fitShape(fine ?? points, at, 'loose')
    if (loose) {
      const free = fitOnce(points, closed, { ...o, shapes: false }, smoothLoop, fine)
      const apart = apartFrom(fine ?? points)
      return apart(dense(loose.cubics)) <= LOOSE_WINS * apart(dense(free)) ? fitted(loose.cubics) : free
    }
  }

  if (closed && corners.length === 0) {
    // A smooth loop (a circle, a blob): fit it from an arbitrary start, with
    // the same tangent leaving and arriving so the seam is invisible.
    if (n < 4) return polygon(pts, true)
    let smoothed = smooth([...pts, pts[0]], true, o.smoothing ?? SMOOTH, !o.stacked)
    // If it has straight stretches, start the loop where one begins, so the
    // seam is a natural node instead of a stub a pixel or two beside one.
    const first = straights(smoothed.true, smoothed.radius, o.tolerance)[0]
    if (first && first[0] > 0 && first[0] < n) {
      const k = first[0]
      const turned = [...pts.slice(k), ...pts.slice(0, k)]
      smoothed = smooth([...turned, turned[0]], true, o.smoothing ?? SMOOTH, !o.stacked)
    }
    const run = smoothed.true
    const t = norm(sub(run[1], run[run.length - 2]))
    const loop = flatten(fitMixed(smoothed, o.tolerance, t, mul(t, -1), 0, fine ? 'inner' : 'no'))
    return o.snap === false ? loop : snapLines(loop, true)
  }

  // Break points: the corners, plus an open chain's two fixed ends.
  const breaks = corners.map((c) => ({ index: c.index, at: c.at }))
  if (!closed) {
    if (!breaks.length || breaks[0].index !== 0) breaks.unshift({ index: 0, at: pts[0] })
    if (breaks[breaks.length - 1].index !== n - 1) breaks.push({ index: n - 1, at: pts[n - 1] })
    breaks[0].at = pts[0]
    breaks[breaks.length - 1].at = pts[n - 1]
  }

  const out: Cubic[] = []
  const segments = closed ? breaks.length : breaks.length - 1
  for (let b = 0; b < segments; b++) {
    const from = breaks[b]
    const to = breaks[(b + 1) % breaks.length]
    const run: Pt[] = []
    for (let i = from.index; ; i = (i + 1) % n) {
      run.push(pts[i])
      if (i === to.index && run.length > 1) break
    }
    run[0] = from.at
    run[run.length - 1] = to.at
    pushAll(out, fitBetween(smooth(run, false, o.smoothing ?? SMOOTH, !o.stacked), o.tolerance, !!fine))
  }
  const made = flatten(out)
  // A point that leaves a stub beside it (the fit of a short side starts with a kink) is no gain: without it.
  if (pointed && made.some((c) => dist(c[0], c[3]) < STUB)) return fitOnce(points, closed, { ...o, points: false }, smoothLoop, fine)
  return o.snap === false ? made : snapLines(made, closed)
}

/** Straight runs written as exact lines, so they serialise as L, not C. */
function flatten(cubics: Cubic[]): Cubic[] {
  return cubics.map((c) => (isFlat(c) ? line(c[0], c[3]) : c))
}

/** Lines within this many degrees of horizontal, vertical or 45° are made exactly that... */
const SNAP = 1
/** ...if they are at least this long (px)... */
const SNAP_MIN = 8
/** ...and no node moves further than this (px). */
const SNAP_MOVE = 1.5

/**
 * Make nearly horizontal, vertical and 45° lines exact. People draw those
 * with a snap, and a fit to the pixels leaves them a fraction of a degree
 * off (more after JPEG), which shows as a slant on a long edge and as nodes
 * a hair apart when the shape is edited. Each such line is turned about its
 * middle, or about an open chain's end, which stays fixed so the edge is
 * still shared exactly; consecutive lines in one direction become one line;
 * each node then moves to where its snapped lines meet, or onto its one
 * snapped line, carrying the curve handle beside it, turned with the line.
 * A needle's two sides, snapped opposite ways, are left as they were. Two lines either side
 * of a junction that both snap pass through the same point, so they are
 * collinear too.
 */
export function snapLines(cubics: Cubic[], closed: boolean): Cubic[] {
  const n = cubics.length
  if (!n) return cubics
  const nodes = closed ? n : n + 1
  const node = (k: number) => (k < n ? cubics[k][0] : cubics[n - 1][3])
  const fixed = (k: number) => !closed && (k === 0 || k === n)
  const end = (k: number) => (closed ? (k + 1) % n : k + 1)
  const prev = (k: number) => (closed ? (k - 1 + n) % n : k - 1)
  // Each line's direction as fitted, and snapped (radians), or none.
  const was = cubics.map((c) => Math.atan2(c[3].y - c[0].y, c[3].x - c[0].x))
  const angle: (number | null)[] = cubics.map((c, k) => {
    if (!isFlat(c) || dist(c[0], c[3]) < SNAP_MIN) return null
    const to = Math.round(was[k] / (Math.PI / 4)) * (Math.PI / 4)
    return Math.abs(was[k] - to) < (SNAP * Math.PI) / 180 ? to : null
  })
  // Each round drops every line that can't snap, until none is dropped.
  for (let round = 0; round <= n; round++) {
    // Runs of consecutive lines snapped the same way (a hairpin's two sides
    // point opposite ways and stay apart), each one infinite line: through
    // its fixed node if it has one, else through the mean of its nodes.
    const same = (i: number, j: number) => angle[i] !== null && angle[j] !== null && Math.cos(angle[i]! - angle[j]!) > 1 - 1e-9
    const group = new Array<number>(n).fill(-1)
    const groups: { dir: Pt; at: Pt; members: number[] }[] = []
    const drop = new Set<number>()
    for (let k = 0; k < n; k++) {
      if (angle[k] === null || group[k] >= 0) continue
      let first = k
      if (closed) for (let i = 1; i < n && same(prev(first), k) && prev(first) !== k; i++) first = prev(first)
      const members: number[] = []
      for (let j = first; members.length < n && j < n && same(j, k) && group[j] < 0; j = closed ? (j + 1) % n : j + 1) {
        group[j] = groups.length
        members.push(j)
      }
      const ends = [...new Set(members.flatMap((j) => [j, end(j)]))]
      const dir = { x: Math.cos(angle[k]!), y: Math.sin(angle[k]!) }
      const pinned = ends.filter(fixed).map(node)
      const across = (p: Pt) => p.x * -dir.y + p.y * dir.x
      if (pinned.length > 1 && Math.abs(across(pinned[0]) - across(pinned[1])) > 1e-6) members.forEach((j) => drop.add(j))
      const pts = pinned.length ? pinned : ends.map(node)
      groups.push({ dir, at: mul(pts.reduce(add, { x: 0, y: 0 }), 1 / pts.length), members })
    }
    const live = (j: number) => j >= 0 && group[j] >= 0 && !drop.has(j)
    const onto = (g: (typeof groups)[number], p: Pt) => add(g.at, mul(g.dir, dot(sub(p, g.at), g.dir)))
    const moved: Pt[] = []
    for (let k = 0; k < nodes; k++) {
      const p = node(k)
      const sides = [prev(k), k < n ? k : -1].filter(live)
      const gs = [...new Set(sides.map((j) => group[j]))].map((i) => groups[i])
      let q = p
      if (fixed(k) || !gs.length) q = p
      else if (gs.length === 1) q = onto(gs[0], p)
      else {
        const meet = intersect(gs[0].at, add(gs[0].at, gs[0].dir), gs[1].at, add(gs[1].at, gs[1].dir))
        // A needle's tip, between two sides snapped level: they can't both pass through it.
        if (!meet) for (const j of sides) groups[group[j]].members.forEach((m) => drop.add(m))
        q = meet ?? p
      }
      if (dist(p, q) > SNAP_MOVE) for (const j of sides) groups[group[j]].members.forEach((m) => drop.add(m))
      moved.push(q)
    }
    // A line whose nodes would pass each other is left as it was.
    for (let k = 0; k < n; k++) if (live(k) && dot(sub(moved[end(k) % nodes], moved[k]), sub(cubics[k][3], cubics[k][0])) <= 0) groups[group[k]].members.forEach((m) => drop.add(m))
    if (drop.size) {
      drop.forEach((j) => (angle[j] = null))
      continue
    }
    // Rebuild: snapped lines through the moved nodes, one line per run; a
    // curve keeps its shape, its handle beside a snapped line turned with it
    // so a smooth join stays smooth.
    const turned = (h: Pt, at: Pt, j: number) => {
      if (!live(j)) return sub(h, at)
      const t = angle[j]! - was[j]
      const v = sub(h, at)
      return { x: v.x * Math.cos(t) - v.y * Math.sin(t), y: v.x * Math.sin(t) + v.y * Math.cos(t) }
    }
    const out: { c: Cubic; g: number }[] = []
    for (let k = 0; k < n; k++) {
      const [p0, c1, c2, p3] = cubics[k]
      const a = moved[k]
      const b = moved[end(k) % nodes]
      if (live(k)) out.push({ c: line(a, b), g: group[k] })
      else if (isFlat(cubics[k])) out.push({ c: line(a, b), g: -1 })
      else out.push({ c: [a, add(a, turned(c1, p0, prev(k))), add(b, turned(c2, p3, end(k) < n ? end(k) : -1)), b], g: -1 })
    }
    // A closed loop starts where a run does, so no run is split at the seam.
    if (closed && out.length > 1 && out[0].g >= 0 && out[0].g === out[out.length - 1].g) {
      const k = out.findIndex((o) => o.g !== out[0].g)
      if (k > 0) pushAll(out, out.splice(0, k))
    }
    const merged: { c: Cubic; g: number }[] = []
    for (const o of out) {
      const last = merged[merged.length - 1]
      if (last && o.g >= 0 && last.g === o.g) last.c = line(last.c[0], o.c[3])
      else merged.push({ ...o })
    }
    return merged.map((o) => o.c)
  }
  return cubics
}

function polygon(pts: Pt[], closed: boolean): Cubic[] {
  const out: Cubic[] = []
  for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) out.push(line(pts[i], pts[(i + 1) % pts.length]))
  return out
}

// ---- Smoothing -----------------------------------------------------------------

/**
 * Smoothing over the pixel staircase, in two versions for two jobs:
 *
 *  - `flat`: a moving average over ±half points everywhere. It removes the
 *    staircase and JPEG ripple (colour is stored in 16 px blocks) almost
 *    completely, which is what deciding "is this run straight?" needs. It also
 *    pulls curves inwards, so it is never fitted to.
 *  - `true`: the same average, but each point's window is only as wide as the
 *    curvature around it allows. Averaging over ±h on a curve of radius ρ pulls
 *    it in by about h²/6ρ, so the window is held to √(0.9ρ) (≤ 0.15 px of
 *    shrink) and never reaches a tighter spot than its own: a long gentle arc
 *    is smoothed fully while its 4 px round end keeps its shape. This is what
 *    curves are fitted to.
 *
 * An open run keeps its ends and the window shrinks symmetrically near them,
 * so it never reaches past a corner; a loop wraps around (its last point
 * repeats its first).
 */
export type Smoothed = {
  flat: Pt[]
  true: Pt[]
  /** Tightest radius of curvature in the run, px. */
  minRadius: number
  /** Radius of curvature at each point (median-filtered), px; same indices as `true`. */
  radius: Float64Array
  /** Whether any of the run is a ripple (a scalloped edge), which its wide average shows as a straight line. */
  rippled?: boolean
}

function smooth(run: Pt[], loop: boolean, half: number, ripple = true): Smoothed {
  const n = run.length
  // A small closed outline (a dot) shrinks under a wide window, so loops get
  // at most a sixteenth of their length. An open run's ends are pinned, so it
  // can take a quarter: short boundaries between junctions (a peak meeting
  // two colours) need smoothing most, or their pixel steps become bumps.
  const h = Math.max(0, Math.min(Math.round(half), Math.floor(n / (loop ? 16 : 4))))
  if (!h || n < 4) return { flat: run, true: run, minRadius: Infinity, radius: new Float64Array(n).fill(1e9) }
  const m = loop ? n - 1 : n
  const base = run.slice(0, m)
  const at = (i: number) => base[loop ? ((i % m) + m) % m : Math.max(0, Math.min(m - 1, i))]
  const avg = (reachOf: (i: number) => number) =>
    base.map((p, i) => {
      if (!loop && (i === 0 || i === m - 1)) return p
      const reach = loop ? reachOf(i) : Math.min(reachOf(i), i, m - 1 - i)
      if (reach <= 0) return p
      let x = 0
      let y = 0
      for (let k = -reach; k <= reach; k++) {
        const q = at(i + k)
        x += q.x
        y += q.y
      }
      return { x: x / (2 * reach + 1), y: y / (2 * reach + 1) }
    })
  const flat = avg(() => h)

  // Local radius of curvature, from lightly smoothed points: the turn between
  // the chords r points either side is about r/ρ radians.
  const r = 5
  const light = avg(() => Math.min(h, 2))
  const lat = (i: number) => light[loop ? ((i % m) + m) % m : Math.max(0, Math.min(m - 1, i))]
  // Measured at two scales, keeping the larger radius. Over 5 px, half a
  // pixel of JPEG noise reads as a tight bend and makes a 270 px circle look
  // like radius 30; over 15 px the noise mostly averages out. A real tight
  // bend (a round end) is tight at both scales, so the larger one is right.
  const radiusAt = (i: number, span: number) => {
    const a = norm(sub(lat(i), lat(i - span)))
    const b = norm(sub(lat(i + span), lat(i)))
    const turn = Math.acos(Math.max(-1, Math.min(1, dot(a, b))))
    return turn > 1e-6 ? span / turn : 1e9
  }
  const raw = new Float64Array(m)
  // …but a ripple (a row of teeth, a scalloped edge) bends one way and back within the wider span, and reads
  // as straight over it. Where the outline stands RIPPLE px to one side of its own wide average, and swings half that
  // to the other side and back within the span, the near scale is right.
  const flatAt = (i: number) => flat[loop ? ((i % m) + m) % m : Math.max(0, Math.min(m - 1, i))]
  const off = new Float64Array(m)
  for (let i = 0; i < m; i++) {
    const along = norm(sub(flatAt(i + 1), flatAt(i - 1)))
    const out = sub(light[i], flat[i])
    off[i] = along.x * out.y - along.y * out.x
  }
  const ripples = (i: number) => {
    if (!ripple || Math.abs(off[i]) < RIPPLE) return false
    // Three stretches at least, to one side, the other and back: one swing each way is an S-bend or a corner.
    let runs = 0
    let last = 0
    for (let k = -3 * r; k <= 3 * r; k++) {
      const j = i + k
      if (!loop && (j < 0 || j >= m)) continue
      const o = off[((j % m) + m) % m]
      if (Math.abs(o) < RIPPLE / 2 || Math.sign(o) === last) continue
      last = Math.sign(o)
      runs++
    }
    return runs >= 3
  }
  let rippled = false
  for (let i = 0; i < m; i++) {
    const on = ripples(i)
    if (on) rippled = true
    // On a ripple a few pixels from crest to trough, even the near span reaches from one crest past the next.
    raw[i] = on ? Math.min(radiusAt(i, r), radiusAt(i, 2)) : Math.max(radiusAt(i, r), radiusAt(i, 3 * r))
  }
  // A 7-point running median: a real tight bend (a round end) spans a dozen
  // points, a pixel step's spike one or two.
  const allow = new Int32Array(m)
  const radius = new Float64Array(loop ? m + 1 : m)
  let minRadius = Infinity
  const win = new Float64Array(7)
  for (let i = 0; i < m; i++) {
    // Sorted as they are read: seven numbers, for every point of every outline.
    for (let k = 0; k < 7; k++) {
      const v = raw[loop ? (((i + k - 3) % m) + m) % m : Math.max(0, Math.min(m - 1, i + k - 3))]
      let at = k
      while (at > 0 && win[at - 1] > v) (win[at] = win[at - 1]), at--
      win[at] = v
    }
    const rho = win[3]
    radius[i] = rho
    if (rho < minRadius) minRadius = rho
    allow[i] = Math.min(h, Math.floor(Math.sqrt(0.9 * rho)))
  }
  // A window may not reach a point that allows less than the distance to it.
  const reachAt = (i: number) => {
    let reach = allow[i]
    for (let k = 1; k <= h + 1 && k - 1 < reach; k++) {
      for (const j of [i - k, i + k]) {
        if (!loop && (j < 0 || j >= m)) continue
        const aj = allow[((j % m) + m) % m]
        if (aj < reach) reach = Math.max(aj, k - 1)
      }
    }
    return reach
  }
  const fitted = avg(reachAt)
  const close = (pts: Pt[]) => (loop ? [...pts, pts[0]] : pts)
  if (loop) radius[m] = radius[0]
  return { flat: close(flat), true: close(fitted), minRadius, radius, rippled }
}
