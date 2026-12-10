/**
 * Where fitted chains cross (#375). Each boundary between two regions is fitted
 * once and shared, so two shapes can't part along it; but two chains are fitted
 * independently, each within its tolerance of its own pixels, and where they run
 * a pixel or less apart (into a junction at a narrow angle, along a thin line's
 * two edges, either side of a gap in a stroke) one can pass over the other. The
 * shapes either side then overlap in a sliver, and in the shape between them
 * the outline turns inside out. The pixel outlines never cross: they share
 * only their ends. So the fitted ones are checked, and a chain that crosses
 * another is fitted again more closely (inlay.ts).
 */
import { line, pointAt, type Cubic } from './fit'
import { pushAll } from './bulk'
import type { Pt } from './path'

/** Grid cell for finding segments near each other, in px. */
const CELL = 4

const hypot = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
/** A cubic's length along its handles: its own length or a little over. */
const handles = (c: Cubic) => hypot(c[0], c[1]) + hypot(c[1], c[2]) + hypot(c[2], c[3])

/** A chain's fitted curves as a polyline, about half a pixel a segment along curves. */
function flatten(cubics: Cubic[]): number[] {
  const out: number[] = []
  if (!cubics.length) return out
  out.push(cubics[0][0].x, cubics[0][0].y)
  for (const c of cubics) {
    const e = c[3]
    const len = handles(c)
    // A line (handles on its chord) is one segment; a curve one per half pixel of length.
    const k = len - hypot(c[0], e) < 1e-6 ? 1 : Math.min(128, Math.max(2, Math.ceil(len * 2)))
    for (let j = 1; j < k; j++) {
      const p = pointAt(c, j / k)
      out.push(p.x, p.y)
    }
    out.push(e.x, e.y)
  }
  return out
}

/**
 * The chains (indices into `chains`) whose curves cross another chain's or their own, each with where. Chains meet
 * only at their ends (junctions): touching there is not crossing. With `only`, just crossings that one of those is in.
 */
export function crossings(chains: (Cubic[] | undefined)[], only?: Set<number>): Map<number, Pt[]> {
  const lines = chains.map((c) => (c ? flatten(c) : []))
  // Every segment by the cells its box touches.
  const cells = new Map<number, number[]>()
  const KEY = 1 << 16
  const OFF = 1 << 12
  lines.forEach((xy, k) => {
    for (let s = 0; s + 3 < xy.length; s += 2) {
      const x0 = Math.floor(Math.min(xy[s], xy[s + 2]) / CELL)
      const x1 = Math.floor(Math.max(xy[s], xy[s + 2]) / CELL)
      const y0 = Math.floor(Math.min(xy[s + 1], xy[s + 3]) / CELL)
      const y1 = Math.floor(Math.max(xy[s + 1], xy[s + 3]) / CELL)
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const key = (y + OFF) * KEY + (x + OFF)
          const list = cells.get(key)
          if (list) list.push(k, s)
          else cells.set(key, [k, s])
        }
    }
  })
  const found = new Map<number, Pt[]>()
  const add = (k: number, p: Pt) => {
    const list = found.get(k)
    if (!list) found.set(k, [p])
    // Where one crossing's segments are found again in another cell, or a few segments on.
    else if (list.every((q) => Math.abs(q.x - p.x) + Math.abs(q.y - p.y) > 1)) list.push(p)
  }
  for (const list of cells.values())
    for (let i = 0; i < list.length; i += 2)
      for (let j = i + 2; j < list.length; j += 2) {
        const ka = list[i]
        const kb = list[j]
        if (only && !only.has(ka) && !only.has(kb)) continue
        const a = lines[ka]
        const b = lines[kb]
        const sa = list[i + 1]
        const sb = list[j + 1]
        if (ka === kb) {
          // A segment and its neighbors share a point; so do a loop's first and last.
          if (Math.abs(sa - sb) <= 2) continue
          const last = a.length - 4
          const loop = a[0] === a[last + 2] && a[1] === a[last + 3]
          if (loop && ((sa === 0 && sb === last) || (sb === 0 && sa === last))) continue
        }
        const t = cross(a[sa], a[sa + 1], a[sa + 2], a[sa + 3], b[sb], b[sb + 1], b[sb + 2], b[sb + 3])
        if (t < 0) continue
        const at = { x: a[sa] + t * (a[sa + 2] - a[sa]), y: a[sa + 1] + t * (a[sa + 3] - a[sa + 1]) }
        add(ka, at)
        add(kb, at)
      }
  return found
}

/**
 * Where along p0–p1 (0 to 1) it crosses q0–q1, or -1. Two segments that only share an end (a junction, or a
 * polyline's own vertex) don't cross, nor do parallel ones.
 */
function cross(px0: number, py0: number, px1: number, py1: number, qx0: number, qy0: number, qx1: number, qy1: number) {
  const dx = px1 - px0
  const dy = py1 - py0
  const ex = qx1 - qx0
  const ey = qy1 - qy0
  const den = dx * ey - dy * ex
  if (Math.abs(den) < 1e-12) return -1
  const fx = qx0 - px0
  const fy = qy0 - py0
  const t = (fx * ey - fy * ex) / den
  const u = (fx * dy - fy * dx) / den
  const E = 1e-9
  if (t < -E || t > 1 + E || u < -E || u > 1 + E) return -1
  const tEnd = t < E || t > 1 - E
  const uEnd = u < E || u > 1 - E
  // At an end of both: segments that meet end to end (a junction, or a polyline's own vertex).
  if (tEnd && uEnd) return -1
  return t
}

/** The part of `c` from t0 to t1 (de Casteljau). */
function part(c: Cubic, t0: number, t1: number): Cubic {
  const at = (a: Pt, b: Pt, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
  const left = (q: Cubic, t: number): Cubic => {
    const ab = at(q[0], q[1], t)
    const bc = at(q[1], q[2], t)
    const cd = at(q[2], q[3], t)
    const abc = at(ab, bc, t)
    const bcd = at(bc, cd, t)
    return [q[0], ab, abc, at(abc, bcd, t)]
  }
  if (t0 <= 0 && t1 >= 1) return c
  const l = t1 >= 1 ? c : left(c, t1)
  if (t0 <= 0) return l
  // The right part of l from t0 / t1: the left part of it reversed.
  const [d, c2, b, a] = left([l[3], l[2], l[1], l[0]], 1 - t0 / t1)
  return [a, b, c2, d]
}

/** A place along a chain's curves: which cubic, where in it, how far along the chain (px), and the point. */
type Along = { ci: number; t: number; s: number; p: Pt }

/** Points along every cubic, about two a pixel, with how far along the chain each lies. */
function walk(cubics: Cubic[]): Along[] {
  let prev = cubics[0][0]
  const out: Along[] = [{ ci: 0, t: 0, s: 0, p: prev }]
  let s = 0
  cubics.forEach((c, ci) => {
    const k = Math.min(256, Math.max(2, Math.ceil(handles(c) * 2)))
    for (let j = 1; j <= k; j++) {
      const p = j === k ? c[3] : pointAt(c, j / k)
      s += Math.hypot(p.x - prev.x, p.y - prev.y)
      out.push({ ci, t: j / k, s, p })
      prev = p
    }
  })
  return out
}

/** The place `s` px along, between the walk's points. */
function placeAt(w: Along[], cubics: Cubic[], s: number): Along {
  if (s <= 0) return w[0]
  if (s >= w[w.length - 1].s) return w[w.length - 1]
  let lo = 0
  let hi = w.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (w[mid].s <= s) lo = mid
    else hi = mid
  }
  const a = w[lo]
  const b = w[hi]
  // In b's cubic: a is its start when a ends the cubic before.
  const ta = a.ci === b.ci ? a.t : 0
  const t = ta + ((b.t - ta) * (s - a.s)) / Math.max(1e-12, b.s - a.s)
  return { ci: b.ci, t, s, p: pointAt(cubics[b.ci], t) }
}

/** The chain's curves from one place to another, cut out of the cubics they lie in. */
function between(cubics: Cubic[], a: Along, b: Along): Cubic[] {
  if (b.s - a.s < 1e-9) return []
  const out: Cubic[] = []
  if (a.ci === b.ci) out.push(part(cubics[a.ci], a.t, b.t))
  else {
    if (a.t < 1) out.push(part(cubics[a.ci], a.t, 1))
    for (let ci = a.ci + 1; ci < b.ci; ci++) out.push(cubics[ci])
    if (b.t > 0) out.push(part(cubics[b.ci], 0, b.t))
  }
  // Exactly the places' points, which the stretches redrawn either side start and end at.
  if (out.length) {
    out[0] = [a.p, out[0][1], out[0][2], out[0][3]]
    const last = out[out.length - 1]
    out[out.length - 1] = [last[0], last[1], last[2], b.p]
  }
  return out
}

/** How near (px) a chain passes a place to count as passing it. */
const PASS = 1.5
/** How many of a walk's points (two a pixel) on from the last a chain's next point is looked for in. */
const MATCH = 16

/**
 * The chain's curves with the stretches within `reach` px (along it) of the places in `near` drawn again by
 * `redraw`, from the chain's own points there (`pts`, in its order, a loop's first not repeated), and the rest
 * kept exactly as fitted. A redrawn stretch starts and ends on the fitted curve, where it is cut, so nothing else
 * moves. Null when no stretch is left to keep (a loop near all round).
 */
export function splice(cubics: Cubic[], closed: boolean, pts: Pt[], near: Pt[], reach: number, whole: number, redraw: (run: Pt[]) => Cubic[]): Cubic[] | null {
  if (!cubics.length || pts.length < 2) return null
  let w = walk(cubics)
  // Every pass of the chain by each place (a chain crossing itself passes twice), as a stretch along it: `reach`
  // px each way, and all of the cubic it is in too if that is `whole` px long or less.
  const stretches = () => {
    const out: number[][] = []
    const ends = (a: Along) => {
      const len = handles(cubics[a.ci])
      out.push(len <= whole ? [a.s - a.t * len - reach, a.s + (1 - a.t) * len + reach] : [a.s - reach, a.s + reach])
    }
    for (const q of near) {
      let best = w[0]
      for (const a of w) {
        if (hypot(a.p, q) < hypot(best.p, q)) best = a
        if (hypot(a.p, q) <= PASS) ends(a)
      }
      ends(best)
    }
    return out
  }
  let zones = stretches()
  if (closed) {
    // Start the loop at the node furthest round it from every stretch, so none runs over its seam.
    const total = w[w.length - 1].s
    const off = (s: number) => Math.min(...zones.map(([a, b]) => (s >= a && s <= b) || (s + total >= a && s + total <= b) || (s - total >= a && s - total <= b) ? -1 : Math.min(Math.abs(s - a), Math.abs(s - b), total - Math.abs(s - a), total - Math.abs(s - b))))
    let best = -1
    let start = 0
    for (const a of w) {
      if (a.s !== 0 && a.t !== 1) continue
      const gap = off(a.s)
      if (gap > best) [best, start] = [gap, a.s === 0 ? 0 : (a.ci + 1) % cubics.length]
    }
    if (best < 0) return null
    cubics = [...cubics.slice(start), ...cubics.slice(0, start)]
    w = walk(cubics)
    zones = stretches()
  }
  const L = w[w.length - 1].s
  // The stretches, within the chain, joined where they meet.
  const merged: number[][] = []
  for (const z of zones.map(([a, b]) => [Math.max(0, a), Math.min(L, b)]).sort((a, b) => a[0] - b[0])) {
    const last = merged[merged.length - 1]
    if (last && z[0] <= last[1]) last[1] = Math.max(last[1], z[1])
    else merged.push(z)
  }
  // How far along the curves each of the chain's points lies: matched in order, each to the nearest place a little
  // further on, so a chain that doubles back is not matched across.
  const n = pts.length
  let first = 0
  if (closed) for (let i = 1; i < n; i++) if (hypot(pts[i], cubics[0][0]) < hypot(pts[first], cubics[0][0])) first = i
  const P = closed ? [...pts.slice(first), ...pts.slice(0, first)] : pts
  const sOf: number[] = []
  for (let i = 0, j = 0; i < n; i++) {
    let best = j
    for (let q = j + 1; q < Math.min(w.length, j + MATCH); q++) if (hypot(w[q].p, P[i]) < hypot(w[best].p, P[i])) best = q
    // Further on where the curve left the points (a corner drawn past them), to catch up.
    if (hypot(w[best].p, P[i]) > PASS) for (let q = j + MATCH; q < Math.min(w.length, j + 16 * MATCH); q++) if (hypot(w[q].p, P[i]) < hypot(w[best].p, P[i])) best = q
    j = best
    sOf.push(w[j].s)
  }
  const out: Cubic[] = []
  let kept = w[0]
  for (const [s0, s1] of merged) {
    const a = placeAt(w, cubics, s0)
    const b = placeAt(w, cubics, s1)
    pushAll(out, between(cubics, kept, a))
    // Exactly the chain's ends where a stretch reaches them: those are junctions. From there in through the
    // chain's own points, a junction's too, as any other chain ending there may.
    const p0 = s0 <= 0 ? cubics[0][0] : a.p
    const p1 = s1 >= L ? cubics[cubics.length - 1][3] : b.p
    const run = [p0]
    const add = (q: Pt) => {
      const last = run[run.length - 1]
      if (q.x !== last.x || q.y !== last.y) run.push(q)
    }
    for (let i = 0; i < n; i++) if ((s0 <= 0 || sOf[i] > s0) && (s1 >= L || sOf[i] < s1)) add(P[i])
    add(p1)
    const drawn = redraw(run)
    pushAll(out, drawn.length ? drawn : [line(p0, p1)])
    kept = b
  }
  pushAll(out, between(cubics, kept, w[w.length - 1]))
  return out
}
