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
 */
import type { Pt } from './path'
import { apartFrom, fitShape } from './shapes'
import { hypot2 } from './hypot'
import { maxBy, pushAll } from './bulk'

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

/** A cubic Bézier: start, two handles, end. A straight line has handles on the chord. */
export type Cubic = [Pt, Pt, Pt, Pt]

const R = 6 // arc length either side for measuring a turn, in px
const END_TRIM = 3 // px at each end of a run that the straight-line test ignores
/** A point this far (px) from the wide average of the outline round it is on a ripple, not on noise. */
const RIPPLE = 0.7
const SMOOTH = 12 // default half-window, in px, of the smoothing over the pixel staircase
/**
 * A straight line is accepted at 1.5× the curve tolerance. Straight edges are
 * common in flat art, and a ripple along one is almost always JPEG noise (its
 * colour is stored in 16 px blocks), not a shape the artist drew.
 */
const LINE_BIAS = 1.5

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y })
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y })
const mul = (a: Pt, k: number): Pt => ({ x: a.x * k, y: a.y * k })
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y
const len = (a: Pt) => hypot2(a.x, a.y)
const norm = (a: Pt): Pt => {
  const l = len(a)
  return l > 1e-12 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 }
}
const dist = (a: Pt, b: Pt) => hypot2(a.x - b.x, a.y - b.y)

export const line = (a: Pt, b: Pt): Cubic => [a, add(a, mul(sub(b, a), 1 / 3)), add(a, mul(sub(b, a), 2 / 3)), b]

/** A cubic whose handles sit on its chord (within 0.15 px, and between the ends) is a line. */
export function isFlat([p0, c1, c2, p3]: Cubic) {
  const d = sub(p3, p0)
  const l = len(d)
  if (l < 1e-9) return true
  const off = (p: Pt) => Math.abs((p.x - p0.x) * d.y - (p.y - p0.y) * d.x) / l
  const t = (p: Pt) => dot(sub(p, p0), d) / (l * l)
  return off(c1) < 0.15 && off(c2) < 0.15 && t(c1) >= -0.01 && t(c1) <= 1.01 && t(c2) >= -0.01 && t(c2) <= 1.01
}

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

/** A closed outline this long or shorter, in px, may be a small polygon whose corners are too close to measure. */
const SMALL_LOOP = 120
/** From a JPEG, up to this long: its blur rounds a key's inside corner (an Enter key's notch) past measuring too. */
const SMALL_LOSSY = 160
/** And this long or longer: a mark smaller than that (a dot, an eye) is too few pixels to tell a polygon from a curve. */
const POLY_LEAST = 24
/** But a bar's outline from this long (px): long and thin, it is a rectangle however few its pixels. */
const POLY_BAR = 14
/** A bar is at least this many times as long as wide: its length squared over its area. */
const POLY_LONG = 3
/** How far, in px, a small polygon's sides may stray from the outline when finding its corners. */
const POLY_OFF = 0.75
/** The most sides a small polygon is tried with. */
const POLY_SIDES = 6
/** The shortest side, in px, a small polygon may have; a shorter one is a rounded corner. */
const POLY_SIDE = 3
/** Two sides turning less than this, in degrees, are one. */
const POLY_FLAT = 20
/** The most corners the outline is split at before sides are joined. */
const POLY_SPLITS = 14
/** Px at each end of a side left out of its line fit: the anti-aliased rounding at a corner. */
const POLY_TRIM = 1.5
/** A corner placed where two side lines meet may move this far, in px, from where the outline turned. */
const POLY_MOVE = 4
/**
 * A small polygon is kept if it is off the region by no more than this share of what the curves are. Both are
 * measured against the pixel staircase, whose steps make a close call a coin toss, and of two near equals the
 * polygon is the shape that was drawn.
 */
const POLY_WINS = 1.15
/** Opposite sides of a four-sided shape within this many degrees are drawn parallel. */
const POLY_PARALLEL = 12
/**
 * In a JPEG, a four-sided shape whose opposite sides are parallel (a key cap seen at an angle) is kept off the region
 * by up to this share of the curves: blur rounds its sharp ends past what the corner rounding allows for, and a
 * curve follows that blur into a blob.
 */
const POLY_TILE_WINS = 1.8
/** A small polygon's corner rounded by less than this, in px, stays sharp (anti-aliasing alone rounds by about half). */
const POLY_ROUND = 0.75
/** A rounded corner takes at most this share of either side. */
const POLY_REACH = 0.45

/**
 * The rectangle a small bar's outline stands for: along its main axis (of the points' spread),
 * as long as the points reach along it, and as wide as `area` (the region's) over that length. Null if it is not long.
 */
function rotatedBar(pts: Pt[], area: number): Pt[] | null {
  const n = pts.length
  let cx = 0
  let cy = 0
  for (const p of pts) (cx += p.x / n), (cy += p.y / n)
  let xx = 0
  let xy = 0
  let yy = 0
  for (const p of pts) {
    const dx = p.x - cx
    const dy = p.y - cy
    xx += dx * dx
    xy += dx * dy
    yy += dy * dy
  }
  const angle = Math.atan2(2 * xy, xx - yy) / 2
  const u = { x: Math.cos(angle), y: Math.sin(angle) }
  const v = { x: -u.y, y: u.x }
  let lo = Infinity
  let hi = -Infinity
  for (const p of pts) {
    const t = (p.x - cx) * u.x + (p.y - cy) * u.y
    lo = Math.min(lo, t)
    hi = Math.max(hi, t)
  }
  const length = hi - lo
  const width = area / length
  if (length < POLY_LONG * width) return null
  const mid = (lo + hi) / 2
  const at = (s: number, t: number) => ({ x: cx + u.x * (mid + s * length / 2) + v.x * t * width / 2, y: cy + u.y * (mid + s * length / 2) + v.y * t * width / 2 })
  const corners = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)]
  // The outline's own turning direction.
  return Math.sign(loopArea(corners)) === Math.sign(loopArea(pts)) ? corners : corners.reverse()
}

/**
 * A small closed outline as a polygon, if it is one: corners where the outline turns, found by splitting it
 * until every point is within POLY_OFF of a side (Douglas–Peucker), then each corner moved to where the lines
 * fitted to its two sides meet. Kept if it covers the region about as well as the curves fitted to it (POLY_WINS).
 */
/** The least sizes of a small polygon grow with the picture up to twice, as the clean-up's do (specks.ts GROWN_MOST): past that it is its own full size, or the sizes would pass the most a small loop may be. */
const grownBy = (scale = 1) => (scale > 1 && scale <= 2 ? scale : 1)

function smallPolygon(outline: Pt[], fitted: Cubic[], cornerAngle: number, lossy = false, scale = 1): Cubic[] | null {
  // The midpoints of a pixel staircase's steps lie within ~0.35 px of the true edge; its corners don't.
  const pts = resample(outline.map((p, i) => mul(add(p, outline[(i + 1) % outline.length]), 0.5)), true)
  const n = pts.length
  // In a picture enlarged before tracing, the least sizes are in its own pixels: a dot 5 px across is a diamond
  // of pixels, and enlarged it is a bigger diamond, with nothing more known of its shape.
  if (n < POLY_BAR * scale || n > (lossy ? SMALL_LOSSY : SMALL_LOOP)) return null
  // The two points furthest apart start the split, as both are corners of any polygon through them.
  let a = 0
  let best = -1
  for (let i = 0; i < n; i++) {
    const d = dist(pts[i], pts[0])
    if (d > best) [best, a] = [d, i]
  }
  let b = a
  best = -1
  for (let i = 0; i < n; i++) {
    const d = dist(pts[i], pts[a])
    if (d > best) [best, b] = [d, i]
  }
  // Under POLY_LEAST, only a bar: a mark at least POLY_LONG times as long as it is wide (a port light, a dash).
  if (best * best >= POLY_LONG * Math.abs(loopArea(pts))) {
    // A bar (a port light, a dash) has ends too short for their corners to be found: the rectangle along its length
    // that has its area and length.
    const bar = rotatedBar(pts, Math.abs(loopArea(outline)))
    const shape = bar && rounded(bar, pts)
    const apart = apartFrom(outline)
    // Saved without loss, a bar's outline is the drawing's own: the rectangle has to fit it better (an eyebrow is curved).
    if (shape && apart(dense(shape)) <= (lossy ? POLY_WINS : 1) * apart(dense(fitted))) return shape
  }
  if (n < POLY_LEAST * scale) return null
  const keep = new Set([a, b])
  const split = (from: number, to: number) => {
    const span = (to - from + n) % n
    if (span < 2) return
    let far = -1
    let at = -1
    for (let k = 1; k < span; k++) {
      const i = (from + k) % n
      const d = offLine(pts[i], pts[from], pts[to])
      if (d > far) [far, at] = [d, i]
    }
    if (far <= POLY_OFF) return
    keep.add(at)
    if (keep.size > POLY_SPLITS) return
    split(from, at)
    split(at, to)
  }
  split(a, b)
  split(b, a)
  if (keep.size < 3 || keep.size > POLY_SPLITS) return null
  const at = [...keep].sort((x, y) => x - y)
  // Each side as the run of outline it covers and the line fitted to it, away from the rounded corners.
  type Side = { from: number; to: number; at: Pt; dir: Pt }
  const side = (from: number, to: number): Side => {
    const span = (to - from + n) % n
    const run: Pt[] = []
    for (let s = 0; s <= span; s++) if (Math.min(s, span - s) >= POLY_TRIM || span < 2 * POLY_TRIM + 2) run.push(pts[(from + s) % n])
    return { from, to, ...fitLine(run.length >= 2 ? run : [pts[from], pts[to]]) }
  }
  let sides = at.map((from, k) => side(from, at[(k + 1) % at.length]))
  const turnOf = (p: Side, q: Side) => (Math.acos(Math.min(1, Math.abs(dot(p.dir, q.dir)))) * 180) / Math.PI
  let corners: Pt[]
  for (;;) {
    const m = sides.length
    // Two sides in nearly the same direction are one side.
    const flat = sides.findIndex((p, k) => turnOf(p, sides[(k + 1) % m]) < POLY_FLAT)
    if (flat >= 0 && m > 3) {
      const next = (flat + 1) % m
      const merged = side(sides[flat].from, sides[next].to)
      sides = next === 0 ? [...sides.slice(1, flat), merged] : [...sides.slice(0, flat), merged, ...sides.slice(next + 1)]
      continue
    }
    const meet = sides.map((p, k) => {
      const q = sides[(k - 1 + m) % m]
      return intersect(q.at, add(q.at, q.dir), p.at, add(p.at, p.dir))
    })
    if (meet.some((x) => !x)) return null
    corners = meet as Pt[]
    // A side shorter than a corner's rounding is that rounding, cut across: the sides either side of it meet.
    let shortest = -1
    for (let k = 0; k < m; k++) {
      const l = dist(corners[k], corners[(k + 1) % m])
      if (l < POLY_SIDE && (shortest < 0 || l < dist(corners[shortest], corners[(shortest + 1) % m]))) shortest = k
    }
    if (shortest >= 0) {
      if (m <= 3) return null
      sides = sides.filter((_, k) => k !== shortest)
      continue
    }
    // A corner turning less than the Corners setting asks of one is no corner: the sides either side are one.
    let gentlest = -1
    let least = Infinity
    for (let k = 0; k < m; k++) {
      const t = turnAt(corners, k)
      if (t < least) [least, gentlest] = [t, k]
    }
    if (least >= cornerAngle) break
    if (m <= 3) return null
    const before = (gentlest - 1 + m) % m
    const merged = side(sides[before].from, sides[gentlest].to)
    sides = gentlest === 0 ? [...sides.slice(1, before), merged] : [...sides.slice(0, before), merged, ...sides.slice(gentlest + 1)]
  }
  if (sides.length > POLY_SIDES) return null
  const meetAll = (of: Side[]) => {
    const meet = of.map((p, k) => {
      const q = of[(k - 1 + of.length) % of.length]
      return intersect(q.at, add(q.at, q.dir), p.at, add(p.at, p.dir))
    })
    return meet.some((x) => !x) ? null : (meet as Pt[])
  }
  /** The polygon these sides make, rounded as the outline is; null if a corner is too gentle or off the outline. */
  const tiles = new WeakSet<Cubic[]>()
  const draw = (of: Side[]): Cubic[] | null => {
    let tile = false
    // A four-sided shape whose opposite sides nearly agree is a parallelogram (a key cap, a tile seen at an angle):
    // give each pair their shared direction, so pixel noise doesn't skew one side.
    if (of.length === 4) {
      of = [...of]
      let parallel = false
      for (const k of [0, 1]) {
        const p = of[k]
        const q = of[k + 2]
        if (turnOf(p, q) >= POLY_PARALLEL) continue
        if (k === 1) tile = parallel
        parallel = true
        const along = dot(p.dir, q.dir) < 0 ? mul(q.dir, -1) : q.dir
        const dir = norm(add(p.dir, along))
        of[k] = { ...p, dir }
        of[k + 2] = { ...q, dir: dot(q.dir, dir) < 0 ? mul(dir, -1) : dir }
      }
    }
    const at = meetAll(of)
    if (!at) return null
    // Every corner turns at least as far as the trace's Corners setting asks of one, close to the outline it stands for.
    for (let k = 0; k < of.length; k++) if (turnAt(at, k) < cornerAngle) return null
    if (at.some((c) => pts.every((p) => dist(p, c) > POLY_MOVE))) return null
    const shape = rounded(at, pts)
    if (tile) tiles.add(shape)
    return shape
  }
  const apart = apartFrom(outline)
  let poly = draw(sides)
  if (!poly) return null
  const off = apart(dense(poly))
  // Five or six sides, two of them short, are often four with a corner blunted by the JPEG: of two near equals,
  // the one with fewer sides. The shortest side goes, and the sides either side of it meet.
  for (let fewer = sides; fewer.length > 4; ) {
    const at = meetAll(fewer)
    if (!at) break
    let shortest = 0
    for (let k = 1; k < fewer.length; k++) if (dist(at[k], at[(k + 1) % at.length]) < dist(at[shortest], at[(shortest + 1) % at.length])) shortest = k
    fewer = fewer.filter((_, k) => k !== shortest)
    const simpler = draw(fewer)
    if (simpler && apart(dense(simpler)) <= POLY_WINS * off) poly = simpler
  }
  return apart(dense(poly)) <= (lossy && tiles.has(poly) ? POLY_TILE_WINS : POLY_WINS) * apart(dense(fitted)) ? poly : null
}

/**
 * A polygon through its corners, each corner rounded as the outline is: by the radius that leaves the outline
 * as far inside the sharp corner as it is (d / (1/sin(θ/2) − 1) at interior angle θ), when that is at least
 * POLY_ROUND px. A key cap's corners are rounded by a pixel or two; drawn sharp, its narrow ends reached into
 * the gaps between keys. Corners of the same interior angle share a radius.
 */
function rounded(corners: Pt[], pts: Pt[]): Cubic[] {
  const m = corners.length
  const info = corners.map((c, k) => {
    const into = norm(sub(corners[(k - 1 + m) % m], c))
    const out = norm(sub(corners[(k + 1) % m], c))
    const interior = Math.acos(Math.max(-1, Math.min(1, dot(into, out))))
    let d = Infinity
    for (const p of pts) d = Math.min(d, dist(p, c))
    // A sharp point's pixels stop where it is under a pixel wide, 0.5 / tan(θ/2) short of the tip: not rounding.
    const miss = Math.max(0, d - 0.5 / Math.tan(interior / 2))
    return { interior, into, out, r: miss / Math.max(1e-6, 1 / Math.sin(interior / 2) - 1) }
  })
  // Corners of the same angle (a parallelogram's opposite pair) share their mean radius.
  const radius = info.map((a) => {
    const like = info.filter((b) => Math.abs(b.interior - a.interior) < (POLY_FLAT * Math.PI) / 180)
    return like.reduce((s, b) => s + b.r, 0) / like.length
  })
  const sideLen = corners.map((c, k) => dist(c, corners[(k + 1) % m]))
  const ends = info.map((a, k) => {
    if (radius[k] < POLY_ROUND) return null
    // Where the arc meets each side, at most POLY_REACH of either side's length from the corner.
    const reach = Math.min(radius[k] / Math.tan(a.interior / 2), POLY_REACH * sideLen[(k - 1 + m) % m], POLY_REACH * sideLen[k])
    const r = reach * Math.tan(a.interior / 2)
    const turn = Math.PI - a.interior
    const handle = (4 / 3) * Math.tan(turn / 4) * r
    const c = corners[k]
    const from = add(c, mul(a.into, reach))
    const to = add(c, mul(a.out, reach))
    return [from, add(from, mul(a.into, -handle)), add(to, mul(a.out, -handle)), to] as Cubic
  })
  const out: Cubic[] = []
  for (let k = 0; k < m; k++) {
    const arc = ends[k]
    const next = ends[(k + 1) % m]
    if (arc) out.push(arc)
    out.push(line(arc ? arc[3] : corners[k], next ? next[0] : corners[(k + 1) % m]))
  }
  return out
}

/** How far, in degrees, a polygon turns at corner k. */
function turnAt(corners: Pt[], k: number) {
  const m = corners.length
  const into = norm(sub(corners[k], corners[(k - 1 + m) % m]))
  const out = norm(sub(corners[(k + 1) % m], corners[k]))
  return (Math.acos(Math.max(-1, Math.min(1, dot(into, out)))) * 180) / Math.PI
}

/** Distance from p to the line through a and b. */
function offLine(p: Pt, a: Pt, b: Pt) {
  const d = sub(b, a)
  const l = len(d)
  return l < 1e-9 ? dist(p, a) : Math.abs((p.x - a.x) * d.y - (p.y - a.y) * d.x) / l
}

/** The least-squares line through some points: their centroid and principal direction. */
function fitLine(pts: Pt[]) {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length
  let sxx = 0
  let sxy = 0
  let syy = 0
  for (const p of pts) {
    sxx += (p.x - cx) ** 2
    sxy += (p.x - cx) * (p.y - cy)
    syy += (p.y - cy) ** 2
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  return { at: { x: cx, y: cy }, dir: { x: Math.cos(theta), y: Math.sin(theta) } }
}

/** Fits that are an exact shape (a circle, a rectangle, a regular polygon): left as they are. */
const shapes = new WeakSet<Cubic[]>()
const fitted = (cubics: Cubic[]) => (shapes.add(cubics), cubics)

/** Shoelace area of a closed polygon (points[0] not repeated). */
function loopArea(pts: Pt[]) {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    a += p.x * q.y - q.x * p.y
  }
  return a / 2
}

/** A shape within the loose limits is kept if it's off the region by no more than this share of the free fit's area apart. */
const LOOSE_WINS = 0.9

/** A fitted loop as points: each line's start, sixteen along each curve. */
const dense = (cubics: Cubic[]) => cubics.flatMap((c) => (isFlat(c) ? [c[0]] : Array.from({ length: 16 }, (_, k) => pointAt(c, k / 16))))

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

/** About one point per pixel of length, so every measure below is in px. */
function resample(points: Pt[], closed: boolean): Pt[] {
  const out: Pt[] = []
  const m = closed ? points.length : points.length - 1
  for (let i = 0; i < m; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    if (dist(a, b) < 1e-9) continue // repeated point
    const k = Math.max(1, Math.ceil(dist(a, b)))
    for (let s = 0; s < k; s++) out.push({ x: a.x + ((b.x - a.x) * s) / k, y: a.y + ((b.y - a.y) * s) / k })
  }
  if (!closed && points.length) out.push(points[points.length - 1])
  return out
}

// ---- Corners ---------------------------------------------------------------------

type Corner = { index: number; at: Pt }

/**
 * The point `ds` px along the chain from sample i (negative = backwards).
 * Open chains stop at their ends; `null` means the chain ran out.
 */
function along(pts: Pt[], closed: boolean, i: number, ds: number): Pt | null {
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
const room = (n: number, closed: boolean, i: number, side: -1 | 1) => (closed ? Infinity : side < 0 ? i : n - 1 - i)

/**
 * How far the chain turns at sample i over r px each side, in degrees. Near an
 * open chain's end (a junction, where a peak often sits) it measures over what
 * is there, down to MIN_REACH px; null when even that is missing.
 */
function turn(pts: Pt[], closed: boolean, i: number, r: number) {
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

function findCorners(pts: Pt[], closed: boolean, cornerAngle: number, maxRounding = MAX_ROUNDING, tips?: Pt[]): Corner[] {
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
function lightly(pts: Pt[], closed: boolean): Pt[] {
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
const TIP_TURN = 100
const TIP_REACH = 2.5
const TIP_GAP = 2
/** A turn of at least this (degrees) within POINT_REACH px each way is a point: the outline doubling back on itself. */
const POINT_TURN = 140
const POINT_REACH = 3
/** A crest in a row of them turns at least this (degrees, and the corner angle) within POINT_REACH px, lies within CREST_APART px of the next, and no nearer than CREST_GAP px to another corner. */
const CREST_TURN = 60
const CREST_APART = 8
const CREST_GAP = 2.5
const CREST_DEEP = 2
/** A fitted piece shorter than this (px) is a stub. */
const STUB = 3
/** The corner of a point whose pixels were followed (one within POINT_AT px of the outline's tip) is placed no more than POINT_PAST px past the outline. */
const POINT_AT = 1.5
const POINT_PAST = 1.5
const MIN_GAP = 4 // px: the closest two nodes may be where one of them is a junction
const MIN_REACH = 4 // px: the least chain a corner can be measured on, near a junction
const ARM_RMS = 0.6 // px: how far a corner's side may wander from a straight line
const ARM_BEND = 14 // degrees: how much a corner's side may change direction along its length
const MAX_ROUNDING = 1.5 // px: a bend rounded more than this is a curve
const MAX_REACH_OUT = 3 * R // px: the furthest a corner's sides may meet from the outline

/**
 * A least-squares line through the chain from R/2 to 1.5R px before (side -1)
 * or after (side 1) sample i: a point on it, its direction pointing away from
 * i, and the RMS distance of the points from it. Null near an open end.
 */
function arm(pts: Pt[], closed: boolean, i: number, side: -1 | 1) {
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

function intersect(a0: Pt, a1: Pt, b0: Pt, b1: Pt): Pt | null {
  const d1 = sub(a1, a0)
  const d2 = sub(b1, b0)
  const den = d1.x * d2.y - d1.y * d2.x
  if (Math.abs(den) < 1e-9) return null
  const t = ((b0.x - a0.x) * d2.y - (b0.y - a0.y) * d2.x) / den
  return add(a0, mul(d1, t))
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
type Smoothed = {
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

// ---- Fitting ---------------------------------------------------------------------

/** A run between two fixed points: a line if it is one, else curves with free end tangents. */
function fitBetween(smoothed: Smoothed, tolerance: number, placed: boolean): Cubic[] {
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
function fitMixed(s: Smoothed, tolerance: number, t1: Pt, t2: Pt, skipEnds: number, settling: 'no' | 'inner' | 'ends'): Cubic[] {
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

const MAX_SWEEP = 100 // degrees one cubic may turn through
const MIN_LINE = 12 // px: shorter straight stretches are left to the curve fit

/**
 * Maximal straight stretches [start, end] (indices), greedily from the start,
 * on the shape-true points (fully smoothed along straight stretches anyway,
 * and unlike the flat ones they don't sag near a bend). Each end is then
 * trimmed back until the outline sits on the line (within 0.3 px): otherwise a
 * line would run a few px into the bend that follows and chamfer it.
 */
function straights(exact: Pt[], radius: Float64Array, tolerance: number): [number, number][] {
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

function maxOffLine(run: Pt[], a: Pt, b: Pt) {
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
const curveTolerance = (tolerance: number, minRadius: number) => Math.min(tolerance, Math.max(0.3, minRadius / 8))

/** Tangent at an end, pointing into the run, from the point R px in. */
function endTangent(run: Pt[], atEnd: boolean): Pt {
  const n = run.length
  const k = Math.min(n - 1, R)
  return atEnd ? norm(sub(run[n - 1 - k], run[n - 1])) : norm(sub(run[k], run[0]))
}

/** A piece of a run: the cubic over points `a` to `b`, leaving along `t1` and arriving against `t2`. */
type Piece = { a: number; b: number; t1: Pt; t2: Pt; bez: Cubic }

/** The turn (degrees) from leaving along `t1` to arriving against `t2`: t2 points backwards from the end, so straight on is t1 = -t2. */
const sweepOf = (t1: Pt, t2: Pt) => (Math.acos(Math.max(-1, Math.min(1, -dot(t1, t2)))) * 180) / Math.PI

/** One cubic over `pts` if it stays within tolerance (after a few rounds of reparameterising when it is close), with where it is worst. */
function fitOne(pts: Pt[], t1: Pt, t2: Pt, tolerance: number, skipStart: number, skipEnd: number): { bez: Cubic; ok: boolean; split: number } {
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
function fitRun(pts: Pt[], t1: Pt, t2: Pt, tolerance: number, depth = 0, skipStart = 0, skipEnd = 0, settling: false | { start: boolean; end: boolean } = false): Cubic[] {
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
const SETTLE_STEPS: readonly (readonly [number, number])[] = [
  [0.3, 6],
  [0.1, 2],
  [0.04, 0.8],
]
/** A node settles at most this far (px) from where the split put it, and its direction this far (degrees) from the one it was given. */
const SETTLE_REACH = 0.75
const SETTLE_TURN = 20
/** Times one node may move at one step size before the next node has its turn. */
const SETTLE_TRIES = 6

/** One piece of a run as `settle` weighs it: its points, where each lies along its cubic, and how well the cubic fits. */
type Settled = { x: Float64Array; y: Float64Array; u: Float64Array; arc: number; bez: Cubic; sse: number; max: number }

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
function settle(pts: Pt[], pieces: Piece[], freeStart: boolean, freeEnd: boolean) {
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

function turned(t: Pt, degrees: number): Pt {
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
function settled(from: Settled, p0: Pt, p3: Pt, t1: Pt, t2: Pt): Settled {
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
const ARC_KINK = 2
/** Gentler bends than this (degrees) are left as the curves they were. */
const ARC_MIN = 15
/** One arc is tried over at most this many pieces, and turns at most this far (degrees). */
const ARC_PIECES = 8
const ARC_MAX = 300

/**
 * Round stretches drawn as true arcs. Wherever a circle's arc from one node to
 * a later one stays within tolerance of the outline and leaves and arrives
 * along the directions the curves either side were fitted with (within
 * ARC_KINK), the pieces between become that arc: one cubic per quarter turn,
 * each the standard cubic for a circular arc (handles 4/3 tan(a/4) r long,
 * off a true circle by under 0.03% of its radius), which SVG writers can save
 * as an `A`. Never more pieces than there were.
 */
function arcs(pts: Pt[], pieces: Piece[], tolerance: number, skipStart: number, skipEnd: number): Piece[] {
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
function arcOver(pts: Pt[], a: number, b: number, t1: Pt, t2: Pt, tolerance: number, from: number, to: number, freeStart: boolean, freeEnd: boolean): Cubic[] | null {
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
function splitRun(all: Pt[], a: number, b: number, t1: Pt, t2: Pt, tolerance: number, depth: number, skipStart: number, skipEnd: number): Piece[] {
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
function chordParams(pts: Pt[]) {
  const u = [0]
  for (let i = 1; i < pts.length; i++) u.push(u[i - 1] + dist(pts[i], pts[i - 1]))
  const arc = u[u.length - 1]
  return { u: u.map((x) => x / (arc || 1)), arc }
}

/** (1 - t)³ and t³ for each parameter, in pairs: the slow part of a point on a cubic, and a fit asks for each three times over. */
function cubesOf(u: number[]): Float64Array {
  const out = new Float64Array(2 * u.length)
  for (let i = 0; i < u.length; i++) (out[2 * i] = (1 - u[i]) ** 3), (out[2 * i + 1] = u[i] ** 3)
  return out
}

/** The point at `t` along a cubic (`first`, `last`: (1 - t)³ and t³). */
export function pointAt(b: Cubic, t: number, first = (1 - t) ** 3, last = t ** 3): Pt {
  const k1 = 3 * t * (1 - t) ** 2
  const k2 = 3 * t * t * (1 - t)
  return { x: b[0].x * first + b[1].x * k1 + (b[2].x * k2 + b[3].x * last), y: b[0].y * first + b[1].y * k1 + (b[2].y * k2 + b[3].y * last) }
}

/** Least-squares handle lengths along the given tangents (Schneider's GenerateBezier); `arc` is the run's length. */
function generate(pts: Pt[], u: number[], cubes: Float64Array, t1: Pt, t2: Pt, arc: number): Cubic {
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
function maxError(pts: Pt[], b: Cubic, u: number[], cubes: Float64Array, skipStart = 0, skipEnd = 0) {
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
function newton(b: Cubic, p: Pt, u: number, first: number, last: number) {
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
