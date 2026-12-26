/**
 * Small marks chosen by drawing them (#147): a star, a plus sign or a letter a few pixels across is all corners and
 * anti-aliasing, and fitted along its pixel outline it came out a blob. Its pixels say more than its outline does
 * (coverage.ts), so the simplest shapes that could have made them (a circle, an ellipse, polygons, regular ones, and the
 * curves already fitted) are each drawn, moved until they cover the pixels as nearly as they can, and the nearest is
 * kept, a simpler one winning a near tie.
 */
import { type Cubic, isFlat, line } from './fit'
import { type Rgb } from './palette'
import { type Pt } from './path'
import { hypot2 } from './hypot'
import { type Chain, crackLength } from './chains'
import { change, cover, errorOf, sharesOf, type Shares } from './coverage'

/** The loops tried, by the length of their pixel outline in the picture's own px: below, too few pixels to tell; past it, the fitter measures corners well. */
const LEAST = 14
const MOST = 180
/** The curves are near enough, and nothing else is drawn, when their squared error is under this per px of outline: a tenth of a px off the edge. */
const GOOD = 0.01
/** Else the shape kept must leave under this share of their error… */
const WINS = 0.7
/** …and take away this much (px²) for each node it has more than they do. */
const NODE = 0.1
/** The furthest (px) a corner may lie from the pixel outline beside another shape; elsewhere, a sharp point's pixels stop short of it. */
const STRAY = 1
/** What each of a shape's numbers costs, in px² of squared error, and what it costs more as the picture's noise grows (times the error left per pixel). */
const PRICE = 0.03
const NOISE_PRICE = 5
/** A polygon's most corners, and the fitted curves' most nodes for moving them to be worth the time. */
const CORNERS = 14
const CURVES = 12
/** How closely (px) the outline's turns are looked for: the closest that finds no more than CORNERS. */
const TURN_NEAR = [0.3, 0.45, 0.6, 0.8, 1]
/** The regular shapes tried: polygons by their corners, and stars by their points. */
const REGULAR = [[3, false], [5, false], [6, false], [5, true], [6, true], [4, true]] as const
/** Straight pieces a curve is drawn as. */
const STEPS = 8
function flat(cubics: Cubic[]): Pt[] {
  const out: Pt[] = []
  for (const c of cubics) {
    out.push(c[0])
    if (isFlat(c)) continue
    const [a, b, e, f] = c
    for (let k = 1; k < STEPS; k++) {
      const t = k / STEPS
      const u = 1 - t
      out.push({ x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * e.x + t * t * t * f.x, y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * e.y + t * t * t * f.y })
    }
  }
  return out
}

/** A shape by its numbers: what it draws, and the polygon it is drawn as. */
type Model = { v: number[]; draw: (v: number[]) => Cubic[]; flat?: (v: number[]) => Pt[] }
type Drawn = { model: Model; v: number[]; error: number }

/** How far a number is nudged to see what it does, and the most it may move in one step. */
const NUDGE = 0.02
/** Moves a model's numbers until its coverage is as near the image's as it gets (Levenberg–Marquardt). */
function settle(m: Model, s: Shares, rounds: number): Drawn {
  const size = s.w * s.h
  const P = m.v.length
  const pts = (v: number[]) => (m.flat ? m.flat(v) : flat(m.draw(v)))
  let v = [...m.v]
  let at = pts(v)
  // Every shape is drawn turning the same way, whichever way it runs.
  let turn = 0
  for (let k = 0; k < at.length; k++) turn += at[k].x * at[(k + 1) % at.length].y - at[(k + 1) % at.length].x * at[k].y
  // Walked with y down, a positive area takes away along a row.
  const by = turn > 0 ? -1 : 1
  const drawn = (poly: Pt[]) => {
    const got = cover(poly, s.x0, s.y0, s.w, s.h)
    if (by < 0) for (let i = 0; i < size; i++) got[i] = -got[i]
    return got
  }
  let got = drawn(at)
  let error = errorOf(got, s)
  let damp = 0.01
  while (slopes.length < P) slopes.push(new Float64Array(0))
  for (let p = 0; p < P; p++) if (slopes[p].length < size) slopes[p] = new Float64Array(size)
  const range: [number, number][] = []
  for (let round = 0; round < rounds; round++) {
    const M = Array.from({ length: P }, () => new Float64Array(P + 1))
    for (let p = 0; p < P; p++) {
      const t = [...v]
      t[p] += NUDGE
      const to = pts(t)
      if (to.length !== at.length) return { model: m, v, error }
      const [r0, r1] = (range[p] = change(at, to, s, by / NUDGE, slopes[p]))
      const J = slopes[p]
      let g = 0
      for (let i = r0 * s.w; i < r1 * s.w; i++) g += s.weight[i] * J[i] * (s.want[i] - got[i])
      M[p][P] = g
      for (let q = 0; q <= p; q++) {
        const K = slopes[q]
        let sum = 0
        for (let i = Math.max(r0, range[q][0]) * s.w; i < Math.min(r1, range[q][1]) * s.w; i++) sum += s.weight[i] * J[i] * K[i]
        M[p][q] = M[q][p] = sum
      }
    }
    let better = false
    for (let tries = 0; tries < 4 && !better; tries++) {
      const step = solve(M, damp)
      if (!step) break
      let most = 1
      for (const x of step) most = Math.max(most, Math.abs(x))
      const next = v.map((x, p) => x + step[p] / most)
      const poly = pts(next)
      const now = drawn(poly)
      const e = errorOf(now, s)
      if (e < error) {
        better = true
        const gain = error - e
        v = next
        at = poly
        got = now
        error = e
        damp = Math.max(1e-4, damp / 4)
        if (gain < 0.01 * e + 1e-4) return { model: m, v, error }
      } else damp *= 8
    }
    if (!better) break
  }
  return { model: m, v, error }
}
/** Room for how each number changes the coverage, kept between calls. */
const slopes: Float64Array[] = []

/** Solves the damped normal equations. */
function solve(M: Float64Array[], damp: number): number[] | null {
  const P = M.length
  const A = M.map((row, p) => {
    const r = Float64Array.from(row)
    r[p] += damp * (row[p] + 0.1)
    return r
  })
  for (let p = 0; p < P; p++) {
    let best = p
    for (let q = p + 1; q < P; q++) if (Math.abs(A[q][p]) > Math.abs(A[best][p])) best = q
    if (Math.abs(A[best][p]) < 1e-12) return null
    ;[A[p], A[best]] = [A[best], A[p]]
    for (let q = p + 1; q < P; q++) {
      const f = A[q][p] / A[p][p]
      if (f) for (let r = p; r <= P; r++) A[q][r] -= f * A[p][r]
    }
  }
  const x = new Array<number>(P).fill(0)
  for (let p = P - 1; p >= 0; p--) {
    let s = A[p][P]
    for (let q = p + 1; q < P; q++) s -= A[p][q] * x[q]
    x[p] = s / A[p][p]
  }
  return x
}

const pairs = (v: number[]): Pt[] => Array.from({ length: v.length / 2 }, (_, k) => ({ x: v[2 * k], y: v[2 * k + 1] }))
const polygonOf = (corners: Pt[]): Model => ({
  v: corners.flatMap((p) => [p.x, p.y]),
  flat: pairs,
  draw: (v) => pairs(v).map((a, k, all) => line(a, all[(k + 1) % all.length])),
})

/** Most a polygon's side may lean off square, in degrees, for the shape to be tried with every corner a right angle. */
const LEAN = 24
/** And the turn under which its sides are upright and level. */
const UPRIGHT = 4
/** A polygon with every side square to the next: how far out each side lies, and the turn of them all when it has one. */
function squared(corners: Pt[]): Model | null {
  const n = corners.length
  if (n < 4 || n % 2) return null
  let sx = 0
  let sy = 0
  const lean = corners.map((a, k) => {
    const b = corners[(k + 1) % n]
    const t = Math.atan2(b.y - a.y, b.x - a.x)
    const l = hypot2(b.x - a.x, b.y - a.y)
    sx += l * Math.cos(4 * t)
    sy += l * Math.sin(4 * t)
    return t
  })
  const turn = Math.atan2(sy, sx) / 4
  const about = corners.reduce((s, p) => ({ x: s.x + p.x / n, y: s.y + p.y / n }), { x: 0, y: 0 })
  // Which way each side runs, along (0) or across (1): by turns all the way round.
  const ways = lean.map((t) => {
    const q = (t - turn) / (Math.PI / 2)
    return Math.abs(q - Math.round(q)) * 90 > LEAN ? -1 : Math.abs(Math.round(q)) % 2
  })
  if (ways.some((x, k) => x < 0 || x === ways[(k + 1) % n])) return null
  const free = Math.abs(turn) * (180 / Math.PI) > UPRIGHT
  const c = free ? Math.cos(turn) : 1
  const z = free ? Math.sin(turn) : 0
  const v = corners.map((a, k) => {
    const b = corners[(k + 1) % n]
    const x = (a.x + b.x) / 2 - about.x
    const y = (a.y + b.y) / 2 - about.y
    return ways[k] ? x * c + y * z : -x * z + y * c
  })
  if (free) v.push(turn * TURN)
  const flat = (u: number[]) => {
    const cos = free ? Math.cos(u[n] / TURN) : 1
    const sin = free ? Math.sin(u[n] / TURN) : 0
    return ways.map((way, k) => {
      const before = u[(k - 1 + n) % n]
      const x = way ? u[k] : before
      const y = way ? before : u[k]
      return { x: about.x + x * cos - y * sin, y: about.y + x * sin + y * cos }
    })
  }
  return { v, flat, draw: (u) => flat(u).map((a, k, all) => line(a, all[(k + 1) % n])) }
}
/** A turn is counted in this many-th parts of a radian, so a nudge to it moves a small shape about as far as one to its size. */
const TURN = 8

/** A regular star of `n` points, or (one radius) a regular polygon of `n` corners: middle, turn, and how far out its corners lie. */
function regular(n: number, star: boolean, x: number, y: number, out: number, turn: number): Model {
  const k = star ? 2 * n : n
  const flat = (u: number[]) => Array.from({ length: k }, (_, i) => {
    const r = star && i % 2 ? u[4] : u[2]
    const t = u[3] / TURN + (i * 2 * Math.PI) / k
    return { x: u[0] + r * Math.cos(t), y: u[1] + r * Math.sin(t) }
  })
  return { v: star ? [x, y, out, turn * TURN, out / 2] : [x, y, out, turn * TURN], flat, draw: (u) => flat(u).map((a, i, all) => line(a, all[(i + 1) % k])) }
}

const KAPPA = 0.5522847498307936
/** An ellipse by its middle, two half axes and turn; a circle by its middle and radius. */
const ellipse = (v: number[]): Cubic[] => {
  const [cx, cy, a, b, t] = v.length === 3 ? [v[0], v[1], v[2], v[2], 0] : v
  const c = Math.cos(t)
  const s = Math.sin(t)
  const at = (x: number, y: number) => ({ x: cx + a * x * c - b * y * s, y: cy + a * x * s + b * y * c })
  return [0, 1, 2, 3].map((k) => {
    const [p, q] = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ][k]
    const [r, u] = [-q, p]
    return [at(p, q), at(p + KAPPA * r, q + KAPPA * u), at(r + KAPPA * p, u + KAPPA * q), at(r, u)] as Cubic
  })
}

/** The middle of every step of a pixel outline, moved across it to where the pixels are half covered. */
function halfway(s: Shares, pts: Pt[]): Pt[] {
  // Enlarged, the steps are smaller than the picture's own pixels, and lie there already.
  if (s.block > 1) return pts.map((p, k) => ({ x: (p.x + pts[(k + 1) % pts.length].x) / 2 / s.block, y: (p.y + pts[(k + 1) % pts.length].y) / 2 / s.block }))
  const at = (x: number, y: number) => {
    const i = x - s.x0
    const j = y - s.y0
    return i < 0 || j < 0 || i >= s.w || j >= s.h ? 0 : s.want[j * s.w + i]
  }
  const out: Pt[] = []
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k]
    const b = pts[(k + 1) % pts.length]
    const L = Math.abs(b.x - a.x) + Math.abs(b.y - a.y)
    const dx = Math.sign(b.x - a.x)
    const dy = Math.sign(b.y - a.y)
    for (let t = 0; t < L; t++) {
      const mx = a.x + dx * (t + 0.5)
      const my = a.y + dy * (t + 0.5)
      const l = at(Math.floor(mx + dy / 2), Math.floor(my - dx / 2))
      const r = at(Math.floor(mx - dy / 2), Math.floor(my + dx / 2))
      const e = Math.max(-0.5, Math.min(0.5, l > r ? l + r - 1 : -(l + r - 1)))
      out.push({ x: mx - dy * e, y: my + dx * e })
    }
  }
  return out
}

const off = (p: Pt, a: Pt, b: Pt) => {
  const l = hypot2(b.x - a.x, b.y - a.y)
  return l < 1e-9 ? hypot2(p.x - a.x, p.y - a.y) : Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / l
}

/** The points of a loop it turns at: split from its two furthest apart until all lie within `near` of a side. */
function turnsOf(pts: Pt[], near: number): Pt[] {
  const n = pts.length
  const far = (from: Pt) => pts.reduce((b, p, i) => (hypot2(p.x - from.x, p.y - from.y) > hypot2(pts[b].x - from.x, pts[b].y - from.y) ? i : b), 0)
  const a = far(pts[0])
  const keep = new Set([a, far(pts[a])])
  const split = (from: number, to: number) => {
    const span = (to - from + n) % n
    let best = near
    let at = -1
    for (let k = 1; k < span; k++) {
      const i = (from + k) % n
      const d = off(pts[i], pts[from], pts[to])
      if (d > best) [best, at] = [d, i]
    }
    if (at < 0) return
    keep.add(at)
    split(from, at)
    split(at, to)
  }
  const [p, q] = [...keep]
  split(p, q)
  split(q, p)
  return [...keep].sort((x, y) => x - y).map((i) => pts[i])
}

/** The curves already fitted, as numbers to move: each node, and each curve's handles (one line through a smooth node). */
function curvesOf(cubics: Cubic[]): Model | null {
  const n = cubics.length
  if (n < 2 || n > CURVES) return null
  const v: number[] = []
  type Node = { at: number; in: number; out: number; smooth: number }
  const flats = cubics.map(isFlat)
  const nodes: Node[] = cubics.map((c, k) => {
    const before = cubics[(k - 1 + n) % n]
    const node: Node = { at: v.push(c[0].x, c[0].y) - 2, in: -1, out: -1, smooth: -1 }
    const i = { x: before[3].x - before[2].x, y: before[3].y - before[2].y }
    const o = { x: c[1].x - c[0].x, y: c[1].y - c[0].y }
    const li = hypot2(i.x, i.y)
    const lo = hypot2(o.x, o.y)
    const curvedIn = !flats[(k - 1 + n) % n]
    const curvedOut = !flats[k]
    if (curvedIn && curvedOut && li > 0.05 && lo > 0.05 && (i.x * o.x + i.y * o.y) / (li * lo) > 0.97) node.smooth = v.push(Math.atan2(i.y / li + o.y / lo, i.x / li + o.x / lo), li, lo) - 3
    else {
      if (curvedIn) node.in = v.push(-i.x, -i.y) - 2
      if (curvedOut) node.out = v.push(o.x, o.y) - 2
    }
    return node
  })
  return {
    v,
    draw: (u) =>
      nodes.map((a, k) => {
        const b = nodes[(k + 1) % n]
        const p = { x: u[a.at], y: u[a.at + 1] }
        const q = { x: u[b.at], y: u[b.at + 1] }
        if (flats[k]) return line(p, q)
        const h1 = a.smooth >= 0 ? { x: p.x + Math.cos(u[a.smooth]) * u[a.smooth + 2], y: p.y + Math.sin(u[a.smooth]) * u[a.smooth + 2] } : { x: p.x + u[a.out], y: p.y + u[a.out + 1] }
        const h2 = b.smooth >= 0 ? { x: q.x - Math.cos(u[b.smooth]) * u[b.smooth + 1], y: q.y - Math.sin(u[b.smooth]) * u[b.smooth + 1] } : { x: q.x + u[b.in], y: q.y + u[b.in + 1] }
        return [p, h1, h2, q] as Cubic
      }),
  }
}

/** Cubics `by` times the size. */
const resized = (cubics: Cubic[], by: number) => cubics.map((c) => c.map((p) => ({ x: p.x * by, y: p.y * by })) as Cubic)

/** The shapes tried for what a loop covers, each settled. */
function shapesFor(s: Shares, outline: Pt[], fitted: Cubic[], free: number, exact: boolean): Drawn[] {
  const tries: Drawn[] = []
  const curves = curvesOf(fitted)
  if (curves) tries.push(settle(curves, s, 8))
  // Polygons: the outline's turns found closely and settled, then a corner fewer at a time.
  let corners: Pt[] = []
  for (const near of TURN_NEAR) {
    corners = turnsOf(outline, near)
    if (corners.length <= CORNERS) break
  }
  const polygons: Drawn[] = []
  if (corners.length >= 3 && corners.length <= CORNERS) {
    polygons.push(settle(polygonOf(corners), s, 6))
    for (;;) {
      const at = pairs(polygons[polygons.length - 1].v)
      if (at.length <= 3 || polygons[polygons.length - 1].error > free) break
      // The corner whose going changes the drawing least.
      let least = 0
      let small = Infinity
      for (let k = 0; k < at.length; k++) {
        const a = at[(k - 1 + at.length) % at.length]
        const b = at[(k + 1) % at.length]
        const area = Math.abs((at[k].x - a.x) * (b.y - a.y) - (at[k].y - a.y) * (b.x - a.x))
        if (area < small) [small, least] = [area, k]
      }
      polygons.push(settle(polygonOf(at.filter((_, k) => k !== least)), s, 3))
    }
    tries.push(...polygons)
  }
  if (!exact) return tries
  // The same corners, square to each other.
  for (const p of polygons) {
    const model = p.error < free ? squared(pairs(p.v)) : null
    if (model) tries.push(settle(model, s, 8))
  }
  // Round shapes, from the area, the middle and the spread of what is covered.
  const m = spread(s)
  tries.push(settle({ v: [m.x, m.y, Math.sqrt(m.area / Math.PI)], draw: ellipse }, s, 6))
  tries.push(settle({ v: [m.x, m.y, 2 * Math.sqrt(m.big), 2 * Math.sqrt(Math.max(0.1, m.small)), m.angle], draw: ellipse }, s, 8))
  // Regular ones, turned to the outline's furthest point: each barely moved, and only the nearest settled.
  const from = (p: Pt) => hypot2(p.x - m.x, p.y - m.y)
  const far = outline.reduce((b, p) => (from(p) > from(b) ? p : b), outline[0])
  let near: Drawn | null = null
  for (const [n, star] of REGULAR) {
    const d = settle(regular(n, star, m.x, m.y, from(far) + 0.5, Math.atan2(far.y - m.y, far.x - m.x)), s, 3)
    if (!near || d.error < near.error) near = d
  }
  if (near && near.error < free) tries.push(settle({ ...near.model, v: near.v }, s, 6))
  return tries
}

/** The area, middle and principal axes of what is covered. */
function spread(s: Shares) {
  let area = 0
  let x = 0
  let y = 0
  let xx = 0
  let yy = 0
  let xy = 0
  for (let j = 0; j < s.h; j++)
    for (let i = 0; i < s.w; i++) {
      const k = s.want[j * s.w + i]
      area += k
      x += k * i
      y += k * j
      xx += k * i * i
      yy += k * j * j
      xy += k * i * j
    }
  x /= area
  y /= area
  xx = xx / area - x * x
  yy = yy / area - y * y
  xy = xy / area - x * y
  const mid = (xx + yy) / 2
  const dev = hypot2((xx - yy) / 2, xy)
  return { area, x: s.x0 + x + 0.5, y: s.y0 + y + 0.5, big: mid + dev, small: mid - dev, angle: 0.5 * Math.atan2(2 * xy, xx - yy) }
}

/** Whether no two sides of a closed polygon cross. */
function simple(pts: Pt[]): boolean {
  const n = pts.length
  const side = (a: Pt, b: Pt, p: Pt) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const [a, b, c, d] = [pts[i], pts[i + 1], pts[j], pts[(j + 1) % n]]
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return false
    }
  return true
}

/** Whether a drawn shape keeps to the pixels it was read from, or by the outline it stands for: past them lies some other shape. */
function within(drawn: Pt[], outline: Pt[], s: Shares): boolean {
  const known = (x: number, y: number) => x >= 0 && y >= 0 && x < s.w && y < s.h && s.weight[y * s.w + x] > 0
  return drawn.every((p) => known(Math.floor(p.x - s.x0), Math.floor(p.y - s.y0)) || outline.some((q) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 <= STRAY ** 2))
}

/** Whether a shape's straight sides all turn at least as far at each corner as the Corners setting asks of one. */
function cornered(t: Drawn, cornerAngle: number): boolean {
  if (!t.model.flat) return true
  const at = t.model.flat(t.v)
  return at.every((p, k) => {
    const a = at[(k - 1 + at.length) % at.length]
    const b = at[(k + 1) % at.length]
    const x = (p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y)
    const y = (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)
    return (Math.abs(Math.atan2(y, x)) * 180) / Math.PI >= cornerAngle
  })
}

/**
 * The shape that best draws a small closed chain's pixels, when it is clearly nearer them than the curves `fitted` to
 * its outline; else null. `exact`: circles and other regular shapes may be drawn as such. `cornerAngle`: the least a
 * corner turns. `scale`: how many times the
 * picture was enlarged before tracing.
 */
export function drawnMark(c: Chain, fitted: Cubic[], comp: Int32Array, w: number, h: number, rgba: ArrayLike<number>, rgbOf: (id: number) => Rgb, o: { lossy: boolean; exact: boolean; cornerAngle: number; scale?: number }): Cubic[] | null {
  if (!c.closed || !fitted.length) return null
  const { lossy, exact, cornerAngle, scale = 1 } = o
  const first = c.pts[0]
  const last = c.pts[c.pts.length - 1]
  const length = (crackLength(c.pts) + Math.abs(first.x - last.x) + Math.abs(first.y - last.y)) / Math.max(1, Math.round(scale))
  if (length < LEAST || length > MOST) return null
  const s = sharesOf(c, comp, w, h, rgba, rgbOf, lossy, scale)
  if (!s) return null
  const { block } = s
  if (block > 1) fitted = resized(fitted, 1 / block)
  const free = errorOf(cover(flat(fitted), s.x0, s.y0, s.w, s.h).map(Math.abs), s)
  if (free < GOOD * length) return null
  const outline = halfway(s, c.pts)
  const tries = shapesFor(s, outline, fitted, free, exact).filter((t) => cornered(t, cornerAngle))
  if (!tries.length) return null
  // What is left when the best of them is drawn is the image's noise, and a number must take away more than noise would.
  const price = PRICE + NOISE_PRICE * (Math.min(...tries.map((t) => t.error)) / Math.max(8, s.known))
  const cost = (t: Drawn) => t.error + price * t.v.length
  const win = tries.reduce((a, b) => (cost(b) < cost(a) ? b : a))
  const out = win.model.draw(win.v)
  const drawn = flat(out)
  if (!within(drawn, outline, s)) return null
  if (win.error > WINS * free || free - win.error < NODE * (out.length - fitted.length) || !simple(drawn)) return null
  return block > 1 ? resized(out, block) : out
}
