/**
 * Tumbler wraps: art laid flat so that, wrapped around a cup, it looks right.
 *
 * A straight tumbler unrolls to a rectangle, its circumference wide. A tapered
 * one is part of a cone, which unrolls to an arc-shaped band (an annular
 * sector), so a straight-edged wrap would come out tilted and stretched. Here
 * art is measured on the cup's surface: `x` along the circumference at its
 * own height, from the wrap's center line, and `y` down the side from the top
 * rim, both in the same unit as the diameters (mm or inches). `wrap` lays such
 * art flat, for a sublimation or printable wrap, a vinyl decal, or a rotary
 * laser job that can't taper.
 *
 * Plain geometry: a cone of slant `L` with rim diameters `top` and `bottom`
 * unrolls to radii `R = L · top / (top − bottom)` and `R − L`, over an angle
 * of `π · (top − bottom) / L`. A point at depth `y` sits at radius `R − y`
 * and angle `x / (R − y)`, which keeps every length on the cup's surface.
 */
import { mapPoints, parsePath, serializePath, type PathNode, type Pt, type Subpath } from './path'

export type Tumbler = {
  /** The top rim's outside diameter. */
  top: number
  /** The bottom's outside diameter; equal to `top` for a straight tumbler. */
  bottom: number
  /** The printable height, measured straight up (not along the side). */
  height: number
}

export type Wrap = {
  /** True when the cup tapers, so the wrap is an arc-shaped band. */
  tapered: boolean
  /** The flat template's bounding box, with its top center at (width / 2, 0). */
  width: number
  depth: number
  /** The template's outline as SVG path data: cut the wrap paper or vinyl along it. */
  outline: string
  /** Where a point measured on the cup lands on the flat template. */
  place(p: Pt): Pt
  /** Path data measured on the cup, laid flat; curves are split so each piece turns at most 2°. */
  warp(d: string): string
}

/** The flat template for a tumbler. Throws if the sizes aren't positive. */
export function tumblerWrap(t: Tumbler): Wrap {
  if (!(t.top > 0 && t.bottom > 0 && t.height > 0)) throw new Error('tumblerWrap: top, bottom and height must be positive')
  const taper = Math.abs(t.top - t.bottom)
  // Below 0.1% of the diameter the arc is flatter than a print can show: treat it as straight.
  if (taper < 0.001 * Math.max(t.top, t.bottom)) {
    const width = Math.PI * Math.max(t.top, t.bottom)
    return {
      tapered: false,
      width,
      depth: t.height,
      outline: `M0 0L${num(width)} 0L${num(width)} ${num(t.height)}L0 ${num(t.height)}Z`,
      place: (p) => ({ x: width / 2 + p.x, y: p.y }),
      warp: (d) => serializePath(mapPoints(parsePath(d), (p) => ({ x: width / 2 + p.x, y: p.y }))),
    }
  }
  // An upside-down cone (wider at the bottom) unrolls the same way, flipped.
  const flip = t.bottom > t.top
  const wide = Math.max(t.top, t.bottom)
  const slant = Math.hypot(t.height, taper / 2)
  const outer = (slant * wide) / taper
  const inner = outer - slant
  const sweep = (Math.PI * taper) / slant
  const half = Math.min(sweep, 2 * Math.PI) / 2
  // Bounding box of the band: its outer arc's chord at the widest.
  const width = 2 * outer * Math.sin(Math.min(half, Math.PI / 2))
  const depth = Math.max(outer - inner * Math.cos(half), outer * (1 - Math.cos(half)))
  const cx = width / 2
  // Polar (radius, angle) to the template, the wide rim's middle at (cx, 0).
  const polar = (r: number, a: number): Pt => ({ x: cx + r * Math.sin(a), y: outer - r * Math.cos(a) })
  const place = (p: Pt): Pt => {
    const along = flip ? slant - p.y * (slant / t.height) : p.y * (slant / t.height)
    const r = outer - along
    const q = polar(r, p.x / r)
    return flip ? { x: q.x, y: depth - q.y } : q
  }
  const arc = (r: number, from: number, to: number) => {
    const steps = Math.max(2, Math.ceil(Math.abs(to - from) / (Math.PI / 90)))
    return Array.from({ length: steps + 1 }, (_, i) => polar(r, from + ((to - from) * i) / steps))
  }
  const ring = [...arc(outer, -half, half), ...arc(inner, half, -half)].map((p) => (flip ? { x: p.x, y: depth - p.y } : p))
  const outline = `M${ring.map((p) => `${num(p.x)} ${num(p.y)}`).join('L')}Z`
  return {
    tapered: true,
    width,
    depth,
    outline,
    place,
    warp: (d) => serializePath(mapPoints(split(parsePath(d), (p) => p.x / inner, Math.PI / 90), place)),
  }
}

/**
 * Split every curve and line until each piece spans at most `max` of
 * `turn(point)`, so mapping its ends and handles stays close to the true curve.
 */
function split(subs: Subpath[], turn: (p: Pt) => number, max: number): Subpath[] {
  return subs.map((s) => {
    const nodes: PathNode[] = []
    const n = s.nodes.length
    const count = s.closed ? n : n - 1
    for (let i = 0; i < count; i++) {
      const a = s.nodes[i]
      const b = s.nodes[(i + 1) % n]
      const p0 = { x: a.x, y: a.y }
      const p1 = a.out ?? p0
      const p3 = { x: b.x, y: b.y }
      const p2 = b.in ?? p3
      const span = Math.abs(turn(p3) - turn(p0)) + Math.abs(turn(p1) - turn(p0)) + Math.abs(turn(p2) - turn(p3))
      const pieces = Math.max(1, Math.ceil(span / max))
      if (!nodes.length) nodes.push({ x: a.x, y: a.y, in: a.in, out: null })
      let q: [Pt, Pt, Pt, Pt] = [p0, p1, p2, p3]
      for (let k = pieces; k >= 1; k--) {
        const [left, right] = cut(q, 1 / k)
        const last = nodes[nodes.length - 1]
        last.out = a.out || b.in ? left[1] : null
        nodes.push({ x: left[3].x, y: left[3].y, in: a.out || b.in ? left[2] : null, out: null })
        q = right
      }
    }
    if (s.closed && nodes.length > 1) {
      // The last piece ends on the first node: hand its incoming handle over and drop the copy.
      const end = nodes.pop() as PathNode
      nodes[0].in = end.in
    } else if (!s.closed && n) nodes[nodes.length - 1].out = s.nodes[n - 1].out
    return { closed: s.closed, nodes: nodes.length ? nodes : s.nodes }
  })
}

/** De Casteljau: a cubic cut at `t` into two. */
function cut([p0, p1, p2, p3]: [Pt, Pt, Pt, Pt], t: number): [[Pt, Pt, Pt, Pt], [Pt, Pt, Pt, Pt]] {
  const l = (a: Pt, b: Pt) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
  const a = l(p0, p1)
  const b = l(p1, p2)
  const c = l(p2, p3)
  const d = l(a, b)
  const e = l(b, c)
  const f = l(d, e)
  return [[p0, a, d, f], [f, e, c, p3]]
}

const num = (v: number) => String(Math.round(v * 1000) / 1000)
