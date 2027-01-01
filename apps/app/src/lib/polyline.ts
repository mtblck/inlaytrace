/** Rings as polylines: a path's subpaths sampled along their curves, and the nonzero winding round a point (lib/offset.ts, make/thinParts.ts, make/stencil.ts). */
import type { Pt, Subpath } from './pathdata'

/** A ring's points along its curves, `per` to a segment: enough to tell inside from out. */
export function flatten(s: Subpath, per = 8): Pt[] {
  const n = s.nodes
  const out: Pt[] = []
  const count = s.closed ? n.length : n.length - 1
  for (let i = 0; i < count; i++) {
    const a = n[i]
    const b = n[(i + 1) % n.length]
    out.push({ x: a.x, y: a.y })
    if (!a.out && !b.in) continue
    const c1 = a.out ?? a
    const c2 = b.in ?? b
    for (let k = 1; k < per; k++) {
      const t = k / per
      const u = 1 - t
      out.push({ x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x, y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y })
    }
  }
  if (!s.closed && n.length) out.push({ x: n[n.length - 1].x, y: n[n.length - 1].y })
  return out
}

/** How far `p` is from the segment between `a` and `b`. */
export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = dx * dx + dy * dy
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}

/** The nonzero winding number of rings round `p`. */
export function winding(rings: Pt[][], p: Pt): number {
  let w = 0
  for (const r of rings) {
    for (let i = 0; i < r.length; i++) {
      const a = r[i]
      const b = r[(i + 1) % r.length]
      if (a.y <= p.y) {
        if (b.y > p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) > 0) w++
      } else if (b.y <= p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) < 0) w--
    }
  }
  return w
}
