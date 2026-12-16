/**
 * Shape fitting: recognise a closed outline as a circle, an ellipse, a
 * (rounded) rectangle, a regular polygon or a regular star, and draw that shape exactly.
 *
 * Only closed chains are candidates: an outline with a single neighbour all the
 * way round, so replacing its curves changes both sides of the edge together
 * and shapes still tile. The parameters come from the pixel region itself, not
 * from guesses at corners: its area, centroid and second moments (exact for a
 * pixel outline, and unbiased by the staircase) give an ellipse's axes and
 * angle, a rectangle's sides and a polygon's size directly. Each candidate is
 * then checked against the outline (the midpoints of its pixel edges, which sit
 * within ~0.35 px of a true edge) and accepted only if it fits closely
 * everywhere, so a blob that is nearly round stays a fitted curve.
 *
 * Exact here means exactly the fitted geometry: lines meet at true right angles
 * or a regular polygon's angles, and an ellipse is its four standard quarter
 * arcs (within 0.03% of the radius of a true ellipse).
 */
import type { Cubic } from './fit'
import type { Pt } from './path'
import { hypot2 } from './hypot'

export type ShapeKind = 'circle' | 'ellipse' | 'rectangle' | 'rounded-rectangle' | 'polygon' | 'star'

/** How closely an outline must follow a shape: RMS and worst distance, in px, of its pixel-edge midpoints. */
const MAX_RMS = 0.3
const MAX_OFF = 0.85
/**
 * A candidate within these looser limits isn't taken on trust: it's drawn,
 * and kept only if it's as close to the region as the free fit (#147). A
 * small hexagon's pixel edges stray further from its true sides than a big
 * one's, so the strict limits turned it down, and its free fit came out lumpy.
 */
const LOOSE_RMS = 0.5
const LOOSE_OFF = 1.4
type Gate = { rms: number; off: number }
const STRICT: Gate = { rms: MAX_RMS, off: MAX_OFF }
const LOOSE: Gate = { rms: LOOSE_RMS, off: LOOSE_OFF }
/** An ellipse whose axes differ by less than this is drawn as a circle. */
const ROUND = 0.015
const KAPPA = 0.5522847498307936 // handle length of a quarter circle, per unit radius

type Frame = { cx: number; cy: number; area: number; m20: number; m02: number; m11: number }

/** Area, centroid and central second moments (per unit area) of a closed polygon. */
function moments(pts: Pt[]): Frame | null {
  let a = 0
  let sx = 0
  let sy = 0
  let sxx = 0
  let syy = 0
  let sxy = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    const c = p.x * q.y - q.x * p.y
    a += c
    sx += (p.x + q.x) * c
    sy += (p.y + q.y) * c
    sxx += (p.x * p.x + p.x * q.x + q.x * q.x) * c
    syy += (p.y * p.y + p.y * q.y + q.y * q.y) * c
    sxy += (p.x * q.y + 2 * p.x * p.y + 2 * q.x * q.y + q.x * p.y) * c
  }
  a /= 2
  if (Math.abs(a) < 1) return null
  const cx = sx / (6 * a)
  const cy = sy / (6 * a)
  return {
    cx,
    cy,
    area: Math.abs(a),
    m20: sxx / (12 * a) - cx * cx,
    m02: syy / (12 * a) - cy * cy,
    m11: sxy / (24 * a) - cx * cy,
  }
}

/** The principal axes: the larger and smaller variance and the angle of the larger. */
function principal(f: Frame) {
  const d = hypot2((f.m20 - f.m02) / 2, f.m11)
  const mid = (f.m20 + f.m02) / 2
  return { big: mid + d, small: mid - d, angle: 0.5 * Math.atan2(2 * f.m11, f.m20 - f.m02) }
}

/** The midpoint of every unit pixel edge of a crack outline: within ~0.35 px of the true edge. */
function midpoints(pts: Pt[]): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const n = Math.max(1, Math.round(hypot2(b.x - a.x, b.y - a.y)))
    for (let s = 0; s < n; s++) out.push({ x: a.x + ((b.x - a.x) * (s + 0.5)) / n, y: a.y + ((b.y - a.y) * (s + 0.5)) / n })
  }
  return out
}

/** Whether every point is close to a shape, given its distance function: within `gate`. */
function fits(points: Pt[], distance: (p: Pt) => number, gate: Gate) {
  let sum = 0
  for (const p of points) {
    const d = Math.abs(distance(p))
    if (d > gate.off) return false
    sum += d * d
  }
  return Math.sqrt(sum / points.length) <= gate.rms
}

/** Into a frame centred on (cx, cy) and turned by `angle`. */
const local = (p: Pt, cx: number, cy: number, cos: number, sin: number) => {
  const dx = p.x - cx
  const dy = p.y - cy
  return { u: dx * cos + dy * sin, v: -dx * sin + dy * cos }
}
const world = (u: number, v: number, cx: number, cy: number, cos: number, sin: number): Pt => ({ x: cx + u * cos - v * sin, y: cy + u * sin + v * cos })

const lineTo = (a: Pt, b: Pt): Cubic => [a, { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 }, { x: a.x + ((b.x - a.x) * 2) / 3, y: a.y + ((b.y - a.y) * 2) / 3 }, b]

/** A quarter arc of an axis-aligned ellipse in the local frame, from angle t to t + 90°. */
function quarter(cx: number, cy: number, cos: number, sin: number, a: number, b: number, ox: number, oy: number, t: number): Cubic {
  const c0 = Math.cos(t)
  const s0 = Math.sin(t)
  const c1 = Math.cos(t + Math.PI / 2)
  const s1 = Math.sin(t + Math.PI / 2)
  const p = (u: number, v: number) => world(ox + u, oy + v, cx, cy, cos, sin)
  return [p(a * c0, b * s0), p(a * c0 - KAPPA * a * s0, b * s0 + KAPPA * b * c0), p(a * c1 + KAPPA * a * s1, b * s1 - KAPPA * b * c1), p(a * c1, b * s1)]
}

const signedArea = (cubics: Cubic[]) => cubics.reduce((s, [a, , , d]) => s + a.x * d.y - d.x * a.y, 0)
const reversed = (cubics: Cubic[]): Cubic[] => cubics.map(([a, b, c, d]) => [d, c, b, a] as Cubic).reverse()

/**
 * The exact shape a closed crack outline is, if it is one, as cubics running
 * the same way round as the outline; otherwise null. `corners` are the corner
 * points the fitter found on it (a polygon's vertices; usually none for a round shape).
 */
export function fitShape(pts: Pt[], corners: Pt[], gate: 'strict' | 'loose' = 'strict'): { kind: ShapeKind; cubics: Cubic[] } | null {
  const f = moments(pts)
  if (!f) return null
  const mids = midpoints(pts)
  const p = principal(f)
  const g = gate === 'loose' ? LOOSE : STRICT
  // Corners first; but the ends of a narrow ellipse can read as corners, so
  // the round shapes are tried whatever was found.
  const shape = (corners.length >= 3 ? withCorners(f, corners, mids, g) : null) ?? roundShape(f, p, mids, g)
  if (!shape) return null
  // A small regular polygon (a hexagon a few pixels across) has a circle's
  // moments, and its corners are too blunt in pixels to find, so it passes as
  // a circle. Draw it as each polygon too, and keep the one that covers the
  // region clearly better (#147).
  if (shape.kind === 'circle' && f.area < Math.PI * POLYGON_MAX_R ** 2) {
    const apart = apartFrom(pts)
    const poly = regularByArea(f, apart)
    if (poly && poly.apart < POLYGON_WINS * apart(circlePoints(shape.cubics))) shape.kind = 'polygon', (shape.cubics = poly.vertices.map((a, i) => lineTo(a, poly.vertices[(i + 1) % poly.vertices.length])))
  }
  // Same direction round as the outline, so holes stay holes.
  let area = 0
  for (let i = 0; i < pts.length; i++) area += pts[i].x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * pts[i].y
  if (Math.sign(signedArea(shape.cubics)) !== Math.sign(area)) shape.cubics = reversed(shape.cubics)
  return shape
}

/** A polygon replaces a circle only if it's off the region by less than this share of the circle's area apart. */
const POLYGON_WINS = 0.6
/**
 * Past this radius (px) a polygon's corners are sharp enough for the fitter to
 * find, so the search (which costs about R² per try) isn't needed.
 */
const POLYGON_MAX_R = 16

const circlePoints = (cubics: Cubic[]) =>
  cubics.flatMap(([a, b, c, d]) =>
    Array.from({ length: 16 }, (_, k) => {
      const t = k / 16
      const u = 1 - t
      return { x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x, y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y }
    }),
  )

/**
 * The regular polygon (3 to 8 sides) of the region's area and centroid that
 * covers it best, turned to fit by trying its angle in steps; and how far
 * apart it is from the region, in px² (`apart`, the region's `apartFrom`).
 */
function regularByArea(f: Frame, apart: (a: Pt[]) => number): { vertices: Pt[]; apart: number } | null {
  let best: { vertices: Pt[]; apart: number } | null = null
  for (let k = 3; k <= 8; k++) {
    const step = (2 * Math.PI) / k
    const R = Math.sqrt((2 * f.area) / (k * Math.sin(step)))
    if (R < 2.5) continue
    const at = (phase: number) => Array.from({ length: k }, (_, i) => ({ x: f.cx + R * Math.cos(phase + i * step), y: f.cy + R * Math.sin(phase + i * step) }))
    // Coarse turns, then finer round the best.
    let phase = 0
    let least = Infinity
    for (const [from, span, n] of [
      [0, step, 24],
      [-step / 24, step / 12, 12],
    ] as const) {
      const base = phase
      for (let j = 0; j < n; j++) {
        const t = (from === 0 ? 0 : base) + from + (span * j) / n
        const e = apart(at(t))
        if (e < least) {
          least = e
          phase = t
        }
      }
    }
    if (!best || least < best.apart) best = { vertices: at(phase), apart: least }
  }
  return best
}

function roundShape(f: Frame, p: ReturnType<typeof principal>, mids: Pt[], g: Gate): { kind: ShapeKind; cubics: Cubic[] } | null {
  const cos = Math.cos(p.angle)
  const sin = Math.sin(p.angle)
  // An ellipse with semi-axes a, b has variances a²/4 and b²/4.
  let a = 2 * Math.sqrt(Math.max(0, p.big))
  let b = 2 * Math.sqrt(Math.max(0, p.small))
  if (b >= 2.5) {
    const circle = (a - b) / a < ROUND
    if (circle) a = b = Math.sqrt(f.area / Math.PI)
    // Sampson distance to the ellipse: the implicit function over its gradient.
    const off = (q: Pt) => {
      const { u, v } = local(q, f.cx, f.cy, cos, sin)
      const F = (u * u) / (a * a) + (v * v) / (b * b) - 1
      const g = 2 * hypot2(u / (a * a), v / (b * b))
      return g > 1e-12 ? F / g : Infinity
    }
    if (fits(mids, off, g)) {
      const cubics = [0, 1, 2, 3].map((k) => quarter(f.cx, f.cy, cos, sin, a, b, 0, 0, (k * Math.PI) / 2))
      return { kind: circle ? 'circle' : 'ellipse', cubics }
    }
  }

  // A rounded rectangle: its sides from the outline's extent along the
  // principal axes, its corner radius from how much area the corners lose.
  let hw = 0
  let hh = 0
  for (const q of mids) {
    const { u, v } = local(q, f.cx, f.cy, cos, sin)
    hw = Math.max(hw, Math.abs(u))
    hh = Math.max(hh, Math.abs(v))
  }
  const lost = 4 * hw * hh - f.area
  if (lost <= 0) return null
  const r = Math.sqrt(lost / (4 - Math.PI))
  if (r < 1.5 || hw - r < 1.5 || hh - r < 1.5) return null
  const off = (q: Pt) => {
    const { u, v } = local(q, f.cx, f.cy, cos, sin)
    const qx = Math.abs(u) - (hw - r)
    const qy = Math.abs(v) - (hh - r)
    return hypot2(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
  }
  if (!fits(mids, off, g)) return null
  const at = (u: number, v: number) => world(u, v, f.cx, f.cy, cos, sin)
  const iw = hw - r
  const ih = hh - r
  const cubics: Cubic[] = []
  // Clockwise on screen from the top of the right side: side, corner, side, corner…
  const corners: [number, number, number][] = [
    [iw, ih, 0],
    [-iw, ih, Math.PI / 2],
    [-iw, -ih, Math.PI],
    [iw, -ih, (3 * Math.PI) / 2],
  ]
  corners.forEach(([ox, oy, t], k) => {
    const arc = quarter(f.cx, f.cy, cos, sin, r, r, ox, oy, t)
    if (k === 0) cubics.push(lineTo(at(hw, -ih), arc[0]))
    else cubics.push(lineTo(cubics[cubics.length - 1][3], arc[0]))
    cubics.push(arc)
  })
  // The last arc ends where the first side starts.
  return { kind: 'rounded-rectangle', cubics }
}

function withCorners(f: Frame, corners: Pt[], mids: Pt[], g: Gate): { kind: ShapeKind; cubics: Cubic[] } | null {
  const k = corners.length
  if (k < 3 || k > 2 * STAR_POINTS) return null
  // Corners in order round the centre.
  const angles = corners.map((c) => Math.atan2(c.y - f.cy, c.x - f.cx))

  if (k === 4) {
    // A rectangle's angle from its sides (mod 90°), so a square, whose
    // moments have no preferred axis, still gets one; its size from the moments.
    let sx = 0
    let sy = 0
    for (let i = 0; i < 4; i++) {
      const a = corners[i]
      const b = corners[(i + 1) % 4]
      const t = 4 * Math.atan2(b.y - a.y, b.x - a.x)
      sx += Math.cos(t)
      sy += Math.sin(t)
    }
    const angle = Math.atan2(sy, sx) / 4
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    // Variances along that angle: a w × h rectangle has w²/12 and h²/12.
    const vu = f.m20 * cos * cos + 2 * f.m11 * cos * sin + f.m02 * sin * sin
    const vv = f.m20 * sin * sin - 2 * f.m11 * cos * sin + f.m02 * cos * cos
    const hw = Math.sqrt(3 * vu)
    const hh = Math.sqrt(3 * vv)
    if (hw < 1.5 || hh < 1.5) return null
    const off = (q: Pt) => {
      const { u, v } = local(q, f.cx, f.cy, cos, sin)
      const qx = Math.abs(u) - hw
      const qy = Math.abs(v) - hh
      return hypot2(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0)
    }
    if (!fits(mids, off, g)) return null
    const c = [world(hw, -hh, f.cx, f.cy, cos, sin), world(hw, hh, f.cx, f.cy, cos, sin), world(-hw, hh, f.cx, f.cy, cos, sin), world(-hw, -hh, f.cx, f.cy, cos, sin)]
    return { kind: 'rectangle', cubics: c.map((a, i) => lineTo(a, c[(i + 1) % 4])) }
  }

  const star = k >= 6 && k % 2 === 0 ? regularStar(f, corners, angles, mids, g) : null
  if (star) return star
  if (k > 12) return null

  // A regular polygon: corners equally far out and equally spaced round the
  // centroid. Its size from the area (A = ½ k R² sin(360°/k)), its turn from the corners.
  const step = (2 * Math.PI) / k
  const R = Math.sqrt((2 * f.area) / (k * Math.sin(step)))
  if (R < 4) return null
  for (const c of corners) if (Math.abs(hypot2(c.x - f.cx, c.y - f.cy) - R) > Math.max(1, 0.04 * R)) return null
  let sx = 0
  let sy = 0
  for (const a of angles) {
    sx += Math.cos(a * k)
    sy += Math.sin(a * k)
  }
  const phase = Math.atan2(sy, sx) / k
  const vertices = Array.from({ length: k }, (_, i) => ({ x: f.cx + R * Math.cos(phase + i * step), y: f.cy + R * Math.sin(phase + i * step) }))
  const off = (q: Pt) => {
    // Distance to the nearest side.
    let best = Infinity
    for (let i = 0; i < k; i++) {
      const a = vertices[i]
      const b = vertices[(i + 1) % k]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy)))
      best = Math.min(best, hypot2(q.x - a.x - t * dx, q.y - a.y - t * dy))
    }
    return best
  }
  if (!fits(mids, off, g)) return null
  return { kind: 'polygon', cubics: vertices.map((a, i) => lineTo(a, vertices[(i + 1) % k])) }
}

/** A star has at most this many points, and its inner corners lie within this share of the way out to its points. */
const STAR_POINTS = 8
const STAR_INNER = 0.8

/**
 * A regular star: corners by turns far out (its points) and near (between them), each kind equally far from the
 * centroid, all equally spaced round it. Its two radii from the corners, scaled together to the region's area
 * (A = n · R · r · sin(180°/n)); its turn from the points.
 */
function regularStar(f: Frame, corners: Pt[], angles: number[], mids: Pt[], g: Gate): { kind: ShapeKind; cubics: Cubic[] } | null {
  const k = corners.length
  const n = k / 2
  const order = corners.map((_, i) => i).sort((a, b) => angles[a] - angles[b])
  const far = order.map((i) => hypot2(corners[i].x - f.cx, corners[i].y - f.cy))
  // Which half are the points: the corners at even places or at odd ones.
  let even = 0
  let odd = 0
  for (let i = 0; i < k; i++) i % 2 ? (odd += far[i]) : (even += far[i])
  const first = even > odd ? 0 : 1
  let R = Math.max(even, odd) / n
  let r = Math.min(even, odd) / n
  if (r > STAR_INNER * R || r < 1.5 || R < 4) return null
  for (let i = 0; i < k; i++) if (Math.abs(far[i] - (i % 2 === first ? R : r)) > Math.max(1, 0.04 * R)) return null
  const scale = Math.sqrt(f.area / (n * R * r * Math.sin(Math.PI / n)))
  if (Math.abs(scale - 1) > 0.1) return null
  R *= scale
  r *= scale
  // The turn: each point n-fold, each inner corner too (half a step on).
  const step = Math.PI / n
  let sx = 0
  let sy = 0
  for (let i = 0; i < k; i++) {
    const a = (angles[order[i]] - (i % 2 === first ? 0 : step)) * n
    sx += Math.cos(a)
    sy += Math.sin(a)
  }
  const phase = Math.atan2(sy, sx) / n
  const vertices = Array.from({ length: k }, (_, i) => {
    const far = i % 2 === 0 ? R : r
    return { x: f.cx + far * Math.cos(phase + i * step), y: f.cy + far * Math.sin(phase + i * step) }
  })
  const off = (q: Pt) => {
    let best = Infinity
    for (let i = 0; i < k; i++) {
      const a = vertices[i]
      const b = vertices[(i + 1) % k]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy)))
      best = Math.min(best, hypot2(q.x - a.x - t * dx, q.y - a.y - t * dy))
    }
    return best
  }
  if (!fits(mids, off, g)) return null
  return { kind: 'star', cubics: vertices.map((a, i) => lineTo(a, vertices[(i + 1) % k])) }
}

/**
 * The area, in px², where two closed outlines differ (one covers and the other
 * doesn't): each scanned in rows a quarter of a pixel apart, by where its
 * edges cross the row (even-odd). How well a fit draws a region, measured the
 * way it will be seen.
 */
export function areaApart(a: Pt[], b: Pt[]): number {
  return apartFrom(b)(a)
}

/** Rows a quarter of a pixel apart: row m runs at y = (m + 0.5) / ROWS. */
const ROWS = 4
const rowY = (m: number) => (m + 0.5) / ROWS

/** Where a closed outline's edges cross each row: row m0 + j's crossings are `xs[at[j]]` up to `xs[at[j + 1]]`, sorted. */
type Crossings = { m0: number; rows: number; at: Int32Array; xs: Float64Array }

/** The rows with lo <= y < hi, the edge from p to q's: those where exactly one end is above the row. From the first, or m0 if later. */
function firstRow(lo: number, m0: number) {
  let m = Math.max(m0, Math.ceil(lo * ROWS - 0.5) - 1)
  while (rowY(m) < lo) m++
  return m
}

/**
 * `poly`'s crossings, in `into` (grown as needed) or new arrays. Each edge is handed to the rows it crosses, so the work
 * is edges plus crossings, not rows times edges; counted first, then filled, so a try allocates little (a row's ends).
 */
function crossings(poly: Pt[], into?: Crossings): Crossings {
  let y0 = Infinity
  let y1 = -Infinity
  for (const p of poly) {
    if (p.y < y0) y0 = p.y
    if (p.y > y1) y1 = p.y
  }
  const m0 = Math.floor(y0 * ROWS)
  const rows = y1 > y0 ? Math.floor(y1 * ROWS) - m0 + 1 : 0
  let at = into?.at
  if (!at || at.length < rows + 1) at = new Int32Array(rows + 1)
  at.fill(0, 0, rows + 1)
  let total = 0
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]
    const q = poly[(i + 1) % poly.length]
    if (p.y === q.y) continue
    const hi = Math.max(p.y, q.y)
    for (let m = firstRow(Math.min(p.y, q.y), m0); rowY(m) < hi; m++) at[m - m0 + 1]++, total++
  }
  for (let j = 0; j < rows; j++) at[j + 1] += at[j]
  let xs = into?.xs
  if (!xs || xs.length < total) xs = new Float64Array(Math.max(total, 2 * (xs?.length ?? 0)))
  // Filled from each row's end down, then each row put in order (a handful each: insertion sort).
  const end = at.slice(1, rows + 1)
  for (let i = poly.length - 1; i >= 0; i--) {
    const p = poly[i]
    const q = poly[(i + 1) % poly.length]
    if (p.y === q.y) continue
    const hi = Math.max(p.y, q.y)
    for (let m = firstRow(Math.min(p.y, q.y), m0); rowY(m) < hi; m++) xs[--end[m - m0]] = p.x + ((rowY(m) - p.y) * (q.x - p.x)) / (q.y - p.y)
  }
  for (let j = 0; j < rows; j++)
    for (let k = at[j] + 1; k < at[j + 1]; k++) {
      const x = xs[k]
      let l = k - 1
      for (; l >= at[j] && xs[l] > x; l--) xs[l + 1] = xs[l]
      xs[l + 1] = x
    }
  if (!into) return { m0, rows, at, xs }
  into.m0 = m0
  into.rows = rows
  into.at = at
  into.xs = xs
  return into
}

/** The crossings of the outline tried last, reused for the next: `apartFrom`'s tries allocate little. */
const tried: Crossings = { m0: 0, rows: 0, at: new Int32Array(64), xs: new Float64Array(256) }

/**
 * `areaApart(a, b)` as a function of `a`, `b` scanned once: a fit tried at many turns against one region
 * (`regularByArea`, 200-odd tries a dot) scans the region once, not once a try.
 */
export function apartFrom(b: Pt[]): (a: Pt[]) => number {
  const B = crossings(b)
  return (a) => {
    const A = crossings(a, tried)
    // Only the sides that have rows: an empty outline's m0 is Infinity.
    if (!A.rows && !B.rows) return 0
    const from = !A.rows ? B.m0 : !B.rows ? A.m0 : Math.min(A.m0, B.m0)
    const to = !A.rows ? B.m0 + B.rows : !B.rows ? A.m0 + A.rows : Math.max(A.m0 + A.rows, B.m0 + B.rows)
    const { xs: xa } = A
    const { xs: xb } = B
    let sum = 0
    for (let m = from; m < to; m++) {
      const ja = m - A.m0
      const jb = m - B.m0
      let i = ja >= 0 && ja < A.rows ? A.at[ja] : 0
      const ia = ja >= 0 && ja < A.rows ? A.at[ja + 1] : 0
      let j = jb >= 0 && jb < B.rows ? B.at[jb] : 0
      const ib = jb >= 0 && jb < B.rows ? B.at[jb + 1] : 0
      // Walk the row, a's crossings first where the two meet: inside a, inside b, and add the length where exactly one is.
      let inA = false
      let inB = false
      while (i < ia || j < ib) {
        let x: number
        if (j >= ib || (i < ia && xa[i] <= xb[j])) {
          x = xa[i++]
          inA = !inA
        } else {
          x = xb[j++]
          inB = !inB
        }
        if (inA !== inB && (i < ia || j < ib)) sum += (j >= ib || (i < ia && xa[i] <= xb[j]) ? xa[i] : xb[j]) - x
      }
    }
    return sum / ROWS
  }
}
