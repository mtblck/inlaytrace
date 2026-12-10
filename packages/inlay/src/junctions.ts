/**
 * Junctions: where three regions meet, moved off the pixel corner to where the edges run into it
 * (`moveJunctions`), and a JPEG's blend where a stroke lands on a shape bridged (`bridgeFeet`).
 */
import { type Pt } from './path'
import { VOID } from './regions'
import { type Chain } from './chains'

/** The points of an edge that say where it runs into its junction: this many in from it, and this many… */
const JUNCTION_NEAR = 2
/** …with the one halfway between them no further than JUNCTION_BOW off their chord if the edge counts as straight. */
const JUNCTION_FAR = 6
const JUNCTION_BOW = 0.08
/** A tighter curve than this (px) through three points a few pixels apart is noise. */
const JUNCTION_MIN_RADIUS = 8
/** How far (px, each way) a junction may move off its pixel corner… */
const JUNCTION_REACH = 1
/** …and the weight that holds it there, against each edge's 1. */
const JUNCTION_HOLD = 0.25

/**
 * Junctions moved off the pixel grid. A junction is a pixel corner where three
 * or more regions meet, and every chain ended exactly there while the rest of
 * its points moved between pixels: a kink up to half a pixel deep at each end
 * of every shared edge, and where a disc met a bar, a corner a pixel and a
 * half from where the two outlines cross. Each edge read between pixels says
 * where it runs: along the line through two of its points a few pixels in
 * (right at the junction a third color is in the blend), or round the circle
 * through three if it curves. The junction goes where those cross, by least
 * squares, held lightly where it was so one edge alone only moves it sideways.
 * Every chain that ends there, read or not, then ends at the new point, so
 * neighbours still share it. Junctions on the image's edge stay.
 */
export function moveJunctions(chains: Chain[], read: (Pt[] | undefined)[], w: number, h: number): (Pt[] | undefined)[] {
  type Want = { nx: number; ny: number; c: number }
  const at = new Map<number, { p: Pt; wants: Want[] }>()
  chains.forEach((c, k) => {
    if (c.closed || c.pts.length < 2) return
    const f = read[k]
    ;[
      { id: c.from, J: c.pts[0] },
      { id: c.to, J: c.pts[c.pts.length - 1] },
    ].forEach(({ id, J }, end) => {
      const j = at.get(id) ?? { p: J, wants: [] }
      at.set(id, j)
      if (!f || f.length < JUNCTION_NEAR + 4) return
      // The edge's own line, through two of its points a few pixels in: right at the junction a third color is in the blend.
      const far = Math.min(JUNCTION_FAR, f.length - 2)
      const a = end ? f[f.length - 1 - JUNCTION_NEAR] : f[JUNCTION_NEAR]
      const b = end ? f[f.length - 1 - far] : f[far]
      const len = Math.hypot(b.x - a.x, b.y - a.y)
      if (len < 2) return
      const nx = -(b.y - a.y) / len
      const ny = (b.x - a.x) / len
      // A curve's chord points past the junction: follow the circle through three of its points round to it instead.
      const m = end ? f[f.length - 1 - ((JUNCTION_NEAR + far) >> 1)] : f[(JUNCTION_NEAR + far) >> 1]
      const between = end ? f.slice(f.length - far, f.length - 1 - JUNCTION_NEAR) : f.slice(JUNCTION_NEAR + 1, far)
      if (!between.every((q) => Math.abs(nx * (q.x - a.x) + ny * (q.y - a.y)) <= JUNCTION_BOW)) {
        const d = 2 * (a.x * (m.y - b.y) + m.x * (b.y - a.y) + b.x * (a.y - m.y))
        if (Math.abs(d) < 1e-9) return
        const sq = (q: Pt) => q.x * q.x + q.y * q.y
        const ox = (sq(a) * (m.y - b.y) + sq(m) * (b.y - a.y) + sq(b) * (a.y - m.y)) / d
        const oy = (sq(a) * (b.x - m.x) + sq(m) * (a.x - b.x) + sq(b) * (m.x - a.x)) / d
        const R = Math.hypot(a.x - ox, a.y - oy)
        const r = Math.hypot(J.x - ox, J.y - oy)
        if (R < JUNCTION_MIN_RADIUS || !r) return
        // Every point between must lie on that circle: a staircase's (an edge with no blend to read) never do.
        if (!between.every((q) => Math.abs(Math.hypot(q.x - ox, q.y - oy) - R) <= JUNCTION_BOW)) return
        const ux = (J.x - ox) / r
        const uy = (J.y - oy) / r
        j.wants.push({ nx: ux, ny: uy, c: ux * (ox + R * ux) + uy * (oy + R * uy) })
        return
      }
      j.wants.push({ nx, ny, c: nx * a.x + ny * a.y })
    })
  })
  const moved = new Map<number, Pt>()
  for (const [id, { p, wants }] of at) {
    if (!wants.length || p.x <= 0 || p.y <= 0 || p.x >= w || p.y >= h) continue
    // Least squares: each edge wants the junction on its own line; a little weight holds it where it was along them.
    let a = JUNCTION_HOLD
    let b = 0
    let d = JUNCTION_HOLD
    let u = 0
    let v = 0
    for (const t of wants) {
      const e = t.c - (t.nx * p.x + t.ny * p.y)
      a += t.nx * t.nx
      b += t.nx * t.ny
      d += t.ny * t.ny
      u += t.nx * e
      v += t.ny * e
    }
    const det = a * d - b * b
    if (!det) continue
    const x = (d * u - b * v) / det
    const y = (a * v - b * u) / det
    // Edges that cross this far from their own junction were misread (a hook, a third color): leave it.
    if (Math.hypot(x, y) > 2 * JUNCTION_REACH) continue
    const cap = (q: number) => Math.max(-JUNCTION_REACH, Math.min(JUNCTION_REACH, q))
    if (x || y) moved.set(id, { x: p.x + cap(x), y: p.y + cap(y) })
  }
  return chains.map((c, k) => {
    if (c.closed || c.pts.length < 2) return read[k]
    const from = moved.get(c.from)
    const to = moved.get(c.to)
    if (!from && !to) return read[k]
    const out = [...(read[k] ?? c.pts)]
    if (from) out[0] = from
    if (to) out[out.length - 1] = to
    return out
  })
}

/** A stroke's foot, the edge where it lands on a shape: at most this long (px, end to end)… */
const FOOT_LONGEST = 14
/** …in at most this many chains (a stroke with an edge of its own color, or a second stroke along it)… */
const FOOT_CHAINS = 2
/** …with the shape's outline running at least this far (px) either side of it. */
const FOOT_RUN = 16
/** The outline is redrawn from this far (px) either side of the foot, heading the way its next FOOT_AIM px run… */
const FOOT_BACK = 4
const FOOT_AIM = 10
/** …if the two sides turn no more than this from each other and from the line between them (degrees)… */
const FOOT_TURN = 50
/** …the stroke's own two sides leave the foot within this of each other (degrees)… */
const FOOT_SIDES = 45
/** …the curve stays within FOOT_SURE px of every point of the foot that was read between pixels FOOT_BLEND px or more from a junction… */
const FOOT_BLEND = 2
const FOOT_SURE = 1
/** …and the foot is at least FOOT_LEAST px off the curve somewhere (or there is nothing to mend) and nowhere more than FOOT_REACH. */
const FOOT_LEAST = 1
const FOOT_REACH = 4

/**
 * A shape's outline carried through where a thin stroke lands on it. A stem
 * that ends on a leaf, a rim that ends on one: in a JPEG the few pixels where
 * the three colors meet are a blend of all of them, so the foot of the stroke
 * was labelled a pixel or three inside the leaf or outside it, and the leaf's
 * outline (three chains: before the stroke, its foot, after it) had a bump or
 * a wedge there. The drawing has no such thing: the leaf was drawn whole and
 * the stroke put on it. So where a short chain lies between two junctions,
 * the two chains that carry the same region on from them head for each other,
 * and the two that leave them on the other side run side by side (the
 * stroke's edges), one curve from a few pixels before the foot to a few
 * pixels after it replaces what was there; each junction moves to where the
 * stroke's edge, run on, meets that curve, and every chain that ended at one
 * ends there still, so the shapes go on tiling. The stroke's own edges turn
 * back on each other at its foot, so the stroke is never the shape, and a
 * real corner (a leaf's tip with its stem on it) turns too far. A foot read
 * clean between pixels away from its junctions is believed: a bar set into a
 * notch stays in it. A junction on the image's edge stays where it is, as in
 * moveJunctions: moved off it, it left a wedge along the edge in no shape.
 *
 * `coarse` names the chains that were on their pixel corners and still are
 * but for the part redrawn: they are fitted as corners, as before.
 */
export function bridgeFeet(
  chains: { pts: Pt[]; closed: boolean; left: number; right: number; from: number; to: number }[],
  placed: (Pt[] | undefined)[],
  read: (Pt[] | undefined)[],
  w: number,
  h: number,
): { placed: (Pt[] | undefined)[]; coarse: Set<number> } {
  const ends = new Map<number, { k: number; end: 0 | 1 }[]>()
  const border = new Set<number>()
  chains.forEach((c, k) => {
    if (c.closed) return
    for (const end of [0, 1] as const) {
      const id = end ? c.to : c.from
      const list = ends.get(id)
      if (list) list.push({ k, end })
      else ends.set(id, [{ k, end }])
      const p = c.pts[end ? c.pts.length - 1 : 0]
      if (p.x <= 0 || p.y <= 0 || p.x >= w || p.y >= h) border.add(id)
    }
  })
  const out = placed.slice()
  const used = new Set<number>()
  const coarse = new Set<number>()
  const length = (pts: Pt[]) => {
    let l = 0
    for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    return l
  }
  /** The point `far` px along `pts` from its start, and how many of its points lie before it. */
  const along = (pts: Pt[], far: number): { p: Pt; i: number } | null => {
    let l = 0
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
      if (l + d >= far && d > 0) {
        const t = (far - l) / d
        return { p: { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t }, i }
      }
      l += d
    }
    return null
  }
  /**
   * Where `pts` is FOOT_BACK px from its start and which way it heads there: the line that best fits it over the
   * next FOOT_AIM px (a staircase's corners are half a pixel either side of the edge, so two points alone mislead).
   */
  const heading = (pts: Pt[]): { p: Pt; i: number; t: Pt } | null => {
    const from = along(pts, FOOT_BACK)
    const reach = Math.min(FOOT_BACK + FOOT_AIM, length(pts) - 0.01)
    if (!from || reach < FOOT_BACK + 4) return null
    const sample: Pt[] = []
    for (let far = FOOT_BACK; far <= reach; far += 0.5) sample.push(along(pts, far)!.p)
    let mx = 0
    let my = 0
    for (const q of sample) {
      mx += q.x / sample.length
      my += q.y / sample.length
    }
    let xx = 0
    let xy = 0
    let yy = 0
    for (const q of sample) {
      xx += (q.x - mx) * (q.x - mx)
      xy += (q.x - mx) * (q.y - my)
      yy += (q.y - my) * (q.y - my)
    }
    const angle = Math.atan2(2 * xy, xx - yy) / 2
    let t = { x: Math.cos(angle), y: Math.sin(angle) }
    const last = sample[sample.length - 1]
    if (t.x * (last.x - sample[0].x) + t.y * (last.y - sample[0].y) < 0) t = { x: -t.x, y: -t.y }
    // The point on that line beside the first sample.
    const k = t.x * (sample[0].x - mx) + t.y * (sample[0].y - my)
    return { p: { x: mx + k * t.x, y: my + k * t.y }, i: from.i, t }
  }
  const TURN = Math.cos((FOOT_TURN * Math.PI) / 180)
  const SIDES = Math.cos((FOOT_SIDES * Math.PI) / 180)
  /** A chain walked one way or the other. */
  type Step = { k: number; back: boolean }
  const fromOf = (t: Step) => (t.back ? chains[t.k].to : chains[t.k].from)
  const toOf = (t: Step) => (t.back ? chains[t.k].from : chains[t.k].to)
  const ptsOf = (t: Step) => {
    const pts = out[t.k] ?? chains[t.k].pts
    return t.back ? [...pts].reverse() : pts
  }
  const short = (k: number) => length(out[k] ?? chains[k].pts) < FOOT_RUN
  const threeAt = (id: number) => ends.get(id)!.length === 3 && !used.has(id) && !border.has(id)
  type Found = { foot: Step[]; x: Step; y: Step; a: { p: Pt; i: number; t: Pt }; b: { p: Pt; i: number; t: Pt }; turn: number }
  chains.forEach((s, ks) => {
    if (s.closed || s.from === s.to || length(out[ks] ?? s.pts) > 1.5 * FOOT_LONGEST || !threeAt(s.from) || !threeAt(s.to)) return
    let best = null as Found | null
    // The shape may be on either side of the foot; the stroke is on the other.
    for (const R of new Set([s.left, s.right])) {
      if (R === VOID) continue
      /** R's next chain round a junction, walked on from it. */
      const next = (id: number, not: number): Step | null => {
        const e = ends.get(id)!.find((e) => e.k !== not && (chains[e.k].left === R || chains[e.k].right === R))
        return e ? { k: e.k, back: !!e.end } : null
      }
      // The foot: this chain, and a short one before or after it on R's outline.
      const foot: Step[] = [{ k: ks, back: false }]
      let x: Step | null
      let y: Step | null
      for (;;) {
        x = next(fromOf(foot[0]), foot[0].k)
        if (!x || foot.length >= FOOT_CHAINS || !short(x.k) || !threeAt(toOf(x)) || foot.some((t) => t.k === x!.k)) break
        foot.unshift({ k: x.k, back: !x.back })
      }
      for (;;) {
        y = next(toOf(foot[foot.length - 1]), foot[foot.length - 1].k)
        if (!y || foot.length >= FOOT_CHAINS || !short(y.k) || !threeAt(toOf(y)) || foot.some((t) => t.k === y!.k)) break
        foot.push(y)
      }
      if (!x || !y || x.k === y.k || short(x.k) || short(y.k) || foot.some((t) => t.k === x!.k || t.k === y!.k)) continue
      const J1 = ptsOf(foot[0])[0]
      const lastPts = ptsOf(foot[foot.length - 1])
      const J2 = lastPts[lastPts.length - 1]
      if (Math.hypot(J2.x - J1.x, J2.y - J1.y) > FOOT_LONGEST) continue
      // Both walked away from the foot.
      const a = heading(ptsOf(x))
      const b = heading(ptsOf(y))
      if (!a || !b) continue
      // The curve runs into the foot along X and out of it along Y.
      const ta = { x: -a.t.x, y: -a.t.y }
      const d = Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y)
      if (!d) continue
      const ab = { x: (b.p.x - a.p.x) / d, y: (b.p.y - a.p.y) / d }
      const turn = ta.x * b.t.x + ta.y * b.t.y
      if (turn < TURN || ta.x * ab.x + ta.y * ab.y < TURN || b.t.x * ab.x + b.t.y * ab.y < TURN) continue
      // What lands there is a stroke: its two edges leave the foot's ends side by side.
      const side = (id: number) => {
        const e = ends.get(id)!.find((e) => e.k !== x!.k && e.k !== y!.k && !foot.some((t) => t.k === e.k))
        if (!e) return null
        const pts = ptsOf({ k: e.k, back: !!e.end })
        const far = pts[pts.length - 1]
        const l = Math.hypot(far.x - pts[0].x, far.y - pts[0].y)
        return heading(pts)?.t ?? (l >= 2 ? { x: (far.x - pts[0].x) / l, y: (far.y - pts[0].y) / l } : null)
      }
      const s1 = side(fromOf(foot[0]))
      const s2 = side(toOf(foot[foot.length - 1]))
      if (!s1 || !s2 || s1.x * s2.x + s1.y * s2.y < SIDES) continue
      if (!best || turn > best.turn) best = { foot, x, y, a: { ...a, t: ta }, b, turn }
    }
    if (!best) return
    const { a, b, foot } = best
    // A cubic from `a` to `b`, leaving and arriving the way the outline heads, a point a pixel.
    const L = Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y)
    const n = Math.max(foot.length + 3, Math.ceil(L))
    const curve: Pt[] = []
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const u = 1 - t
      const c1 = u * u * t * L
      const c2 = u * t * t * L
      const h0 = u * u * u + 3 * u * u * t
      const h1 = t * t * t + 3 * u * t * t
      curve.push({ x: h0 * a.p.x + c1 * a.t.x + h1 * b.p.x - c2 * b.t.x, y: h0 * a.p.y + c1 * a.t.y + h1 * b.p.y - c2 * b.t.y })
    }
    const nearest = (p: Pt) => {
      let at = 0
      let d = Infinity
      curve.forEach((q, i) => {
        const e = Math.hypot(q.x - p.x, q.y - p.y)
        if (e < d) [at, d] = [i, e]
      })
      return { at, d }
    }
    // Near a junction three colors blend and the foot was read anywhere; further from one, a foot read between pixels was read right.
    const joints = [ptsOf(foot[0])[0], ...foot.map((t) => ptsOf(t)[ptsOf(t).length - 1])]
    let off = 0
    let sure = 0
    for (const t of foot)
      for (const p of ptsOf(t)) {
        const d = nearest(p).d
        off = Math.max(off, d)
        if (read[t.k] && joints.every((j) => Math.hypot(j.x - p.x, j.y - p.y) >= FOOT_BLEND)) sure = Math.max(sure, d)
      }
    if (sure > FOOT_SURE || off > FOOT_REACH || off < FOOT_LEAST) return
    // Each junction goes to the curve's point beside it, or better, to where the stroke's edge, run on along
    // its own line, crosses the curve (so a straight edge stays straight); in order along the curve either way.
    const m = foot.length
    const mine = new Set([best.x.k, best.y.k, ...foot.map((t) => t.k)])
    const ids = [fromOf(foot[0]), ...foot.map(toOf)]
    const at = joints.map((j) => nearest(j).at)
    ids.forEach((id, j) => {
      const e = ends.get(id)!.find((e) => !mine.has(e.k))
      const edge = e && heading(ptsOf({ k: e.k, back: !!e.end }))
      if (!edge) return
      let hit = -1
      let least = FOOT_SURE
      curve.forEach((q, i) => {
        const d = Math.abs(-edge.t.y * (q.x - edge.p.x) + edge.t.x * (q.y - edge.p.y))
        if (d < least && Math.abs(i - at[j]) <= FOOT_REACH + 1) [hit, least] = [i, d]
      })
      if (hit >= 0) at[j] = hit
    })
    for (let j = 0; j <= m; j++) at[j] = Math.max(j ? at[j - 1] + 1 : 1, Math.min(n - 1 - (m - j), at[j]))
    // The outline before the foot, the foot, the outline after it: all on the one curve.
    const set = (t: Step, pts: Pt[]) => {
      if (!out[t.k]) coarse.add(t.k)
      out[t.k] = t.back ? pts.reverse() : pts
    }
    set(best.x, [...curve.slice(0, at[0] + 1).reverse(), ...ptsOf(best.x).slice(a.i)])
    set(best.y, [...curve.slice(at[m]), ...ptsOf(best.y).slice(b.i)])
    foot.forEach((t, j) => set(t, curve.slice(at[j], at[j + 1] + 1)))
    // The stroke's edge at each junction ends where the junction went.
    ids.forEach((id, j) => {
      used.add(id)
      for (const e of ends.get(id)!) {
        if (mine.has(e.k)) continue
        const pts = [...(out[e.k] ?? chains[e.k].pts)]
        pts[e.end ? pts.length - 1 : 0] = curve[at[j]]
        if (!out[e.k]) coarse.add(e.k)
        out[e.k] = pts
      }
    })
  })
  return { placed: out, coarse }
}
