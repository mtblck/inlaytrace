/**
 * Thin lines the labels miss (#364).
 *
 * A pixel is labelled with the color that covers most of it, so a line that
 * never covers half a pixel (a hairline, a leaf's vein, a 1 px line lying
 * across two rows) has no label of its own, or one in dashes that the clean-up
 * takes for specks. But it is all there in the pixels: a line of width w and
 * color C over a flat color B changes the pixels across it by w · (C − B) in
 * all, however they share it. So, after the clean-up:
 *
 *  1. Every pixel is tried as the middle of a line's profile, down its column
 *     and along its row: a few pixels (the core) between two pairs of pixels
 *     that have one label and one flat color, B. The core's sum less B is the
 *     profile's integral, and its centroid the line's middle, between pixels.
 *     An edge between two colors has different sides and is no profile.
 *  2. Profiles in step from one column (or row) to the next are a line. Its
 *     integrals add up to w · length · (C − B) whatever its angle, which gives
 *     its color, the palette's color that lies that way from B, and its width.
 *     A line toward no color of the palette takes the color it would have at
 *     1 px wide.
 *  3. The pixels down the line's middle take its label, one pixel wide, and the
 *     line is returned with its middle and width, so its edges can be placed
 *     that far apart (see `thinEdge` in inlay.ts) instead of a pixel apart.
 *
 * A line the labels already draw is left to them, unless what they draw is
 * that line and no more: then it is theirs at a pixel wide and ours at its
 * own width. Noise has no run of profiles in step; a JPEG's ringing beside an
 * edge is weak beside the edge's step and toward no color of the palette; and
 * a stretch of a faint outline between two shades of a painting shows on past
 * its ends.
 *
 * The loops over pixels are plain functions and the generator only calls them
 * a row at a time (see pause.ts).
 */
import { fitChain, line as straight, type Cubic, type FitOptions } from './fit'
import { hypot2, hypot3 } from './hypot'
import { hexToRgb, oklab, toHex, type Rgb } from './palette'
import type { Pt } from './path'
import { finish, rows, type Pauses } from './pause'

/** A thin line found in the pixels: its middle (in the image's coordinates, a pixel's center at its index plus a half), its width in pixels, its label, and the label it lies on. */
export type ThinLine = { pts: Pt[]; width: number; label: number; host: number; pixels: number[] }

export type ThinOptions = {
  /** Saved without loss: finer limits. */
  exact: boolean
  /** How many times the image was enlarged before tracing: a line's profile is that much wider. */
  scale?: number
  /** Labels no line is looked for on (gradients). */
  skip?: (label: number) => boolean
  /** Pixels of faint shading: no line there either. */
  faint?: Uint8Array | null
}

/** The sides of a profile are flat when each of their pixels is within this (per channel, 0–255) of their mean: without loss, and in a JPEG. */
const FLAT = [6, 14]
/** A profile's middle pixel is at least this far (per channel) from its sides' color. */
const CENTER = [5, 9]
/** A profile's integral is at least this (levels × px): a quarter pixel of a faint vein, and in a JPEG what its noise seldom reaches. */
const STRENGTH = [9, 16]
/** No pixel of a profile lies the other way from its sides by more than this share of its strongest: a JPEG's ringing does. */
const LOBE = 0.3
/** In a JPEG a profile's strongest pixel is at least this share of the strongest step within RING_NEAR pixels across from it: an edge's ringing isn't. */
const RING = 0.25
const RING_NEAR = 8
/** Two profiles are one line's when their middles are within this many pixels across… */
const STEP = 1.25
/** …and their integrals point the same way in color (cosine). */
const SAME_WAY = 0.7
/** A run of profiles is cut at one weaker than this share of its median. */
const WEAK = 0.4
/** A line carries on past this many columns with no profile. */
const GAP = 2
/** Two pieces are one line's when an end of one is within this many pixels of an end of the other… */
const REACH = 4.5
/** …or within FAR, off the first's line by no more than DRIFT of the way, when the line shows in every pixel between them, CARRY of their strongest… */
const FAR = 16
const DRIFT = 0.12
const CARRY = 0.5
/** …they run the same way there (cosine)… */
const CARRIES_ON = 0.8
/** …and neither runs back over the other by more than this. */
const BACK = 1.5
/** A line that still shows (CARRY of its strongest) this many pixels past an end, over the color it lies on, is a piece of one that isn't followed: not drawn. */
const RUNS_ON = 6
/** A line is at least this long, in source pixels: without loss, and in a JPEG. */
const LONG = [5, 9]
/** This share of its profiles are at least half its mean strength. */
const STEADY = 0.75
/** Its middle wanders by no more than this (px, mean second difference): noise in step by chance does. */
const WANDER = [0.45, 0.6]
/** It differs from what it lies on by at least this at 1 px wide (OKLab): without loss, and in a JPEG. */
const SHOWS = [0.02, 0.035]
/** A palette color is the line's when the integral lies within this of the way to it (sine)… */
const TOWARD = 0.3
/** The width that color gives is between these (in source pixels). */
const WIDTHS = [0.3, 2.4]
/** …and that color is at least this share of as far from what the line lies on as the line's strongest pixel… */
const FULL = [0.9, 0.75]
/** A color within this of the best fit's sine fits as well. */
const AS_GOOD = 0.08
/** …which is at least this share of what a line that wide in that color gives a pixel it crosses squarely. */
const PEAK = 0.45
/** A line toward no palette color takes a palette color this close (OKLab) to what it measures, or one of its own. */
const SAME = 0.03
/** A line is left to the labels when this share of its middle pixels already has a label of its own. */
const DRAWN = 0.95
/** A line is taken from the labels when all they draw of it is within its profiles, but for this many pixels (and an eighth of its length). */
const SPILL = 4
/** …and it is one width all along: this share of its profiles are within these shares of their mean (a tapering stroke isn't, and the labels draw its taper). */
const STEADY_WIDTH = 0.85
const EVEN = [0.65, 1.5]
/** A line's width, drawn, is at least this (px): thinner renders as nothing. */
const THINNEST = 0.3
/** Saved without loss, a line whose strongest pixels are this much its color is one the labels had whole. */
const SOLID = 0.9
/** Pixels cut off by a line from the shape it lies on, this many or fewer, are no shape. */
const POCKET = 4
/** A JPEG line's middle is the mean of its profiles' this far each way along it. */
const EVEN_OUT = 3

/**
 * Find the thin lines the labels miss, give their middle pixels their label
 * (in place; a line in a color of its own adds it to `colors` and `drawn`),
 * and return them.
 */
export function thinLines(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], o: ThinOptions): ThinLine[] {
  return finish(thinLineSteps(labels, rgba, w, h, colors, drawn, o))
}

/** `thinLines` as steps, pausing between rows (see pause.ts). */
export function* thinLineSteps(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], o: ThinOptions): Pauses<ThinLine[]> {
  const lossy = o.exact ? 0 : 1
  const scale = Math.max(1, o.scale ?? 1)
  // The core's half-widths tried, narrowest first: a line up to a pixel wide, and one up to two or lying at a slant.
  const radii = [Math.ceil(scale), Math.ceil(2 * scale)]
  const ok = colors.map((c, l) => !!c && drawn[l] && !o.skip?.(l))
  // One profile found: where, which way it runs, its sides' label and color, its integral and its middle.
  const at: number[] = []
  const type: number[] = []
  const host: number[] = []
  const bg: number[] = []
  const sum: number[] = []
  const mid: number[] = []
  const peak: number[] = []
  const rad: number[] = []
  const found = [new Map<number, number>(), new Map<number, number>()]
  const scratch = new Float64Array(16)
  const ground = new Float64Array(3)
  yield* rows(0, h, detectRow)
  if (!at.length) return []
  const next = new Int32Array(at.length).fill(-1)
  const prev = new Int32Array(at.length).fill(-1)
  link()
  yield
  const lines = pick()
  yield
  return lines

  // The loops, in plain functions (see pause.ts).

  function detectRow(y: number) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (o.faint?.[i]) continue
      for (let t = 0; t < 2; t++) {
        // Type 0: a line running along the row, its profile down the column. Type 1: the other way.
        const across = t ? 1 : w
        const pos = t ? x : y
        const size = t ? w : h
        // Most pixels are the color of those either side: no line's middle, and no need to measure.
        const near = (radii[0] + 1) * across
        if (pos - radii[0] - 1 >= 0 && pos + radii[0] + 1 < size && !differs(i, i - near) && !differs(i, i + near)) continue
        for (let n = 0; n < radii.length; n++) {
          const R = radii[n]
          if (pos - R - 2 < 0 || pos + R + 2 >= size) break
          const r = profile(i, across, R)
          if (r === 0) continue
          if (r === 1) {
            // Measured over the wider core where that is a profile too: a slanted line's reaches past the narrow one.
            if (R === radii[0] && pos - radii[1] - 2 >= 0 && pos + radii[1] + 2 < size) profile(i, across, radii[1])
            found[t].set(i, at.length)
            rad.push(R)
            at.push(i)
            type.push(t)
            host.push(scratch[0])
            bg.push(scratch[1], scratch[2], scratch[3])
            sum.push(scratch[4], scratch[5], scratch[6])
            mid.push(scratch[7])
            peak.push(scratch[8])
          }
          break
        }
      }
    }
  }

  /** Whether pixels `i` and `j` are half of what a line's middle is off its sides apart, in any channel. */
  function differs(i: number, j: number) {
    const least = CENTER[lossy] / 2
    return Math.abs(rgba[i * 4] - rgba[j * 4]) >= least || Math.abs(rgba[i * 4 + 1] - rgba[j * 4 + 1]) >= least || Math.abs(rgba[i * 4 + 2] - rgba[j * 4 + 2]) >= least
  }

  /**
   * The profile through pixel `i` across `across`, with a core `R` either side: 1 when it is a line's and `i` its
   * middle pixel (the answer in `scratch`), 2 when it is a line's with its middle elsewhere, 0 when the core is
   * too narrow to say (try a wider one) or there is nothing here.
   */
  function profile(i: number, across: number, R: number): 0 | 1 | 2 {
    const f1 = i - (R + 2) * across
    const f2 = i - (R + 1) * across
    const f3 = i + (R + 1) * across
    const f4 = i + (R + 2) * across
    const l = labels[f2]
    if (labels[f1] !== l || labels[f3] !== l || labels[f4] !== l || !ok[l]) return 0
    const flat = FLAT[lossy]
    const b = ground
    let far = 0
    for (let c = 0; c < 3; c++) {
      const v1 = rgba[f1 * 4 + c]
      const v2 = rgba[f2 * 4 + c]
      const v3 = rgba[f3 * 4 + c]
      const v4 = rgba[f4 * 4 + c]
      const m = (v1 + v2 + v3 + v4) / 4
      if (Math.abs(v1 - m) > flat || Math.abs(v2 - m) > flat || Math.abs(v3 - m) > flat || Math.abs(v4 - m) > flat) return 0
      b[c] = m
      far = Math.max(far, Math.abs(rgba[i * 4 + c] - m))
    }
    if (far < CENTER[lossy]) return 0
    let s0 = 0
    let s1 = 0
    let s2 = 0
    for (let k = -R; k <= R; k++) {
      const j = (i + k * across) * 4
      if (rgba[j + 3] < 128) return 0
      s0 += rgba[j] - b[0]
      s1 += rgba[j + 1] - b[1]
      s2 += rgba[j + 2] - b[2]
    }
    const size = hypot3(s0, s1, s2)
    if (size < STRENGTH[lossy]) return 0
    // Each pixel's part of it, along the way the whole lies.
    let top = -Infinity
    let topAt = 0
    let low = 0
    let moment = 0
    for (let k = -R; k <= R; k++) {
      const j = (i + k * across) * 4
      const p = ((rgba[j] - b[0]) * s0 + (rgba[j + 1] - b[1]) * s1 + (rgba[j + 2] - b[2]) * s2) / size
      if (p > top) (top = p), (topAt = k)
      if (p < low) low = p
      moment += k * p
    }
    if (low < -LOBE * top) return 0
    if (topAt !== 0) return 2
    if (lossy && top < RING * edgeNear(i, across, R + 3, b)) return 0
    scratch[0] = l
    scratch[1] = b[0]
    scratch[2] = b[1]
    scratch[3] = b[2]
    scratch[4] = s0
    scratch[5] = s1
    scratch[6] = s2
    scratch[7] = Math.max(-R, Math.min(R, moment / size))
    scratch[8] = top
    return 1
  }

  /**
   * The strongest step from `b` within RING_NEAR pixels either way across from `i`, starting `from` pixels out: an
   * edge that near rings in a JPEG, in bands along it.
   */
  function edgeNear(i: number, across: number, from: number, b: ArrayLike<number>) {
    const pos = across === 1 ? i % w : (i - (i % w)) / w
    const size = across === 1 ? w : h
    let most = 0
    for (let k = from; k < from + RING_NEAR; k++)
      for (const side of [-k, k]) {
        if (pos + side < 0 || pos + side >= size) continue
        const j = (i + side * across) * 4
        const far = Math.max(Math.abs(rgba[j] - b[0]), Math.abs(rgba[j + 1] - b[1]), Math.abs(rgba[j + 2] - b[2]))
        if (far > most) most = far
      }
    return most
  }

  /** Each profile to the one that carries it on in the next column (row), the nearest across. */
  function link() {
    for (let d = 0; d < at.length; d++) {
      const t = type[d]
      const along = t ? w : 1
      const across = t ? 1 : w
      // The next column is the next pixel along; not past the row's end.
      let best = -1
      let bd = STEP
      // The next column, or past a gap of up to GAP columns where a profile failed (a JPEG's block edge).
      for (let step = 1; step <= 1 + GAP && best < 0; step++) {
        if (!t && (at[d] % w) + step >= w) break
        for (let k = -step; k <= step; k++) {
          const e = found[t].get(at[d] + step * along + k * across)
          if (e === undefined || host[e] !== host[d]) continue
          const gap = Math.abs(k + mid[e] - mid[d]) / step
          const cos = (sum[d * 3] * sum[e * 3] + sum[d * 3 + 1] * sum[e * 3 + 1] + sum[d * 3 + 2] * sum[e * 3 + 2]) / (size3(sum, d) * size3(sum, e))
          if (gap < bd && cos >= SAME_WAY) (bd = gap), (best = e)
        }
      }
      if (best < 0) continue
      const rival = prev[best]
      if (rival >= 0) {
        const steps = t ? Math.floor(at[best] / w) - Math.floor(at[rival] / w) : (at[best] % w) - (at[rival] % w)
        const gap = Math.abs((at[best] - at[rival] - steps * along) / across + mid[best] - mid[rival]) / steps
        if (gap <= bd) continue
        next[rival] = -1
      }
      next[d] = best
      prev[best] = d
    }
  }

  /** Where profile `d` puts the line's middle. */
  function point(d: number): Pt {
    const x = at[d] % w
    const y = (at[d] - x) / w
    return type[d] ? { x: x + 0.5 + mid[d], y: y + 0.5 } : { x: x + 0.5, y: y + 0.5 + mid[d] }
  }

  /**
   * The lines. A run of profiles one way is a piece of a line: a slanted line is found both ways, so each run
   * keeps its longest stretch off the pixels a longer run has; a curved one, or one in a JPEG (whose profiles fail
   * at its block edges), is pieces end to end, which are joined. Each line found has its middle pixels relabelled.
   */
  function pick() {
    const chains: number[][] = []
    for (let d = 0; d < at.length; d++) {
      if (prev[d] >= 0) continue
      const chain = [d]
      for (let e = next[d]; e >= 0; e = next[e]) chain.push(e)
      if (chain.length < 3) continue
      // Cut where it is much weaker than its usual: a JPEG's ringing carries a line on to the end of its block.
      const sizes = chain.map((e) => size3(sum, e)).sort((a, b) => a - b)
      const least = WEAK * sizes[sizes.length >> 1]
      let from = 0
      for (let k = 0; k <= chain.length; k++)
        if (k === chain.length || size3(sum, chain[k]) < least) {
          if (k - from >= 3) chains.push(from === 0 && k === chain.length ? chain : chain.slice(from, k))
          from = k + 1
        }
    }
    chains.sort((a, b) => b.length - a.length || a[0] - b[0])
    const taken = new Set<number>()
    const pieces: number[][] = []
    for (const whole of chains) {
      let from = 0
      let best: [number, number] = [0, 0]
      for (let k = 0; k <= whole.length; k++)
        if (k === whole.length || taken.has(at[whole[k]])) {
          if (k - from > best[1] - best[0]) best = [from, k]
          from = k + 1
        }
      const chain = best[0] === 0 && best[1] === whole.length ? whole : whole.slice(best[0], best[1])
      if (chain.length < 3) continue
      pieces.push(chain)
      for (const d of chain) {
        const x = at[d] % w
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (x + dx >= 0 && x + dx < w) taken.add(at[d] + dy * w + dx)
      }
    }
    const labs = colors.map((c, l) => (ok[l] ? oklab(hexToRgb(c)) : null))
    const rgbs = colors.map((c, l) => (ok[l] ? hexToRgb(c) : null))
    const out: ThinLine[] = []
    for (const parts of joined(pieces)) {
      const line = measure(parts, labs, rgbs)
      if (!line) continue
      out.push(line.line)
      for (const i of line.clear) labels[i] = line.line.host
      for (const i of line.line.pixels) if (labels[i] === line.line.host) labels[i] = line.line.label
      pockets(line.line)
    }
    return out
  }

  /**
   * A line drawn beside a shape's edge, or back along itself, cuts a pixel or two of what it lies on off from the
   * rest: no shape, and after the clean-up. Each goes to the shape it touches most that isn't the line, or, with
   * the line all round it, to the line.
   */
  function pockets(line: ThinLine) {
    const { host, label, pixels } = line
    const own = new Set(pixels)
    const seen = new Set<number>()
    for (let k = 0, n = pixels.length; k < n; k++)
      for (const start of [pixels[k] - 1, pixels[k] + 1, pixels[k] - w, pixels[k] + w]) {
        if (start < 0 || start >= w * h || labels[start] !== host || seen.has(start) || (Math.abs((start % w) - (pixels[k] % w)) > 1)) continue
        const pocket = [start]
        seen.add(start)
        const touch = new Map<number, number>()
        for (let q = 0; q < pocket.length && pocket.length <= POCKET; q++) {
          const i = pocket[q]
          const x = i % w
          for (const j of [i - 1, i + 1, i - w, i + w]) {
            if (j < 0 || j >= w * h || Math.abs((j % w) - x) > 1) continue
            if (labels[j] === host) {
              if (!seen.has(j)) seen.add(j), pocket.push(j)
            } else if (!own.has(j)) touch.set(labels[j], (touch.get(labels[j]) ?? 0) + 1)
          }
        }
        if (pocket.length > POCKET) {
          // The broad of the shape: its pixels can be walked again from another start.
          for (const i of pocket) seen.delete(i)
          seen.add(start)
          continue
        }
        let to = -1
        let most = 0
        for (const [l, count] of touch) if (l >= 0 && l !== label && count > most) (most = count), (to = l)
        for (const i of pocket) {
          labels[i] = to < 0 ? label : to
          if (to < 0) pixels.push(i), own.add(i)
        }
      }
  }

  /** Pieces joined end to end where one carries the other on: each line as its pieces in order, each turned to run the line's way. */
  function joined(pieces: number[][]): number[][][] {
    type End = { piece: number; last: boolean; at: Pt; dir: Pt }
    const ends: End[] = []
    const way: Rgb[] = []
    const ground: Rgb[] = []
    const strong: number[] = []
    pieces.forEach((c, p) => {
      const m = c.length
      const a = point(c[0])
      const a2 = point(c[Math.min(4, m - 1)])
      const b = point(c[m - 1])
      const b2 = point(c[Math.max(0, m - 5)])
      const la = hypot2(a.x - a2.x, a.y - a2.y) || 1
      const lb = hypot2(b.x - b2.x, b.y - b2.y) || 1
      ends.push({ piece: p, last: false, at: a, dir: { x: (a.x - a2.x) / la, y: (a.y - a2.y) / la } }, { piece: p, last: true, at: b, dir: { x: (b.x - b2.x) / lb, y: (b.y - b2.y) / lb } })
      const S: Rgb = [0, 0, 0]
      const B: Rgb = [0, 0, 0]
      for (const d of c)
        for (let k = 0; k < 3; k++) {
          S[k] += sum[d * 3 + k]
          B[k] += bg[d * 3 + k] / m
        }
      const size = hypot3(S[0], S[1], S[2]) || 1
      way.push([S[0] / size, S[1] / size, S[2] / size])
      ground.push(B)
      strong.push(c.map((d) => peak[d]).sort((a, b) => a - b)[m >> 1])
    })
    const CELL = FAR
    const grid = new Map<number, number[]>()
    const key = (p: Pt) => Math.floor(p.y / CELL) * 65536 + Math.floor(p.x / CELL)
    ends.forEach((e, k) => {
      const list = grid.get(key(e.at))
      if (list) list.push(k)
      else grid.set(key(e.at), [k])
    })
    const pairs: [number, number, number][] = []
    ends.forEach((e, k) => {
      for (let cy = -1; cy <= 1; cy++)
        for (let cx = -1; cx <= 1; cx++)
          for (const j of grid.get(key({ x: e.at.x + cx * CELL, y: e.at.y + cy * CELL })) ?? []) {
            const f = ends[j]
            if (j <= k || f.piece === e.piece || host[pieces[f.piece][0]] !== host[pieces[e.piece][0]]) continue
            const dx = f.at.x - e.at.x
            const dy = f.at.y - e.at.y
            const dist = hypot2(dx, dy)
            if (dist > FAR || e.dir.x * f.dir.x + e.dir.y * f.dir.y > -CARRIES_ON) continue
            if (dx * e.dir.x + dy * e.dir.y < -BACK || Math.abs(dx * e.dir.y - dy * e.dir.x) > STEP + (dist > REACH ? DRIFT * dist : 0)) continue
            const a = way[e.piece]
            const b = way[f.piece]
            if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < SAME_WAY) continue
            // Further apart, only when the line shows all the way between them: its profiles failed there
            // (a JPEG's block, a mark beside it), the line didn't.
            if (dist > REACH) {
              const least = CARRY * Math.min(strong[e.piece], strong[f.piece])
              let shown = true
              for (let t = 1; t < dist && shown; t++) shown = shows(e.at.x + (dx * t) / dist, e.at.y + (dy * t) / dist, e.dir, ground[e.piece], a, least) > 0
              if (!shown) continue
            }
            pairs.push([dist, k, j])
          }
    })
    pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])
    const to = new Int32Array(ends.length).fill(-1)
    for (const [, k, j] of pairs)
      if (to[k] < 0 && to[j] < 0) {
        to[k] = j
        to[j] = k
      }
    const done = new Uint8Array(pieces.length)
    const lines: number[][][] = []
    for (let p = 0; p < pieces.length; p++) {
      if (done[p]) continue
      // Back to the line's first piece (or right round a loop), then along it.
      let start = 2 * p
      for (let e = to[start]; e >= 0 && e >> 1 !== p; e = to[start]) start = e ^ 1
      const parts: number[][] = []
      for (let e = start; e >= 0 && !done[e >> 1]; ) {
        const q = e >> 1
        done[q] = 1
        parts.push(e & 1 ? pieces[q].slice().reverse() : pieces[q])
        const far = to[e ^ 1]
        e = far
      }
      lines.push(parts)
    }
    return lines
  }

  /**
   * Whether a line shows at (x, y), running the way of `dir`: the pixel there or one beside it across the line is
   * `least` or more off `B` the way `S` (a unit) lies. 1 when that pixel has the label `on`, 2 when another, 0 when not.
   */
  function shows(x: number, y: number, dir: Pt, B: ArrayLike<number>, S: ArrayLike<number>, least: number, on = -1): 0 | 1 | 2 {
    const px = Math.floor(x)
    const py = Math.floor(y)
    if (px < 1 || py < 1 || px >= w - 1 || py >= h - 1) return 0
    const across = Math.abs(dir.x) >= Math.abs(dir.y) ? w : 1
    let best = -Infinity
    let at = 0
    for (let k = -1; k <= 1; k++) {
      const i = py * w + px + k * across
      const dev = (rgba[i * 4] - B[0]) * S[0] + (rgba[i * 4 + 1] - B[1]) * S[1] + (rgba[i * 4 + 2] - B[2]) * S[2]
      if (dev > best) (best = dev), (at = i)
    }
    return best < least ? 0 : labels[at] === on ? 1 : 2
  }

  /** A line's pieces as a line, or null when it isn't one worth drawing: the line, and the pixels down its middle (4-connected). */
  function measure(parts: number[][], labs: (Rgb | null)[], rgbs: (Rgb | null)[]): { line: ThinLine; clear: number[] } | null {
    const first = parts[0][0]
    const l = host[first]
    let m = 0
    for (const part of parts) m += part.length
    const pts: Pt[] = []
    const S = [0, 0, 0]
    const B = [0, 0, 0]
    const peaks: number[] = []
    let own = 0
    const carried = new Map<number, number>()
    let length = 0
    let wander = 0
    let turns = 0
    for (const part of parts) {
      const n = part.length
      let before: Pt | null = null
      let before2: Pt | null = null
      let along = 0
      // Where this piece runs back over the last one's end, the line's middle is the last one's.
      const end = pts.length ? pts[pts.length - 1] : null
      const end2 = pts.length > 1 ? pts[Math.max(0, pts.length - 4)] : null
      for (const d of part) {
        const p = point(d)
        if (before) along += hypot2(p.x - before.x, p.y - before.y)
        if (before && before2) (wander += hypot2(p.x + before2.x - 2 * before.x, p.y + before2.y - 2 * before.y)), turns++
        before2 = before
        before = p
        if (!end || !end2 || (p.x - end.x) * (end.x - end2.x) + (p.y - end.y) * (end.y - end2.y) > 0) pts.push(p)
        for (let c = 0; c < 3; c++) {
          S[c] += sum[d * 3 + c]
          B[c] += bg[d * 3 + c] / m
        }
        peaks.push(peak[d])
        if (labels[at[d]] !== l) {
          own++
          carried.set(labels[at[d]], (carried.get(labels[at[d]]) ?? 0) + 1)
        }
      }
      length += (along * n) / (n - 1)
    }
    // The line's strongest pixel, but for the few a JPEG overshoots.
    peaks.sort((a, b) => a - b)
    const top = peaks[Math.floor(0.9 * (m - 1))]
    if (length < LONG[lossy] * scale || (turns && wander / turns > WANDER[lossy] * scale)) return null
    const size = hypot3(S[0], S[1], S[2])
    let steady = 0
    let even = 0
    for (const part of parts)
      for (const d of part) {
        const share = ((sum[d * 3] * S[0] + sum[d * 3 + 1] * S[1] + sum[d * 3 + 2] * S[2]) / size / size) * m
        if (share >= 0.5) steady++
        if (share >= EVEN[0] && share <= EVEN[1]) even++
      }
    if (steady < STEADY * m) return null
    // What the line adds to a pixel it crosses, were it one source pixel wide.
    const per: Rgb = [S[0] / length / scale, S[1] / length / scale, S[2] / length / scale]
    const shown: Rgb = [clamp(B[0] + per[0]), clamp(B[1] + per[1]), clamp(B[2] + per[2])]
    const labB = oklab([B[0], B[1], B[2]])
    const labShown = oklab(shown)
    if (hypot3(labShown[0] - labB[0], labShown[1] - labB[1], labShown[2] - labB[2]) < SHOWS[lossy]) return null
    // Its color: the palette's that lies the way the line does from what it is on. A pale wide line and a strong
    // thin one add up the same, so of the colors about as much that way, the nearest, which draws it widest.
    const amount = hypot3(per[0], per[1], per[2])
    const fits: { k: number; sine: number; far: number; wide: number }[] = []
    let bs = TOWARD
    for (let k = 0; k < rgbs.length; k++) {
      const C = rgbs[k]
      if (!C || k === l) continue
      const v = [C[0] - B[0], C[1] - B[1], C[2] - B[2]]
      const far = hypot3(v[0], v[1], v[2])
      if (far < 1 || far < FULL[lossy] * top) continue
      const wide = (per[0] * v[0] + per[1] * v[1] + per[2] * v[2]) / (far * far)
      if (wide <= 0) continue
      const sine = hypot3(per[0] - wide * v[0], per[1] - wide * v[1], per[2] - wide * v[2]) / amount
      if (sine >= TOWARD) continue
      fits.push({ k, sine, far, wide })
      if (sine < bs) bs = sine
    }
    let label = -1
    let width = 0
    let bfar = Infinity
    for (const f of fits) if (f.sine <= bs + AS_GOOD && f.far < bfar) (bfar = f.far), (label = f.k), (width = f.wide)
    // Where the labels draw some of it (dashes, or a line whose faint end they miss), the rest carries on in their color.
    let most = 0
    let carry = -1
    for (const [k, count] of carried) if (ok[k] && count > most) (most = count), (carry = k)
    const carries = fits.find((f) => f.k === carry)
    if (carries) {
      label = carry
      width = Math.min(WIDTHS[1], Math.max(WIDTHS[0], carries.wide)) * scale
    } else if (label >= 0) {
      // The color it lies toward says how wide it is: too wide is a shape for the labels, and a line that thin
      // in a color that strong has a pixel more its color than any here.
      if (width > WIDTHS[1] || width < WIDTHS[0] || top < PEAK * Math.min(1, width) * bfar) return null
      // Saved without loss, a line with pixels all its color the labels had whole, and the clean-up folded it by
      // choice (a faint outline between two shades of a painting, which Keep painted outlines is for): not
      // brought back here. In a JPEG they had it in pieces, and it went piece by piece.
      if (!lossy && top >= SOLID * bfar) return null
      width *= scale
    }
    // A stretch of a line that shows on past either end, over the same color, is a piece of something the
    // profiles can't follow (an outline between two shades): drawn, it is dashes.
    const unitS = [S[0] / size, S[1] / size, S[2] / size]
    for (const [end, from] of [
      [pts[0], pts[Math.min(4, pts.length - 1)]],
      [pts[pts.length - 1], pts[Math.max(0, pts.length - 5)]],
    ]) {
      const far = hypot2(end.x - from.x, end.y - from.y) || 1
      const dir = { x: (end.x - from.x) / far, y: (end.y - from.y) / far }
      let on = 0
      for (let t = 2; t < 2 + RUNS_ON && shows(end.x + t * dir.x, end.y + t * dir.y, dir, B, unitS, CARRY * top, l) === 1; t++) on++
      if (on === RUNS_ON) return null
    }
    // A line the labels draw is theirs, unless what they draw is this line and nothing more: then it is taken
    // from them, to be drawn at the width measured, not in whole pixels. (Not one wider than a thin line is: that one the labels draw well.)
    const clear = carries && carries.wide >= WIDTHS[0] && carries.wide <= WIDTHS[1] && even >= STEADY_WIDTH * m ? labelled(parts, carry, m) : null
    if (!clear && own >= DRAWN * m) return null
    // In a JPEG only toward a color of the palette: its ringing beside an edge is a line of no color the picture has.
    if (label < 0 && lossy) return null
    if (label < 0) {
      // A color the palette hasn't: the line at one pixel wide, in the color that draws.
      let nearest = SAME
      for (let k = 0; k < labs.length; k++) {
        const q = labs[k]
        if (!q || k === l) continue
        const dist = hypot3(labShown[0] - q[0], labShown[1] - q[1], labShown[2] - q[2])
        if (dist < nearest) (nearest = dist), (label = k)
      }
      width = scale
      if (label < 0) {
        label = colors.push(toHex(shown)) - 1
        drawn.push(true)
        ok.push(true)
        labs.push(labShown)
        rgbs.push(shown)
      }
    }
    // The pixels down its middle, joined edge to edge: between two that touch at a corner, the one more the line's.
    const pixels: number[] = []
    const cell = (p: Pt) => Math.min(h - 1, Math.max(0, Math.floor(p.y))) * w + Math.min(w - 1, Math.max(0, Math.floor(p.x)))
    for (let k = 0; k < pts.length; k++) {
      const i = cell(pts[k])
      if (k) {
        let before = pixels[pixels.length - 1]
        for (;;) {
          const dx = Math.sign((i % w) - (before % w))
          const dy = Math.sign(Math.floor(i / w) - Math.floor(before / w))
          if (!dx && !dy) break
          const a = before + dx
          const b = before + dy * w
          before = !dy ? a : !dx ? b : toward(a, B, S) >= toward(b, B, S) ? a : b
          pixels.push(before)
        }
      } else pixels.push(i)
    }
    // A JPEG moves each profile's middle a little its own way: evened out along the line, the ends where they are.
    const evened = lossy
      ? pts.map((_, k) => {
          const r = Math.min(EVEN_OUT, k, pts.length - 1 - k)
          let x = 0
          let y = 0
          for (let j = k - r; j <= k + r; j++) (x += pts[j].x), (y += pts[j].y)
          return { x: x / (2 * r + 1), y: y / (2 * r + 1) }
        })
      : pts
    return { line: { pts: evened, width: Math.max(THINNEST, width), label, host: l, pixels }, clear: clear ?? [] }
  }

  /**
   * The pixels labelled `label` that touch a line's profiles, when they are the line and little more: all within
   * the profiles' cores but for SPILL of them (an end, a pixel between two pieces). Else null.
   */
  function labelled(parts: number[][], label: number, m: number): number[] | null {
    const cores = new Set<number>()
    const seen = new Set<number>()
    const stack: number[] = []
    for (const part of parts)
      for (const d of part) {
        const across = type[d] ? 1 : w
        for (let k = -rad[d]; k <= rad[d]; k++) cores.add(at[d] + k * across)
        if (labels[at[d]] === label && !seen.has(at[d])) (seen.add(at[d]), stack.push(at[d]))
      }
    let spill = 0
    const most = SPILL * scale + m / 8
    while (stack.length) {
      const i = stack.pop()!
      if (!cores.has(i) && ++spill > most) return null
      const x = i % w
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < labels.length && labels[j] === label && !seen.has(j)) (seen.add(j), stack.push(j))
    }
    return [...seen]
  }

  /** How much of pixel `i`, less `B`, lies the way of `S`. */
  function toward(i: number, B: number[], S: number[]) {
    return (rgba[i * 4] - B[0]) * S[0] + (rgba[i * 4 + 1] - B[1]) * S[1] + (rgba[i * 4 + 2] - B[2]) * S[2]
  }
}

const size3 = (v: number[], d: number) => hypot3(v[d * 3], v[d * 3 + 1], v[d * 3 + 2]) || 1
const clamp = (v: number) => Math.min(255, Math.max(0, Math.round(v)))

/** A line's middle is fitted this closely (px) at most: its two edges are the fit set off each way, so they show what it misses twice. */
const MID_FIT = 0.35
/** A line found runs this far (px) past its first and last profile: the half pixel of each end's column. */
const PAST = 0.5

const unit = (x: number, y: number): Pt => {
  const l = hypot2(x, y)
  return l > 1e-9 ? { x: x / l, y: y / l } : { x: 0, y: 0 }
}

/** A line's middle, carried on `PAST` each end the way it runs there. */
function middle(line: ThinLine): Pt[] {
  const pts = line.pts
  const n = pts.length
  const a = unit(pts[0].x - pts[Math.min(3, n - 1)].x, pts[0].y - pts[Math.min(3, n - 1)].y)
  const b = unit(pts[n - 1].x - pts[Math.max(0, n - 4)].x, pts[n - 1].y - pts[Math.max(0, n - 4)].y)
  return [{ x: pts[0].x + PAST * a.x, y: pts[0].y + PAST * a.y }, ...pts, { x: pts[n - 1].x + PAST * b.x, y: pts[n - 1].y + PAST * b.y }]
}

/**
 * The outline of a thin line as one closed loop: its middle fitted, then set off half its width each way, with
 * square ends. Both edges are the same curve, so the line keeps its width where two edges fitted apart would
 * pinch or cross.
 */
export function thinOutline(line: ThinLine, fit: FitOptions): Cubic[] {
  const mid = fitChain(middle(line), false, { tolerance: Math.min(fit.tolerance, MID_FIT), cornerAngle: fit.cornerAngle, ...(fit.snap === undefined ? {} : { snap: fit.snap }) })
  if (!mid.length) return []
  const d = line.width / 2
  const side = (k: number): Cubic[] =>
    mid.map(([p0, c1, c2, p3]) => {
      const chord = unit(p3.x - p0.x, p3.y - p0.y)
      const t0 = hypot2(c1.x - p0.x, c1.y - p0.y) > 1e-6 ? unit(c1.x - p0.x, c1.y - p0.y) : chord
      const t1 = hypot2(p3.x - c2.x, p3.y - c2.y) > 1e-6 ? unit(p3.x - c2.x, p3.y - c2.y) : chord
      const off = (p: Pt, t: Pt): Pt => ({ x: p.x - k * d * t.y, y: p.y + k * d * t.x })
      return [off(p0, t0), off(c1, t0), off(c2, t1), off(p3, t1)]
    })
  const out: Cubic[] = []
  const add = (c: Cubic) => {
    // Where the middle turns a corner the two pieces' edges don't meet: a short line across.
    const last = out[out.length - 1]
    if (last && hypot2(last[3].x - c[0].x, last[3].y - c[0].y) > 1e-6) out.push(straight(last[3], c[0]))
    out.push(c)
  }
  const left = side(1)
  const right = side(-1)
  for (const c of left) add(c)
  for (let k = right.length - 1; k >= 0; k--) add([right[k][3], right[k][2], right[k][1], right[k][0]])
  out.push(straight(out[out.length - 1][3], out[0][0]))
  return out
}

/** `p` moved onto the outline of a thin line: to half its width from its middle, on the side `p` is, and no further past its ends than they are. */
export function ontoThin(line: ThinLine, p: Pt): Pt {
  const pts = middle(line)
  let bd = Infinity
  let foot = pts[0]
  let dir = unit(1, 0)
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1]
    const b = pts[k]
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
    if (len2 < 1e-12) continue
    const t = Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2))
    const f = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }
    const dist = hypot2(p.x - f.x, p.y - f.y)
    if (dist < bd) (bd = dist), (foot = f), (dir = unit(b.x - a.x, b.y - a.y))
  }
  const across = (p.x - foot.x) * -dir.y + (p.y - foot.y) * dir.x
  const d = line.width / 2
  // Past an end the foot is the end itself: then as far across as `p` is, within the line's width.
  const along = (p.x - foot.x) * dir.x + (p.y - foot.y) * dir.y
  const off = Math.abs(along) > 1e-6 ? Math.max(-d, Math.min(d, across)) : across < 0 ? -d : d
  return { x: foot.x - off * dir.y, y: foot.y + off * dir.x }
}
