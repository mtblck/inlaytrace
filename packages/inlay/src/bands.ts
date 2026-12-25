/**
 * A thin line the labels draw, placed as a band: one middle, one width.
 *
 * A line a pixel or two wide (a facet line on a low-poly stag, a rim) is a region like any other, and each of its
 * two edges was fitted on its own from the pixel staircase. A pixel is the line's when the line covers most of
 * it, so each edge steps a whole pixel where the line crosses a pixel's middle, the two edges step at different
 * places, and the fitted line swells, pinches and breaks. But across the line the pixels say exactly where it
 * is: how much of each the line covers adds up to its width, and the middle of that is its middle, between
 * pixels. So for each pixel edge (crack) of a chain that runs along such a line:
 *
 *  1. The line is cut across there, straight in from the crack: the run of the line's pixels, no more than
 *     BAND_RUN of them, and two pixels past each end.
 *  2. Each of those pixels is the line's by the share its brightness lies from the color beside it toward the
 *     line's. The shares' sum is the line's width along the cut and their middle its middle.
 *  3. Along the chain the middles are evened out (the line through the ones near by), the width is one (the
 *     median, across the line's own way), and the crack's point is set half the width from the middle.
 *
 * The chain on the line's other side cuts the same pixels, so it finds the same middle and width: two edges a
 * constant width apart. Where the cut is wider than BAND_RUN (a crossing, the broad of a shape the line runs
 * into) the point stays where it was read.
 */
import { hypot2 } from './hypot'
import type { Chain } from './chains'
import type { Rgb } from './palette'
import type { Pt } from './path'
import { VOID } from './regions'
import { CORNER_RUN } from './subpixel'

/** A line is at most this many pixels across, cut straight in from a crack. */
const BAND_RUN = 3
/** A chain is a line's edge where at least this many of its cracks in a row are placed. */
export const BAND_LONG = 20
/** Cracks that can't be cut (the riser of a step in a shallow line), up to this many in a row, don't end a stretch. */
const BAND_SKIP = 2
/** The line and the color beside it differ by at least this in brightness, or the labels' run is its width. */
const BAND_CONTRAST = 40
/** The middle is evened out over this many cracks each way. */
const BAND_EVEN = 4
/** Unless the middles there lie further than this (px) from one line: a bend, left as read. */
const BAND_BEND = 0.4
/** A point moves at most this far (px) from its crack. */
const BAND_MOVE = 1.5
/** A stretch's first and last points this many in are eased from where they were read to the line's edge. */
const BAND_EASE = 2
/** A line is drawn at least this wide (px), and is a line up to this wide. */
const BAND_THIN = 0.6
const BAND_WIDE = 3
/** And at least this much of the width its pixels have. */
const BAND_KEEP = 0.8
/** A corner's arms are this many placed points each, straight within BAND_BEND. */
const BAND_ARM = 6
/** With at most this many cracks between them, */
const BAND_GAP = 14
/** turning by at least this (the sine of the angle between them), */
const BAND_TURN = 0.35
/** and crossing within this (px) of a crack between them. */
const BAND_REACH = 3.5
/** A crack reads the line where its cut lies at least this much across it (the cosine). */
const BAND_ACROSS = 0.6

const lum = (c: ArrayLike<number>, o = 0) => 0.299 * c[o] + 0.587 * c[o + 1] + 0.114 * c[o + 2]

type Crack = { x: number; y: number; nx: number; ny: number; run: number }
type Cut = { cx: number; cy: number; wide: number; run: number; ix: number; iy: number }

/**
 * The chain's points placed as a line's edge where it runs along one (see above), laid out as `edgePoints` lays
 * them (a point per crack, the chain's ends as they are), with `base` (its points, if it read any) elsewhere.
 * Null when no stretch of BAND_LONG cracks was placed.
 */
export function bandPoints(c: Chain, comp: Int32Array, w: number, h: number, rgba: ArrayLike<number>, rgbOf: (id: number) => Rgb, base?: Pt[]): { pts: Pt[]; placed: number } | null {
  if (c.left === VOID || c.right === VOID) return null
  const pts = c.pts
  const cracks: Crack[] = []
  const m = c.closed ? pts.length : pts.length - 1
  for (let k = 0; k < m; k++) {
    const a = pts[k]
    const b = pts[(k + 1) % pts.length]
    const L = Math.abs(b.x - a.x) + Math.abs(b.y - a.y)
    const dx = Math.sign(b.x - a.x)
    const dy = Math.sign(b.y - a.y)
    for (let s = 0; s < L; s++) cracks.push({ x: a.x + dx * (s + 0.5), y: a.y + dy * (s + 0.5), nx: -dy, ny: dx, run: L })
  }
  const n = cracks.length
  if (n < BAND_LONG) return null
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? VOID : comp[y * w + x])
  const lumOf = new Map<number, number>()
  const lumOfRegion = (id: number) => {
    let l = lumOf.get(id)
    if (l === undefined) lumOf.set(id, (l = lum(rgbOf(id))))
    return l
  }
  /** The line `id` cut straight in from crack `q` (`s` = 1 into the right-hand region, -1 the left). */
  const cut = (q: Crack, id: number, s: number): Cut | null => {
    const ix = q.nx * s
    const iy = q.ny * s
    const px = (t: number) => Math.floor(q.x + ix * (t + 0.5))
    const py = (t: number) => Math.floor(q.y + iy * (t + 0.5))
    let run = 0
    while (run <= BAND_RUN && at(px(run), py(run)) === id) run++
    if (run === 0 || run > BAND_RUN) return null
    const near = at(px(-1), py(-1))
    const far = at(px(run), py(run))
    // A line with one shape all round it (a stroke on paper) is one loop, fitted whole as a thin shape already.
    if (near === VOID || far === VOID || near === id || far === near) return null
    const C = lumOfRegion(id)
    const Bn = lumOfRegion(near)
    const Bf = lumOfRegion(far)
    let sum = run
    let moment = (run * run) / 2
    if (Math.abs(C - Bn) >= BAND_CONTRAST && Math.abs(C - Bf) >= BAND_CONTRAST) {
      sum = 0
      moment = 0
      for (let t = -2; t < run + 2; t++) {
        const here = at(px(t), py(t))
        // Past the line's run the pixel is the color beside it, unless another shape starts there.
        if (t < 0 && here !== near) continue
        if (t >= run && here !== far) continue
        const B = 2 * t + 1 < run ? Bn : Bf
        const share = Math.max(0, Math.min(1, (lum(rgba, (py(t) * w + px(t)) * 4) - B) / (C - B)))
        sum += share
        moment += share * (t + 0.5)
      }
      if (sum < 0.2) return null
    }
    const mid = moment / sum
    return { cx: q.x + ix * mid, cy: q.y + iy * mid, wide: sum, run, ix, iy }
  }
  const L = cracks.map((q) => cut(q, c.left, -1))
  const R = cracks.map((q) => cut(q, c.right, 1))
  const count = (cuts: (Cut | null)[]) => cuts.reduce((s, r) => s + (r ? 1 : 0), 0)
  const cuts = count(L) >= count(R) ? L : R
  // Where each crack's point is in `base`, which has a point more at each real corner.
  const inBase = new Int32Array(n)
  const corner = new Uint8Array(n)
  for (let k = 0, i = c.closed ? 0 : 1; k < n; k++) {
    const p = cracks[(k - 1 + n) % n]
    const q = cracks[k]
    if ((c.closed || k > 0) && (p.nx !== q.nx || p.ny !== q.ny) && p.run >= CORNER_RUN && q.run >= CORNER_RUN) (corner[k] = 1), i++
    inBase[k] = i++
  }
  const set: (Pt | null)[] = new Array(n).fill(null)
  const drop = new Uint8Array(n)
  let placed = 0
  // Each stretch of cracks cut in a row (a few that couldn't be, in between, left out).
  for (let from = 0; from < n; ) {
    if (!cuts[from]) {
      from++
      continue
    }
    const idx = [from]
    let to = from + 1
    for (let gap = 0; to < n && gap <= BAND_SKIP; to++) {
      if (cuts[to]) (gap = 0), idx.push(to)
      else gap++
    }
    to = idx[idx.length - 1] + 1
    const run = idx.map((k) => cuts[k]!)
    if (run.length >= BAND_LONG) {
      // The line through the middles near each crack: its middle there, evened out, and the line's own way.
      const even = run.map((r, k) => {
        for (let reach = Math.min(BAND_EVEN, Math.max(k, run.length - 1 - k)); reach >= 2; reach--) {
          const lo = Math.max(0, k - reach)
          const hi = Math.min(run.length - 1, k + reach)
          const cnt = hi - lo + 1
          let mx = 0
          let my = 0
          for (let e = lo; e <= hi; e++) (mx += run[e].cx / cnt), (my += run[e].cy / cnt)
          let sxx = 0
          let sxy = 0
          let syy = 0
          for (let e = lo; e <= hi; e++) {
            const dx = run[e].cx - mx
            const dy = run[e].cy - my
            ;(sxx += dx * dx), (sxy += dx * dy), (syy += dy * dy)
          }
          const angle = Math.atan2(2 * sxy, sxx - syy) / 2
          const ux = Math.cos(angle)
          const uy = Math.sin(angle)
          let off = 0
          for (let e = lo; e <= hi; e++) off = Math.max(off, Math.abs((run[e].cx - mx) * -uy + (run[e].cy - my) * ux))
          if (off > BAND_BEND) continue
          const along = (r.cx - mx) * ux + (r.cy - my) * uy
          return { x: mx + along * ux, y: my + along * uy, ux, uy }
        }
        return null
      })
      // One width: the median across the line's own way.
      const widths: number[] = []
      const drawn: number[] = []
      run.forEach((r, k) => {
        const e = even[k]
        if (!e) return
        const across = Math.abs(r.ix * -e.uy + r.iy * e.ux)
        widths.push(r.wide * across)
        drawn.push(r.run * across)
      })
      widths.sort((a, b) => a - b)
      drawn.sort((a, b) => a - b)
      // Never much thinner than the labels drew it: a JPEG lightens a hairline's ink, and read by that alone it
      // came out too faint to see (the feature card lost an ink line and a leaf's vein).
      const wide = widths.length ? Math.max(BAND_THIN, BAND_KEEP * drawn[drawn.length >> 1], widths[widths.length >> 1]) : 0
      if (widths.length >= BAND_LONG && wide <= BAND_WIDE) {
        for (let k = idx[0]; k < to; k++) if (!cuts[k]) drop[k] = 1
        // And the few cracks between the stretch and the chain's own end, which is a point already.
        if (!c.closed && idx[0] <= BAND_SKIP + 1) for (let k = 0; k < idx[0]; k++) drop[k] = 1
        if (!c.closed && n - to <= BAND_SKIP + 1) for (let k = to; k < n; k++) drop[k] = 1
        let last = -1
        run.forEach((r, k) => {
          const e = even[k]
          const q = cracks[idx[k]]
          if (!e) return
          // A crack that runs across the line (the riser of a step) cuts it far along from where it is: left out.
          if (Math.abs(r.ix * -e.uy + r.iy * e.ux) < BAND_ACROSS) return void (drop[idx[k]] = 1)
          // The edge on this chain's side of the middle: back out of the line, across its way.
          const out = r.ix * -e.uy + r.iy * e.ux > 0 ? -1 : 1
          const p = { x: e.x + (out * -e.uy * wide) / 2, y: e.y + (out * e.ux * wide) / 2 }
          if (hypot2(p.x - q.x, p.y - q.y) > BAND_MOVE) return
          // Eased in from the chain's own ends, which stay on their junctions.
          const end = c.closed ? BAND_EASE : Math.min(idx[k], n - 1 - idx[k])
          const ease = Math.min(1, (end + 1) / (BAND_EASE + 1))
          const at = { x: q.x + ease * (p.x - q.x), y: q.y + ease * (p.y - q.y) }
          // Never back along the chain from the point before.
          if (last >= 0) {
            const before = set[last]!
            const was = cracks[last]
            if ((at.x - before.x) * (q.x - was.x) + (at.y - before.y) * (q.y - was.y) <= 0) return void (drop[idx[k]] = 1)
          }
          set[(last = idx[k])] = at
          placed++
        })
      }
    }
    from = to
  }
  if (!placed) return null
  // Corners. Where the line turns, the cuts either side of the turn read both its arms at once and place nothing,
  // so the chain rounded the turn on its pixels, a few px inside it. Two straight stretches of placed points with
  // only a short gap between them meet where their lines cross: that point replaces what was in the gap.
  const runs: number[][] = []
  for (let k = 0, gap = n; k < n; k++) {
    if (!set[k]) {
      if (!drop[k]) gap++
      continue
    }
    if (gap > 0 || !runs.length) runs.push([])
    runs[runs.length - 1].push(k)
    gap = 0
  }
  const arm = (ks: number[]) => {
    if (ks.length < BAND_ARM) return null
    const ps = ks.map((k) => set[k]).filter((q): q is Pt => !!q)
    if (ps.length < BAND_ARM - 1) return null
    const a = ps[0]
    const b = ps[ps.length - 1]
    const l = hypot2(b.x - a.x, b.y - a.y)
    if (l < BAND_ARM - 2) return null
    const ux = (b.x - a.x) / l
    const uy = (b.y - a.y) / l
    for (const q of ps) if (Math.abs((q.x - a.x) * uy - (q.y - a.y) * ux) > BAND_BEND) return null
    return { a, b, ux, uy }
  }
  for (let r = 0; r < runs.length; r++) {
    const A = runs[r]
    const B = runs[(r + 1) % runs.length]
    if (r === runs.length - 1 && (!c.closed || runs.length < 2)) break
    const i = A[A.length - 1]
    const j = B[0]
    const between = (j - i + n) % n
    if (between < 2 || between > BAND_GAP) continue
    // Each arm without its last point by the turn, which is eased or bent.
    const before = arm(A.slice(-BAND_ARM - 1, -1))
    const after = arm(B.slice(1, BAND_ARM + 1))
    if (!before || !after) continue
    const cross = before.ux * after.uy - before.uy * after.ux
    if (Math.abs(cross) < BAND_TURN) continue
    // Where the two lines cross: past the end of the one, before the start of the other, and near the gap.
    const dx = after.a.x - before.b.x
    const dy = after.a.y - before.b.y
    const t = (dx * after.uy - dy * after.ux) / cross
    const u = (dx * before.uy - dy * before.ux) / cross
    if (t < 0 || u > 0 || t > between + 2 || -u > between + 2) continue
    const X = { x: before.b.x + t * before.ux, y: before.b.y + t * before.uy }
    let near = Infinity
    for (let g = 1; g < between; g++) {
      const q = cracks[(i + g) % n]
      near = Math.min(near, hypot2(q.x - X.x, q.y - X.y))
    }
    if (near > BAND_REACH) continue
    // Not where a third shape is: there the line's crossing with another blunts the tip, and the point would lie
    // on that shape's own edge.
    let clear = true
    for (let oy = -1; oy <= 1 && clear; oy++)
      for (let ox = -1; ox <= 1 && clear; ox++) {
        const id = at(Math.floor(X.x) + ox, Math.floor(X.y) + oy)
        if (id !== c.left && id !== c.right) clear = false
      }
    if (!clear) continue
    for (let g = 1; g < between; g++) (drop[(i + g) % n] = 1), (set[(i + g) % n] = null)
    // The arms' last points by the turn go too: the corner is where the lines cross, not where they were eased to.
    set[i] = null
    set[j] = null
    drop[i] = drop[j] = 1
    const mid = (i + (between >> 1)) % n
    set[mid] = X
    drop[mid] = 0
  }
  const out: Pt[] = c.closed ? [] : [pts[0]]
  for (let k = 0; k < n; k++) {
    const q = cracks[k]
    if (set[k]) out.push(set[k]!)
    else if (!drop[k]) {
      if (base && corner[k] && !set[(k - 1 + n) % n]) out.push(base[inBase[k] - 1])
      out.push(base ? base[inBase[k]] : { x: q.x, y: q.y })
    }
  }
  if (!c.closed) out.push(pts[pts.length - 1])
  return { pts: out, placed }
}
