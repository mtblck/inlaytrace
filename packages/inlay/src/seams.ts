/**
 * A thin line drawn along the seam between two colors.
 *
 * A laptop's case meets its base along a gray rule a pixel wide: light case on one side, green base on the other.
 * The thin-line finder (ridges.ts) looks for a line over one flat color, with that color both sides of it, so a
 * line between two never shows to it; and the labels give such a line, softened by a JPEG, in dashes the clean-up
 * takes for specks. But it is still in the pixels: across the seam, a pixel lies off the way from one side's color
 * to the other's, toward the line's. So, once the clean-up is done:
 *
 *  1. Each pixel is tried as the middle of a profile across the seam, down its column and along its row: two flat
 *     pixels of one region on one side, two of another on the other. What it lies off the way between the two
 *     sides' colors, more than the pixels beside it across, and toward a third color of the palette by at least
 *     SEAM_SHOWS of that color's own distance, makes it the line's.
 *  2. Those pixels, joined edge to edge where they touch only at a corner, are kept where they make a line at least
 *     SEAM_LONG long and about a pixel wide. They take the third color: a region a pixel wide, which the fit draws
 *     as closely as a found thin line (see `slimRegions` in fitting.ts).
 */
import { hypot2, hypot3 } from './hypot'
import { hexToRgb, type Rgb } from './palette'
import { RegionMap } from './regions'
import type { Pt } from './path'

/** The sides of a profile are flat when each of their pixels is within this (per channel) of their mean: a JPEG's. */
const SEAM_FLAT = 14
/** A pixel lies off the way between the sides by at least this share of how far the line's color does. */
const SEAM_SHOWS = 0.35
/** …toward that color (cosine)… */
const SEAM_TOWARD = 0.85
/** …and the line's color lies off that way by at least this (summed over RGB): a third color, not a blend of the two. */
const SEAM_THIRD = 60
/** It is lighter, or darker, than both sides by at least this (levels of lightness). */
const SEAM_BEYOND = 16
/** What a pixel lies off the way between the sides points across that way (cosine at most this). */
const SEAM_ACROSS = 0.7
/** A line whose pixels mostly touch its color already is the labels' outline, drawn: left to them. */
const SEAM_DRAWN = 0.3
/** Pieces of a seam's line this many px apart (or nearer) are one line, the gap filled. */
const SEAM_GAP = 3
/** Pieces at least this long (px), in line (cosine) and with ends this near (px), are one line the JPEG broke. */
const SEAM_PIECE = 4
const SEAM_IN_LINE = 0.95
const SEAM_JOIN = 8
/** Each piece of it is straight: no pixel further than this (px) off its line. */
const SEAM_STRAIGHT = 1.5
/** A seam's line is at least this long (px)… */
const SEAM_LONG = 20
/** …and its pixels at most this many per pixel of its length: about one wide. */
const SEAM_WIDE = 1.6

export function seamLines(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], skip?: (label: number) => boolean, regions = new RegionMap(labels, w, h, () => true)): number {
  const n = w * h
  const rgb: (Rgb | null)[] = colors.map((c, l) => (c && drawn[l] && !skip?.(l) ? hexToRgb(c) : null))
  // Each pixel's best: the color it is a seam's line in, and how strongly.
  const line = new Int32Array(n).fill(-1)
  const strength = new Float32Array(n)
  const best = new Float32Array(n)
  const A = [0, 0, 0]
  const B = [0, 0, 0]
  const off = (i: number, a: number[], b: number[], out: number[]) => {
    const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2] || 1
    const t = Math.max(0, Math.min(1, ((rgba[i * 4] - a[0]) * v[0] + (rgba[i * 4 + 1] - a[1]) * v[1] + (rgba[i * 4 + 2] - a[2]) * v[2]) / vv))
    for (let c = 0; c < 3; c++) out[c] = rgba[i * 4 + c] - (a[c] + t * v[c])
    return hypot3(out[0], out[1], out[2])
  }
  const flatSide = (p: number, q: number, out: number[]) => {
    for (let c = 0; c < 3; c++) {
      const u = rgba[p * 4 + c]
      const v = rgba[q * 4 + c]
      const m = (u + v) / 2
      if (Math.abs(u - m) > SEAM_FLAT) return false
      out[c] = m
    }
    return true
  }
  const r = [0, 0, 0]
  const rc = [0, 0, 0]
  const rn = [0, 0, 0]
  for (let i = 0; i < n; i++) {
    const x = i % w
    const y = (i - x) / w
    for (let d = 1; d; d = d === 1 && w > 1 ? w : 0) {
      const pos = d === 1 ? x : y
      const size = d === 1 ? w : h
      if (pos < 3 || pos + 3 >= size) continue
      const la = labels[i - 2 * d]
      const lb = labels[i + 2 * d]
      if (la === lb || la < 0 || lb < 0 || !rgb[la] || !rgb[lb]) continue
      // A side's two pixels, or its near one where another line runs close beside (a laptop's two front rules).
      const fa = labels[i - 3 * d] === la ? i - 3 * d : i - 2 * d
      const fb = labels[i + 3 * d] === lb ? i + 3 * d : i + 2 * d
      if (fa === i - 2 * d && fb === i + 2 * d) continue
      if (!flatSide(fa, i - 2 * d, A) || !flatSide(i + 2 * d, fb, B)) continue
      const size0 = off(i, A, B, r)
      if (size0 < 1) continue
      // Off the way across it, not along it: a JPEG's ringing beside an edge overshoots one side, along the way.
      const span = hypot3(B[0] - A[0], B[1] - A[1], B[2] - A[2]) || 1
      if (Math.abs(r[0] * (B[0] - A[0]) + r[1] * (B[1] - A[1]) + r[2] * (B[2] - A[2])) > SEAM_ACROSS * size0 * span) continue
      // Off the way more than the pixels beside it across: the line's middle.
      if (off(i - d, A, B, rn) >= size0 || off(i + d, A, B, rn) >= size0) continue
      // Lighter or darker than both sides: a JPEG's color bleeding at an edge between two colors moves the hue, not
      // the lightness past both.
      const lum = (v: ArrayLike<number>, o = 0) => 0.299 * v[o] + 0.587 * v[o + 1] + 0.114 * v[o + 2]
      const li = lum(rgba, i * 4)
      const la0 = lum(A)
      const lb0 = lum(B)
      const beyond = Math.max(Math.min(la0, lb0) - li, li - Math.max(la0, lb0))
      if (beyond < SEAM_BEYOND) continue
      const darker = li < Math.min(la0, lb0)
      for (let k = 0; k < rgb.length; k++) {
        const C = rgb[k]
        if (!C || k === la || k === lb || lum(C) < Math.min(la0, lb0) !== darker) continue
        // How far the line's color lies off the way between the two sides, and which way.
        const v = [B[0] - A[0], B[1] - A[1], B[2] - A[2]]
        const vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2] || 1
        const t = Math.max(0, Math.min(1, ((C[0] - A[0]) * v[0] + (C[1] - A[1]) * v[1] + (C[2] - A[2]) * v[2]) / vv))
        for (let c = 0; c < 3; c++) rc[c] = C[c] - (A[c] + t * v[c])
        const far = hypot3(rc[0], rc[1], rc[2])
        if (Math.abs(rc[0]) + Math.abs(rc[1]) + Math.abs(rc[2]) < SEAM_THIRD) continue
        const cos = (r[0] * rc[0] + r[1] * rc[1] + r[2] * rc[2]) / (size0 * far)
        if (cos < SEAM_TOWARD || size0 < SEAM_SHOWS * far) continue
        // Of the colors it lies toward, the one it lies most nearly toward: a blend of the line with a side lies
        // toward a nearer color too, but less squarely.
        if (cos > best[i]) {
          best[i] = cos
          strength[i] = size0 / far
          line[i] = k
        }
      }
    }
  }
  const pieces = regions.get()
  // The pixels in pieces, near pixels together (SEAM_GAP), each with the gaps between its pixels filled.
  const seen = new Uint8Array(n)
  type Piece = { px: number[]; fill: number[]; c: Pt; dir: Pt; lo: number; hi: number }
  const found: Piece[] = []
  for (let s = 0; s < n; s++) {
    if (line[s] < 0 || seen[s]) continue
    const px = [s]
    const fill: number[] = []
    seen[s] = 1
    for (let q = 0; q < px.length; q++) {
      const i = px[q]
      const x = i % w
      const y = (i - x) / w
      // Nearest first, out to SEAM_GAP: a JPEG loses the line's middle here and there.
      for (let ring = 1; ring <= SEAM_GAP; ring++)
        for (let dy = -ring; dy <= ring; dy++)
          for (let dx = -ring; dx <= ring; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue
            const xx = x + dx
            const yy = y + dy
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
            const j = yy * w + xx
            if (seen[j] || line[j] < 0) continue
            seen[j] = 1
            px.push(j)
            fill.push(...between(i, j))
          }
    }
    if (px.length < 2) continue
    // Its middle and the way it runs (the principal axis), and how far along that way it reaches.
    let mx = 0
    let my = 0
    for (const i of px) (mx += i % w), (my += Math.floor(i / w))
    mx /= px.length
    my /= px.length
    let sxx = 0
    let sxy = 0
    let syy = 0
    for (const i of px) {
      const dx = (i % w) - mx
      const dy = Math.floor(i / w) - my
      sxx += dx * dx
      sxy += dx * dy
      syy += dy * dy
    }
    const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy)
    const dir = { x: Math.cos(angle), y: Math.sin(angle) }
    let lo = Infinity
    let hi = -Infinity
    let wide = 0
    for (const i of px) {
      const t = ((i % w) - mx) * dir.x + (Math.floor(i / w) - my) * dir.y
      lo = Math.min(lo, t)
      hi = Math.max(hi, t)
      wide = Math.max(wide, Math.abs(-((i % w) - mx) * dir.y + (Math.floor(i / w) - my) * dir.x))
    }
    // Straight: a rule along an edge, not a curved shape's own outline (a face's), which the labels draw.
    if (wide > SEAM_STRAIGHT) continue
    found.push({ px, fill, c: { x: mx, y: my }, dir, lo, hi })
  }
  // Pieces end to end, in line, and near: one line the JPEG broke.
  const root = found.map((_, k) => k)
  const top = (k: number): number => (root[k] === k ? k : (root[k] = top(root[k])))
  const end = (p: Piece, hiEnd: boolean): Pt => {
    const t = hiEnd ? p.hi : p.lo
    return { x: p.c.x + t * p.dir.x, y: p.c.y + t * p.dir.y }
  }
  const bridges: { a: number; px: number[] }[] = []
  for (let a = 0; a < found.length; a++)
    for (let b = a + 1; b < found.length; b++) {
      const p = found[a]
      const q = found[b]
      if (p.hi - p.lo < SEAM_PIECE || q.hi - q.lo < SEAM_PIECE) continue
      if (Math.abs(p.dir.x * q.dir.x + p.dir.y * q.dir.y) < SEAM_IN_LINE) continue
      for (const pe of [false, true])
        for (const qe of [false, true]) {
          const e = end(p, pe)
          const f = end(q, qe)
          const gap = hypot2(f.x - e.x, f.y - e.y)
          if (gap > SEAM_JOIN || gap < 1) continue
          // The gap runs the pieces' way, and each end faces the other.
          const ux = (f.x - e.x) / gap
          const uy = (f.y - e.y) / gap
          if (Math.abs(ux * p.dir.x + uy * p.dir.y) < SEAM_IN_LINE || Math.abs(ux * q.dir.x + uy * q.dir.y) < SEAM_IN_LINE) continue
          if ((ux * p.dir.x + uy * p.dir.y) * (pe ? 1 : -1) <= 0) continue
          root[top(a)] = top(b)
          bridges.push({ a, px: [Math.round(e.y) * w + Math.round(e.x), Math.round(f.y) * w + Math.round(f.x), ...between(Math.round(e.y) * w + Math.round(e.x), Math.round(f.y) * w + Math.round(f.x))] })
        }
    }
  const groups = new Map<number, number[]>()
  found.forEach((_, k) => {
    const r = top(k)
    const g = groups.get(r)
    if (g) g.push(k)
    else groups.set(r, [k])
  })
  let added = 0
  for (const members of groups.values()) {
    const queue: number[] = []
    let long = 0
    for (const k of members) {
      queue.push(...found[k].px)
      long += found[k].hi - found[k].lo + 1
    }
    if (long < SEAM_LONG || queue.length > SEAM_WIDE * long) continue
    // Its color: the one most of its pixels lie toward.
    const votes = new Map<number, number>()
    for (const i of queue) votes.set(line[i], (votes.get(line[i]) ?? 0) + 1)
    let k = -1
    for (const [c, v] of votes) if (k < 0 || v > votes.get(k)!) k = c
    // Beside a region of its color longer than it (an outline the labels have), not dashes of it.
    let drawnBeside = 0
    for (const i of queue) {
      const x = i % w
      let touches = false
      for (let dy = -1; dy <= 1 && !touches; dy++)
        for (let dx = -1; dx <= 1 && !touches; dx++) {
          const j = i + dy * w + dx
          if (x + dx >= 0 && x + dx < w && j >= 0 && j < n && labels[j] === k && pieces.compArea[pieces.comp[j]] >= queue.length) touches = true
        }
      if (touches) drawnBeside++
    }
    if (drawnBeside > SEAM_DRAWN * queue.length) continue
    const mine = new Set(queue)
    for (const m of members) for (const i of found[m].fill) mine.add(i)
    // The bridges between its pieces.
    for (const b of bridges) if (top(b.a) === top(members[0])) for (const i of b.px) mine.add(i)
    // Joined edge to edge: between two pixels that touch only at a corner, the one beside them more off the way.
    const all = [...mine]
    for (const i of all) {
      const x = i % w
      for (const dx of [-1, 1]) {
        const j = i + w + dx
        if (x + dx < 0 || x + dx >= w || j >= n || !mine.has(j) || mine.has(i + dx) || mine.has(i + w)) continue
        mine.add(strength[i + dx] >= strength[i + w] ? i + dx : i + w)
      }
    }
    for (const i of mine)
      if (labels[i] !== k) {
        labels[i] = k
        added++
      }
  }
  return added

  /** The pixels strictly between pixels `i` and `j`, along the straight way. */
  function between(i: number, j: number): number[] {
    const xi = i % w
    const yi = (i - xi) / w
    const xj = j % w
    const yj = (j - xj) / w
    const steps = Math.max(Math.abs(xj - xi), Math.abs(yj - yi))
    const out: number[] = []
    for (let t = 1; t < steps; t++) out.push(Math.round(yi + ((yj - yi) * t) / steps) * w + Math.round(xi + ((xj - xi) * t) / steps))
    return out
  }
}
