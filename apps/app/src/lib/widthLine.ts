/**
 * The Width tool's geometry: where along a line a click is, the line with its
 * width changed there, and the area a line of varying width covers. Between two
 * points the width runs smoothly from one to the other, never past either.
 */
import type { Cubic } from 'inlaytrace/experimental'
import type { DocPath, ShownPath } from './doc'
import { cubicOf, ends, fitBetween, nearestOnPath, pointAt, segmentCount } from './nodeops'
import { reverseNodes } from './pathRuns'
import type { Pt, Subpath } from './pathdata'
import { distToSegment } from './polyline'
import { parse } from './shared'
import { joinAt, Ring, strokeRings } from './strokeOutline'
import { pathBounds, type Box } from './transform'
import { variedOf, type Varied, type WidthPoint } from './width'

type Side = 'l' | 'r'
const sub2 = (a: Pt, b: Pt) => ({ x: a.x - b.x, y: a.y - b.y })
const len = (v: Pt) => Math.hypot(v.x, v.y)
const along = (p: Pt, v: Pt, k: number): Pt => ({ x: p.x + v.x * k, y: p.y + v.y * k })
const unit = (v: Pt): Pt => {
  const l = len(v) || 1
  return { x: v.x / l, y: v.y / l }
}
/** The unit normal on the left of travel (y down), as lib/strokeOutline.ts has it. */
export const normal = (t: Pt): Pt => ({ x: t.y, y: -t.x })
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

// ---- Along the line ---------------------------------------------------------------

const STEPS = 32
/** Segment `i`, with how far along the line it starts and how far into it each of its steps is. */
type Seg = { i: number; c: Cubic; from: number; run: number[] }
export type Rail = { segs: Seg[]; length: number; closed: boolean }

const rails = new WeakMap<Subpath, Rail>()
/** An outline measured along, kept with its parse: a drag asks at every step. */
export function railOf(s: Subpath): Rail {
  const known = rails.get(s)
  if (known) return known
  let length = 0
  const segs: Seg[] = []
  for (let i = 0; i < segmentCount(s); i++) {
    const c = cubicOf(...ends(s, i))
    const run = [0]
    for (let k = 1; k <= STEPS; k++) run.push(run[k - 1] + len(sub2(pointAt(c, k / STEPS), pointAt(c, (k - 1) / STEPS))))
    if (run[STEPS] < 1e-6) continue
    segs.push({ i, c, from: length, run })
    length += run[STEPS]
  }
  const rail = { segs, length, closed: s.closed }
  rails.set(s, rail)
  return rail
}

/** The place `d` into a segment, and which way the line goes there. */
function frame({ c, run }: Seg, d: number): { p: Pt; t: Pt } {
  let k = run.findIndex((v, i) => i > 0 && v >= d)
  if (k < 0) k = STEPS
  // Within the step, by its chord: a curve sets off slowly from an end with no handle, and there an even share of the step would be far off.
  const from = pointAt(c, (k - 1) / STEPS)
  let [lo, hi] = [(k - 1) / STEPS, k / STEPS]
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2
    if (len(sub2(pointAt(c, mid), from)) < d - run[k - 1]) lo = mid
    else hi = mid
  }
  const t = d <= 0 ? 0 : d >= run[STEPS] ? 1 : (lo + hi) / 2
  return { p: pointAt(c, t), t: unit(sub2(pointAt(c, Math.min(1, t + 1e-3)), pointAt(c, Math.max(0, t - 1e-3)))) }
}

export const frameAt = (r: Rail, at: number) => {
  const d = at * r.length
  const seg = r.segs.findLast((s) => s.from <= d) ?? r.segs[0]
  return frame(seg, d - seg.from)
}

// ---- The width along it ------------------------------------------------------------

/** One side's width all along outline `sub`: through its points, and the line's own width at ends that have none. */
function widthAlong(v: Varied, sub: number, side: Side, closed: boolean): { of: (at: number) => number; keys: number[] } {
  const own = v.points.filter((p) => p.sub === sub).sort((a, b) => a.at - b.at)
  if (!own.length) return { of: () => v.stroke / 2, keys: [] }
  let keys = own.map((p) => ({ x: p.at, y: p[side] }))
  const start = keys[0].x < 1e-6
  const end = keys[keys.length - 1].x > 1 - 1e-6
  // A closed line's start and end are one place.
  const seam = closed ? (start ? keys[0].y : end ? keys[keys.length - 1].y : v.stroke / 2) : null
  if (!start) keys = [{ x: 0, y: seam ?? v.stroke / 2 }, ...keys]
  if (!end) keys = [...keys, { x: 1, y: seam ?? v.stroke / 2 }]
  const n = keys.length
  const secant = (i: number) => (keys[i + 1].y - keys[i].y) / Math.max(1e-9, keys[i + 1].x - keys[i].x)
  /** The mean of the slopes to either side, or flat at a widest or narrowest place, so it never swings past one (Fritsch and Butland). */
  const mean = (a: number, b: number) => (a * b <= 0 ? 0 : (2 * a * b) / (a + b))
  const slope = keys.map((_, i) => (i && i < n - 1 ? mean(secant(i - 1), secant(i)) : closed ? mean(secant(n - 2), secant(0)) : secant(i ? n - 2 : 0)))
  const of = (at: number) => {
    const i = clamp(keys.findLastIndex((k) => k.x <= at), 0, n - 2)
    const [a, b] = [keys[i], keys[i + 1]]
    const h = Math.max(1e-9, b.x - a.x)
    const t = clamp((at - a.x) / h, 0, 1)
    const u = 1 - t
    return Math.max(0, a.y * (1 + 2 * t) * u * u + slope[i] * h * t * u * u + b.y * t * t * (3 - 2 * t) - slope[i + 1] * h * t * t * u)
  }
  return { of, keys: keys.map((k) => k.x) }
}

// ---- The area ------------------------------------------------------------------------

const strayed = (c: Cubic, p: Pt) => {
  let best = Infinity
  let a = c[0]
  for (let k = 1; k <= 24; k++) {
    const b = pointAt(c, k / 24)
    best = Math.min(best, distToSegment(p, a, b))
    a = b
  }
  return best
}

/** The curve `f` from `a` to `b` as cubics that keep within `tolerance` of it. */
function fitted(f: (d: number) => Pt, a: number, b: number, tolerance: number, depth = 0): Cubic[] {
  const pts = Array.from({ length: 11 }, (_, i) => f(a + ((b - a) * i) / 10))
  const [p, q] = [pts[0], pts[10]]
  const e = (b - a) * 1e-3
  const c = fitBetween(p, unit(sub2(f(a + e), p)), q, unit(sub2(f(b - e), q)), pts.slice(1, 10))
  if (depth > 6 || b - a < tolerance || pts.every((x) => strayed(c, x) <= tolerance)) return [c]
  const mid = (a + b) / 2
  return [...fitted(f, a, mid, tolerance, depth + 1), ...fitted(f, mid, b, tolerance, depth + 1)]
}

const straight = (c: Cubic) => distToSegment(c[1], c[0], c[3]) < 1e-3 && distToSegment(c[2], c[0], c[3]) < 1e-3

/** One side of the line, drawn in the order it runs. */
function drawSide(ring: Ring, s: Subpath, width: { of: (at: number) => number; keys: number[] }, join: 'round' | 'miter' | 'bevel', tolerance: number) {
  const rail = railOf(s)
  rail.segs.forEach((seg, i) => {
    const long = seg.run[STEPS]
    const side = (d: number) => {
      const { p, t } = frame(seg, d)
      return along(p, normal(t), width.of((seg.from + d) / rail.length))
    }
    const inside = width.keys.map((k) => k * rail.length - seg.from).filter((d) => d > 1e-3 * long && d < 0.999 * long)
    const stops = [0, ...inside, long]
    for (let k = 1; k < stops.length; k++)
      for (const c of fitted(side, stops[k - 1], stops[k], tolerance)) {
        if (straight(c)) {
          ring.to(c[0])
          ring.to(c[3])
        } else ring.curve(c)
      }
    const next = rail.segs[i + 1] ?? (rail.closed ? rail.segs[0] : null)
    if (next) joinAt(ring, seg.c[3], frame(seg, long).t, frame(next, 0).t, width.of((seg.from + long) / rail.length), join)
  })
  return rail
}

/** `s` run the other way, from the same place where it's closed. */
const turned = (s: Subpath): Subpath => {
  const nodes = reverseNodes(s.nodes)
  return { closed: s.closed, nodes: s.closed ? [nodes[nodes.length - 1], ...nodes.slice(0, -1)] : nodes }
}

/** Is `p` within the width of the line: on one of the normals that draw it, no further out than it's wide there? */
function covers(rail: Rail, l: (at: number) => number, r: (at: number) => number, p: Pt): boolean {
  const n = clamp(Math.ceil(rail.length / 2), 48, 2000)
  const see = (at: number) => {
    const f = frameAt(rail, at)
    const v = sub2(p, f.p)
    return { at, v, ahead: v.x * f.t.x + v.y * f.t.y, left: v.x * f.t.y - v.y * f.t.x > 0 }
  }
  let a = see(0)
  for (let i = 1; i <= n; i++) {
    const b = see(i / n)
    // Ahead of one place and behind the next: on a normal between the two.
    if (a.ahead * b.ahead <= 0) {
      const u = a.ahead / (a.ahead - b.ahead || 1)
      if (len(a.v) + (len(b.v) - len(a.v)) * u < (a.left ? l : r)(a.at + (b.at - a.at) * u)) return true
    }
    a = b
  }
  return false
}

/**
 * Where a bend is tighter than the line is wide, its inner side runs backwards,
 * and the ring can cancel itself out over ground the line covers. Those
 * stretches as triangles between the line and that side, all turning one way.
 */
function folds(rail: Rail, sides: [(at: number) => number, (at: number) => number]): Subpath[] {
  const out: Subpath[] = []
  const tri = (...p: [Pt, Pt, Pt]) => {
    const turn = (p[1].x - p[0].x) * (p[2].y - p[0].y) - (p[1].y - p[0].y) * (p[2].x - p[0].x)
    if (Math.abs(turn) > 1e-3) out.push({ closed: true, nodes: (turn > 0 ? p : p.reverse()).map((q) => ({ ...q, in: null, out: null })) })
  }
  for (const seg of rail.segs)
    sides.forEach((width, i) => {
      const rungs = seg.run.map((d) => {
        const { p, t } = frame(seg, d)
        return { p, t, q: along(p, normal(t), (i ? -1 : 1) * width((seg.from + d) / rail.length)) }
      })
      for (let k = 1; k < rungs.length; k++) {
        const [a, b] = [rungs[k - 1], rungs[k]]
        const go = sub2(b.q, a.q)
        if (go.x * a.t.x + go.y * a.t.y >= 0) continue
        tri(a.p, b.p, a.q)
        tri(b.p, a.q, b.q)
      }
    })
  return out
}

/** A long line's area by straight steps, for a preview that keeps up with the hand. */
function sketched(rail: Rail, l: (at: number) => number, r: (at: number) => number): Subpath[] {
  const sides: [Ring, Ring] = [new Ring(), new Ring()]
  for (const { c, from, run } of rail.segs)
    for (let k = 0; k <= STEPS; k += rail.segs.length > 40 ? 4 : 1) {
      const t = k / STEPS
      const n = normal(unit(sub2(pointAt(c, Math.min(1, t + 1e-3)), pointAt(c, Math.max(0, t - 1e-3)))))
      const at = (from + run[k]) / rail.length
      sides[0].to(along(pointAt(c, t), n, l(at)))
      sides[1].to(along(pointAt(c, t), n, -r(at)))
    }
  const [a, b] = sides.map((s) => s.nodes)
  const back = [...b].reverse()
  return rail.closed ? [{ closed: true, nodes: a }, { closed: true, nodes: back }] : [{ closed: true, nodes: [...a, ...back] }]
}

/**
 * What the line covers, outline by outline: closed rings for the nonzero rule,
 * which can cross themselves in a tight bend (lib/outline.ts cleans them up),
 * whether a place is under it, and the stretches they can miss. `only` one of its outlines, and `loosely`, for a drag's preview.
 */
export function variedRings(v: Varied, only?: number, loosely = 0): { rings: Subpath[]; covers: (p: Pt) => boolean; folds: () => Subpath[] }[] {
  const { cap = 'round', join = 'round' } = v.style ?? {}
  return parse(v.line).flatMap((s, sub) => {
    if (only !== undefined && only !== sub) return []
    const [l, r] = [widthAlong(v, sub, 'l', s.closed), widthAlong(v, sub, 'r', s.closed)]
    const most = Math.max(v.stroke / 2, ...v.points.flatMap((p) => [p.l, p.r]))
    const tolerance = Math.max(loosely, clamp(most / 200, 0.005, 0.05))
    const back = { of: (at: number) => r.of(1 - at), keys: r.keys.map((k) => 1 - k).reverse() }
    const rail = railOf(s)
    // A point: a dot, as an even line has it.
    if (!rail.segs.length) return [{ rings: strokeRings([s], v.stroke, { cap, join }), covers: () => false, folds: () => [] }]
    if (loosely && rail.segs.length > 10) return [{ rings: sketched(rail, l.of, r.of), covers: () => false, folds: () => [] }]
    const under = (p: Pt) => covers(rail, l.of, r.of, p)
    const folded = () => folds(rail, [l.of, r.of])
    const ways = [
      { s, here: l, across: r.of(1), width: l.of(1) },
      { s: turned(s), here: back, across: l.of(0), width: r.of(0) },
    ]
    if (s.closed)
      return [
        {
          rings: ways.map((w) => {
            const ring = new Ring()
            drawSide(ring, w.s, w.here, join, tolerance)
            return ring.close()
          }),
          covers: under,
          folds: folded,
        },
      ]
    const ring = new Ring()
    for (const w of ways) {
      const run = drawSide(ring, w.s, w.here, join, tolerance)
      const { p, t } = frameAt(run, 1)
      const n = normal(t)
      // The end is as wide as the line is there, and in its middle where the sides differ.
      const half = (w.width + w.across) / 2
      const mid = along(p, n, (w.width - w.across) / 2)
      if (half < 1e-3) ring.to(p)
      else if (cap === 'round') ring.arc(mid, { x: n.x * half, y: n.y * half }, Math.PI)
      else if (cap === 'square') for (const k of [half, -half]) ring.to(along(along(mid, n, k), t, half))
    }
    return [{ rings: [ring.close()], covers: under, folds: folded }]
  })
}

// ---- The tool --------------------------------------------------------------------------

/** A place on a line: where, which way its left is, how wide each side is, and the width point already there, if one is. */
export type WidthSpot = { id: string; v: Varied; sub: number; at: number; p: Pt; n: Pt; l: number; r: number; index: number | null }

/** The line a shape is, even or varying; null for a filled shape. */
export function lineOf(p: Pick<DocPath, 'd' | 'stroke' | 'line' | 'varied'>): Varied | null {
  if (!p.stroke) return variedOf(p)
  const { cap, join } = p.line ?? {}
  return { line: p.d, stroke: p.stroke, ...(cap || join ? { style: { ...(cap ? { cap } : {}), ...(join ? { join } : {}) } } : {}), points: [], of: '' }
}

/** The place at `at` on outline `sub` of a line. */
export function spotAt(id: string, v: Varied, sub: number, at: number, index: number | null = null): WidthSpot | null {
  const s = parse(v.line)[sub]
  const rail = s && railOf(s)
  if (!rail?.segs.length) return null
  const { p, t } = frameAt(rail, at)
  const own = index === null ? null : v.points[index]
  return { id, v, sub, at, p, n: normal(t), l: own?.l ?? widthAlong(v, sub, 'l', s.closed).of(at), r: own?.r ?? widthAlong(v, sub, 'r', s.closed).of(at), index }
}

/** Where along a line `p` is nearest to. */
export function alongLine(v: Varied, p: Pt, only?: number): { sub: number; at: number; dist: number } | null {
  const subs = parse(v.line)
  const hit = nearestOnPath(only === undefined ? subs : [subs[only]], p)
  if (!hit) return null
  const sub = only ?? hit.sub
  const at = wayAt(subs[sub], hit.seg, hit.t)
  return at === null ? null : { sub, at, dist: hit.dist }
}

/** How far along outline `s` (0 to 1) the place `t` of its segment `i` is; null where it has no length. */
export function wayAt(s: Subpath, i: number, t: number): number | null {
  const rail = railOf(s)
  if (!rail.segs.length) return null
  // How far along: the rail leaves out segments of no length, so by the curve itself.
  const [from, to] = ends(s, i)
  const seg = rail.segs.find((x) => x.i >= i)
  const on = (d: number) => Math.round(clamp(d / rail.length, 0, 1) * 1e6) / 1e6
  if (seg?.i !== i) return on(seg?.from ?? rail.length)
  const k = Math.min(STEPS - 1, Math.floor(t * STEPS))
  // On a straight one `t` is the share of its length already.
  const d = !from.out && !to.in ? t * seg.run[STEPS] : seg.run[k] + (seg.run[k + 1] - seg.run[k]) * (t * STEPS - k)
  return on(seg.from + d)
}

/** What a pointer going by needs of a shape: its line, and the box its widest place could reach. Kept, as shapes stay as they are between edits. */
const seen = new WeakMap<object, { v: Varied; box: Box } | null>()
function known(shape: ShownPath) {
  let k = seen.get(shape)
  if (k === undefined) {
    const v = lineOf(shape)
    const b = v && pathBounds(v.line)
    const most = v ? Math.max(v.stroke / 2, ...v.points.flatMap((w) => [w.l, w.r])) : 0
    k = v && b ? { v, box: { x: b.x - most, y: b.y - most, w: b.w + 2 * most, h: b.h + 2 * most } } : null
    seen.set(shape, k)
  }
  return k
}

/** The topmost line of `shapes` under `p`, or within `reach` of it, and where along it; a width point nearby counts as the place. */
export function widthSpot(shapes: readonly ShownPath[], p: Pt, reach: number): WidthSpot | null {
  for (const shape of [...shapes].reverse()) {
    const k = known(shape)
    if (!k || p.x < k.box.x - reach || p.y < k.box.y - reach || p.x > k.box.x + k.box.w + reach || p.y > k.box.y + k.box.h + reach) continue
    const { v } = k
    const on = alongLine(v, p)
    if (!on) continue
    const spot = spotAt(shape.id, v, on.sub, on.at)
    if (!spot || on.dist > Math.max(spot.l, spot.r) + reach) continue
    const near = v.points
      .map((w, i) => ({ i, at: w.sub === on.sub ? spotAt(shape.id, v, w.sub, w.at, i) : null }))
      .filter((x) => x.at && len(sub2(x.at.p, spot.p)) <= reach)
      .sort((a, b) => len(sub2(a.at!.p, spot.p)) - len(sub2(b.at!.p, spot.p)))[0]
    return near ? near.at : spot
  }
  return null
}

/** The line with `point` at a place (`index`: in place of the one there), and that point's index. */
export function withPoint(v: Varied, point: WidthPoint, index: number | null): { v: Varied; index: number } {
  const points = index === null ? [...v.points, point] : v.points.map((p, i) => (i === index ? point : p))
  return { v: { ...v, points }, index: index ?? points.length - 1 }
}

/**
 * A drag from `from` to `to` that began on `spot`. Out from the line, it widens
 * there, and back narrows, both sides alike or (`one`) just the side it's on.
 * From the middle of a width point, it slides that along the line, or (`one`) a copy of it.
 */
export function widthDrag(spot: WidthSpot, from: Pt, to: Pt, reach: number, one: boolean): { v: Varied; index: number } {
  const off = (q: Pt) => (q.x - spot.p.x) * spot.n.x + (q.y - spot.p.y) * spot.n.y
  const { sub, at, l, r, index } = spot
  if (index !== null && len(sub2(from, spot.p)) <= reach / 2) {
    const on = alongLine(spot.v, to, sub)
    return withPoint(spot.v, { sub, at: on?.at ?? at, l, r }, one ? null : index)
  }
  const [a, b] = [off(from), off(to)]
  // Begun on the line itself: out is whichever way it goes.
  const left = Math.abs(a) > Math.min(reach / 4, Math.max(l, r) / 4) ? a > 0 : b > a
  const more = left ? b - a : a - b
  const wider = (w: number) => Math.round(Math.max(0, w + more) * 1000) / 1000
  return withPoint(spot.v, { sub, at, l: one && !left ? l : wider(l), r: one && left ? r : wider(r) }, index)
}
