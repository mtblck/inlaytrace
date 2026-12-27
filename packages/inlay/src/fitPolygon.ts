/**
 * Small polygons (fit.ts): a closed outline too short for the corner test to measure its corners, such as
 * a key cap or a chip, tried as a polygon, a rotated bar or a rounded polygon, and kept when it fits better.
 */
import type { Pt } from './path'
import { add, type Cubic, dense, dist, dot, len, line, loopArea, mul, norm, resample, sub } from './cubic'
import { intersect } from './fitCorners'
import { apartFrom } from './shapes'

/** A closed outline this long or shorter, in px, may be a small polygon whose corners are too close to measure. */
export const SMALL_LOOP = 120
/** From a JPEG, up to this long: its blur rounds a key's inside corner (an Enter key's notch) past measuring too. */
export const SMALL_LOSSY = 160
/** And this long or longer: a mark smaller than that (a dot, an eye) is too few pixels to tell a polygon from a curve. */
export const POLY_LEAST = 24
/** But a bar's outline from this long (px): long and thin, it is a rectangle however few its pixels. */
export const POLY_BAR = 14
/** A bar is at least this many times as long as wide: its length squared over its area. */
export const POLY_LONG = 3
/** How far, in px, a small polygon's sides may stray from the outline when finding its corners. */
export const POLY_OFF = 0.75
/** The most sides a small polygon is tried with. */
export const POLY_SIDES = 6
/** The shortest side, in px, a small polygon may have; a shorter one is a rounded corner. */
export const POLY_SIDE = 3
/** Two sides turning less than this, in degrees, are one. */
export const POLY_FLAT = 20
/** The most corners the outline is split at before sides are joined. */
export const POLY_SPLITS = 14
/** Px at each end of a side left out of its line fit: the anti-aliased rounding at a corner. */
export const POLY_TRIM = 1.5
/** A corner placed where two side lines meet may move this far, in px, from where the outline turned. */
export const POLY_MOVE = 4
/**
 * A small polygon is kept if it is off the region by no more than this share of what the curves are. Both are
 * measured against the pixel staircase, whose steps make a close call a coin toss, and of two near equals the
 * polygon is the shape that was drawn.
 */
export const POLY_WINS = 1.15
/** Opposite sides of a four-sided shape within this many degrees are drawn parallel. */
export const POLY_PARALLEL = 12
/**
 * In a JPEG, a four-sided shape whose opposite sides are parallel (a key cap seen at an angle) is kept off the region
 * by up to this share of the curves: blur rounds its sharp ends past what the corner rounding allows for, and a
 * curve follows that blur into a blob.
 */
export const POLY_TILE_WINS = 1.8
/** A small polygon's corner rounded by less than this, in px, stays sharp (anti-aliasing alone rounds by about half). */
export const POLY_ROUND = 0.75
/** A rounded corner takes at most this share of either side. */
export const POLY_REACH = 0.45

/**
 * The rectangle a small bar's outline stands for: along its main axis (of the points' spread),
 * as long as the points reach along it, and as wide as `area` (the region's) over that length. Null if it is not long.
 */
export function rotatedBar(pts: Pt[], area: number): Pt[] | null {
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
export const grownBy = (scale = 1) => (scale > 1 && scale <= 2 ? scale : 1)

export function smallPolygon(outline: Pt[], fitted: Cubic[], cornerAngle: number, lossy = false, scale = 1): Cubic[] | null {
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
export function rounded(corners: Pt[], pts: Pt[]): Cubic[] {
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
export function turnAt(corners: Pt[], k: number) {
  const m = corners.length
  const into = norm(sub(corners[k], corners[(k - 1 + m) % m]))
  const out = norm(sub(corners[(k + 1) % m], corners[k]))
  return (Math.acos(Math.max(-1, Math.min(1, dot(into, out)))) * 180) / Math.PI
}

/** Distance from p to the line through a and b. */
export function offLine(p: Pt, a: Pt, b: Pt) {
  const d = sub(b, a)
  const l = len(d)
  return l < 1e-9 ? dist(p, a) : Math.abs((p.x - a.x) * d.y - (p.y - a.y) * d.x) / l
}

/** The least-squares line through some points: their centroid and principal direction. */
export function fitLine(pts: Pt[]) {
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
