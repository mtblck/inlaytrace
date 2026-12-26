/**
 * A shape that narrows to a point (a whisker, a fang, the stroke of a brush)
 * fades as it thins: in a JPEG its last pixels are part its color and part
 * the color around it, and the palette gives them some color in between or
 * the ground's own. The clean-up then reads them as specks and the point is
 * lost: the taper ends blunt, or breaks where a few pixels dimmed and leaves
 * its tip behind as a blob.
 *
 * Here the taper is followed through the picture itself. From the thin end of
 * a piece, a pixel carries the taper on when it is nearer the piece's color
 * than the pixels two steps to both sides of it (a ridge of that color, one
 * pixel wide). Such pixels, in line with the end they leave, take the piece's
 * color: out to the point, or across a gap to the next piece of that color.
 */
import { hypot2, hypot3 } from './hypot'
import type { Rgb } from './palette'

/** A pixel carries a taper on when it is this much (RGB distance) nearer the taper's color than both pixels two steps to its sides. */
const TAPER_RIDGE = 45
/** The two sides this far apart (RGB) make an edge; an ink within BETWEEN_OFF of the way between them, and not within BETWEEN_ENDS of either, is their blend. */
const BETWEEN_APART = 40
const BETWEEN_OFF = 50
const BETWEEN_ENDS = 0.12
/** A pixel this far along from a side's color to the ink's (1 = the ink) has gone past it. */
const PAST_INK = 1.15
/** How far past a piece's end its taper is followed, in pixels. */
const TAPER_REACH = 7
/** Colors this close per channel are one ink (a palette can hold two blacks). */
const TAPER_ALIKE = 24
/** The end of a piece is read from its pixels within this of where the taper leaves it… */
const END_NEAR = 7
/** …where it must be at least this long… */
const END_LONG = 4
/** …no wider than this (a taper's end, not a shape's side)… */
const END_WIDE = 3.6
/** …and the taper must carry on past its far end, within this share of its distance from the end's line. */
const END_OFF = 0.45
/** A taper is the end of a shape: within this many pixels of ink from it, the ink fills a block this many pixels across. */
const TAPER_SEEK = 400
const TAPER_BODY = 4
/** A lone run past an end is a point only when this long; shorter is the end's own soft edge. */
const TIP_LEAST = 2
/** A piece this small across a gap is a dash of the taper: it need not show an end of its own. */
const DASH_AREA = 8
/** A piece of up to this many pixels between an ink and its ground can be the ink's fading. */
const BLEND_AREA = 12
/** A piece up to this many pixels, in a shade like the ink it touches, is that ink. */
const SHADE_AREA = 40
/** …when the two are within this per channel. */
const SHADE_ALIKE = 14

/** 1 at a * K + b for each two labels of the K whose colors are within `off` per channel, or that are one label. */
function within(rgbs: (Rgb | null)[], off: number): Uint8Array {
  const K = rgbs.length
  const out = new Uint8Array(K * K)
  for (let a = 0; a < K; a++)
    for (let b = 0; b < K; b++) {
      const p = rgbs[a]
      const q = rgbs[b]
      if (a === b || (p && q && Math.abs(p[0] - q[0]) <= off && Math.abs(p[1] - q[1]) <= off && Math.abs(p[2] - q[2]) <= off)) out[a * K + b] = 1
    }
  return out
}

/**
 * Join tapers to their points and across their breaks. Returns whether any
 * label changed. `rgbs`: each label's color, null where it has none. `tips`
 * is given the pixels followed, as their centers.
 */
export function joinTapers(labels: Int32Array, w: number, h: number, rgba: ArrayLike<number>, rgbs: (Rgb | null)[], scale = 1, tips?: { x: number; y: number }[]): boolean {
  const n = w * h
  const k = Math.max(1, scale)
  const reach = Math.round(TAPER_REACH * k)
  const near = Math.round(END_NEAR * k)
  const K = rgbs.length
  // Asked of every pixel and its neighbors, so worked out once for each two labels.
  const alikes = within(rgbs, TAPER_ALIKE)
  const sames = within(rgbs, SHADE_ALIKE)
  const alike = (a: number, b: number) => alikes[a * K + b] === 1
  /** The same ink in two palette entries: closer than any two colors a drawing sets side by side on purpose. */
  const same = (a: number, b: number) => sames[a * K + b] === 1
  const far = (i: number, c: Rgb) => hypot3(rgba[i * 4] - c[0], rgba[i * 4 + 1] - c[1], rgba[i * 4 + 2] - c[2])
  /** Whether pixel i's color lies beyond color `c`, seen from pixel `side`'s. */
  const past = (i: number, side: number, c: Rgb) => {
    const sr = rgba[side * 4]
    const sg = rgba[side * 4 + 1]
    const sb = rgba[side * 4 + 2]
    const vr = c[0] - sr
    const vg = c[1] - sg
    const vb = c[2] - sb
    const t = ((rgba[i * 4] - sr) * vr + (rgba[i * 4 + 1] - sg) * vg + (rgba[i * 4 + 2] - sb) * vb) / Math.max(1, vr * vr + vg * vg + vb * vb)
    return t > PAST_INK
  }
  const DIRS: [number, number][] = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ]
  // The search each pixel was last reached by (`pieceAt`, `shapeAt`): thousands of searches of a few pixels each.
  const reached = new Int32Array(n)
  let search = 0
  /** The pixels the last `pieceAt` found, all of the piece or its first `most`. */
  const piecePx: number[] = []
  /** The 4-connected piece of one label at pixel i, or null when it is larger than `most` pixels. */
  const pieceAt = (i: number, most: number): number[] | null => {
    const l = labels[i]
    search++
    reached[i] = search
    piecePx.length = 0
    piecePx.push(i)
    for (let q = 0; q < piecePx.length; q++) {
      const p = piecePx[q]
      const x = p % w
      for (let side = 0; side < 4; side++) {
        const j = side === 0 ? (x ? p - 1 : -1) : side === 1 ? (x < w - 1 ? p + 1 : -1) : side === 2 ? p - w : p + w
        if (j < 0 || j >= n || labels[j] !== l || reached[j] === search) continue
        if (piecePx.length >= most) return null
        reached[j] = search
        piecePx.push(j)
      }
    }
    return piecePx.slice()
  }

  const sized = new Uint8Array(n)
  /** Whether pixel i's piece is a few pixels only. */
  const small = (i: number) => {
    if (!sized[i]) {
      const is = pieceAt(i, BLEND_AREA * k * k) ? 1 : 2
      // Every pixel reached is of the one piece, whole or not.
      for (const q of piecePx) sized[q] = is
    }
    return sized[i] === 1
  }
  /**
   * Whether pixel i is a ridge of ink `l`'s color: nearer it than both pixels two steps to its sides, neither of
   * them the ink. 1 when the two sides are one ground, 2 when it runs along the edge between two colors.
   */
  const carries = (i: number, l: number): 0 | 1 | 2 => {
    let edge = false
    const c = rgbs[l]!
    const x = i % w
    const y = (i - x) / w
    const d = far(i, c)
    for (const [dx, dy] of DIRS) {
      const ax = x - 2 * dx
      const ay = y - 2 * dy
      const bx = x + 2 * dx
      const by = y + 2 * dy
      if (ax < 0 || bx < 0 || ax >= w || bx >= w || ay < 0 || by < 0 || ay >= h || by >= h) continue
      const a = ay * w + ax
      const b = by * w + bx
      if (alike(labels[a], l) || alike(labels[b], l)) continue
      if (far(a, c) - d < TAPER_RIDGE || far(b, c) - d < TAPER_RIDGE) continue
      // The pixel is part ink, part ground: on the way from each side's color to the ink's, not past it. Past it,
      // the "ink" is itself the blend (the gray between two dark keys is a ridge of every shade from theirs to its own).
      if (past(i, a, c) || past(i, b, c)) continue
      // Not the blend along an edge: there the color lies between the two sides (navy, where blue meets black).
      const ar = rgba[a * 4]
      const ag = rgba[a * 4 + 1]
      const ab = rgba[a * 4 + 2]
      const vr = rgba[b * 4] - ar
      const vg = rgba[b * 4 + 1] - ag
      const vb = rgba[b * 4 + 2] - ab
      const vv = vr * vr + vg * vg + vb * vb
      if (vv > BETWEEN_APART * BETWEEN_APART) {
        const t = ((c[0] - ar) * vr + (c[1] - ag) * vg + (c[2] - ab) * vb) / vv
        if (t > BETWEEN_ENDS && t < 1 - BETWEEN_ENDS && hypot3(c[0] - ar - t * vr, c[1] - ag - t * vg, c[2] - ab - t * vb) < BETWEEN_OFF) continue
      }
      const s = i - dy * w - dx
      const t = i + dy * w + dx
      if (far(s, c) < d - 4 || far(t, c) < d - 4) continue
      // The ground's own pixel, or a few pixels of some shade between: not a stripe of another color, which is a
      // ridge toward every color like it.
      if (labels[i] !== labels[a] && labels[i] !== labels[b] && !small(i)) continue
      if (vv <= BETWEEN_APART * BETWEEN_APART || alike(labels[a], labels[b])) return 1
      edge = true
    }
    return edge ? 2 : 0
  }
  const around = (i: number, each: (j: number) => void) => {
    const x = i % w
    const y = (i - x) / w
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue
        const nx = x + dx
        const ny = y + dy
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) each(ny * w + nx)
      }
  }

  // Grow every ink's ridges out of its edge, a pixel at a time. A pixel can carry more than one ink's taper
  // (a point's last pixels fade through the palette's shades of it), so each is tried.
  const claimed = new Set<number>()
  /** The claims that run along an edge between two colors. */
  const edges = new Set<number>()
  /** The ink each pixel last turned down, plus one: its other neighbors in that ink ask again. */
  const refused = new Int32Array(n)
  const claim = (j: number, l: number) => {
    if (refused[j] === l + 1) return false
    const c = carries(j, l)
    if (!c) {
      refused[j] = l + 1
      return false
    }
    claimed.add(j * K + l)
    if (c === 2) edges.add(j * K + l)
    return true
  }
  let front: number[] = []
  for (let i = 0; i < n; i++) {
    const l = labels[i]
    if (!rgbs[l]) continue
    const x = i % w
    // Inside its own ink, most pixels are: nothing to claim. (The same label all round first, which most of those have.)
    if (x > 0 && x < w - 1 && i >= w && i + w < n && labels[i - 1] === l && labels[i + 1] === l && labels[i - w] === l && labels[i + w] === l && labels[i - w - 1] === l && labels[i - w + 1] === l && labels[i + w - 1] === l && labels[i + w + 1] === l) continue
    if (x > 0 && x < w - 1 && i >= w && i + w < n && alike(labels[i - w - 1], l) && alike(labels[i - w], l) && alike(labels[i - w + 1], l) && alike(labels[i - 1], l) && alike(labels[i + 1], l) && alike(labels[i + w - 1], l) && alike(labels[i + w], l) && alike(labels[i + w + 1], l)) continue
    around(i, (j) => {
      if (alike(labels[j], l) || refused[j] === l + 1 || claimed.has(j * K + l) || !claim(j, l)) return
      front.push(j * K + l)
    })
  }
  const grown = [...front]
  for (let step = 1; step < reach && front.length; step++) {
    const next: number[] = []
    for (const key of front) {
      const l = key % K
      around((key - l) / K, (j) => {
        if (claimed.has(j * K + l) || alike(labels[j], l) || !claim(j, l)) return
        next.push(j * K + l)
      })
    }
    grown.push(...next)
    front = next
  }

  /**
   * Whether the ink at pixel `from` (and its like, touching) is a shape: somewhere within TAPER_SEEK pixels of it
   * the ink fills a block TAPER_BODY across. A web of thin lines never does.
   */
  const shapeAt = (from: number, l: number) => {
    const most = TAPER_SEEK * k * k
    const body = Math.round(TAPER_BODY * k)
    search++
    reached[from] = search
    const piece = [from]
    for (let q = 0; q < piece.length && piece.length < most; q++) {
      const i = piece[q]
      const x = i % w
      const y = (i - x) / w
      let full = x + body <= w && y + body <= h
      for (let dy = 0; dy < body && full; dy++) for (let dx = 0; dx < body && full; dx++) full = alike(labels[i + dy * w + dx], l)
      if (full) return true
      around(i, (j) => {
        if (reached[j] === search || !alike(labels[j], l)) return
        reached[j] = search
        piece.push(j)
      })
    }
    return false
  }

  /** The end of the piece at pixel `from` (of an ink like `l`): its pixels within END_NEAR, their line, length and width. Less those the search `not` reached. */
  const endAt = (from: number, l: number, not = -1) => {
    const fx = from % w
    const fy = (from - fx) / w
    // Every pixel of it lies in the square END_NEAR round `from`.
    const side = 2 * near + 1
    const box = new Uint8Array(side * side)
    box[near * side + near] = 1
    const has = (j: number) => {
      const jx = j % w
      const bx = jx - fx + near
      const by = (j - jx) / w - fy + near
      return bx >= 0 && by >= 0 && bx < side && by < side && box[by * side + bx] === 1
    }
    // The part of the square inside the image.
    const x0 = Math.max(0, fx - near)
    const x1 = Math.min(w - 1, fx + near)
    const y0 = Math.max(0, fy - near)
    const y1 = Math.min(h - 1, fy + near)
    const stack = [near * side + near]
    const xs: number[] = []
    const ys: number[] = []
    while (stack.length) {
      const cell = stack.pop()!
      const bx = cell % side
      const x = fx - near + bx
      const y = fy - near + (cell - bx) / side
      xs.push(x)
      ys.push(y)
      for (let ny = Math.max(y0, y - 1), yTo = Math.min(y1, y + 1); ny <= yTo; ny++)
        for (let nx = Math.max(x0, x - 1), xTo = Math.min(x1, x + 1); nx <= xTo; nx++) {
          const at = (ny - fy + near) * side + nx - fx + near
          const j = ny * w + nx
          if (box[at] || alikes[labels[j] * K + l] !== 1 || reached[j] === not) continue
          box[at] = 1
          stack.push(at)
        }
    }
    const m = xs.length
    let cx = 0
    let cy = 0
    for (let q = 0; q < m; q++) (cx += xs[q]), (cy += ys[q])
    cx /= m
    cy /= m
    let sxx = 0
    let sxy = 0
    let syy = 0
    for (let q = 0; q < m; q++) {
      const dx = xs[q] - cx
      const dy = ys[q] - cy
      sxx += dx * dx
      sxy += dx * dy
      syy += dy * dy
    }
    const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy)
    const ux = Math.cos(angle)
    const uy = Math.sin(angle)
    let lo = Infinity
    let hi = -Infinity
    for (let q = 0; q < m; q++) {
      const t = (xs[q] - cx) * ux + (ys[q] - cy) * uy
      if (t < lo) lo = t
      if (t > hi) hi = t
    }
    return { has, area: m, cx, cy, ux, uy, lo, hi, length: hi - lo + 1 }
  }
  type End = ReturnType<typeof endAt>
  /** Whether the run `g` leaves this end at its tip and carries on along its line. */
  const leaves = (e: End, gx: number, gy: number) => {
    if (e.length < END_LONG * k || e.area / e.length > END_WIDE * k) return false
    const along = (gx - e.cx) * e.ux + (gy - e.cy) * e.uy
    const tip = along > (e.lo + e.hi) / 2 ? e.hi : e.lo
    const off = Math.abs(-(gx - e.cx) * e.uy + (gy - e.cy) * e.ux)
    const past = tip === e.hi ? along - tip : tip - along
    return past > -1 && off <= 1 + END_OFF * Math.max(0, past)
  }

  /** Where these pixels meet their ink only corner to corner, fill the nearer corner: the passes after this count such pieces apart. */
  const link = (pixels: number[], to: number) => {
    const c = rgbs[to]!
    let filled = false
    for (const i of pixels) {
      const x = i % w
      const y = (i - x) / w
      for (const [dx, dy] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ]) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        if (!alike(labels[ny * w + nx], to)) continue
        const a = y * w + nx
        const b = ny * w + x
        if (alike(labels[a], to) || alike(labels[b], to)) continue
        labels[far(a, c) <= far(b, c) ? a : b] = to
        filled = true
      }
    }
    return filled
  }

  // Each run of ridge pixels: kept when it leaves a thin end in line, to a point or to another piece.
  const done = new Set<number>()
  /** The pixels a run has been given to an ink: no later run of another ink takes them back. */
  const given = new Set<number>()
  let changed = false
  for (const first of grown) {
    if (done.has(first)) continue
    const l = first % K
    done.add(first)
    const all: number[] = [(first - l) / K]
    for (let q = 0; q < all.length; q++)
      around(all[q], (j) => {
        const key = j * K + l
        if (done.has(key) || !claimed.has(key)) return
        done.add(key)
        all.push(j)
      })
    // Less what an earlier run already gave this ink.
    const run = all.filter((i) => !alike(labels[i], l) && !given.has(i))
    if (!run.length) continue
    let gx = 0
    let gy = 0
    let x0 = w
    let y0 = h
    let x1 = 0
    let y1 = 0
    for (const i of run) {
      const x = i % w
      const y = (i - x) / w
      gx += x
      gy += y
      if (x < x0) x0 = x
      if (y < y0) y0 = y
      if (x > x1) x1 = x
      if (y > y1) y1 = y
    }
    gx /= run.length
    gy /= run.length
    const span = hypot2(x1 - x0 + 1, y1 - y0 + 1)
    // A run is a line of pixels, not a patch of them.
    if (run.length > 2.2 * span) continue
    // The pieces of the ink it touches, apart from one another near it.
    const ends: { e: End; from: number }[] = []
    for (const i of run)
      around(i, (j) => {
        if (!alike(labels[j], l) || ends.some((p) => p.e.has(j))) return
        ends.push({ e: endAt(j, l), from: j })
      })
    if (!ends.length) continue
    // …of a shape, not of a few pixels in a shade of their own (a blot where two gray gaps cross narrows too).
    const fits = ends.filter((p) => leaves(p.e, gx, gy) && shapeAt(p.from, l))
    if (!fits.length) continue
    const dashes = ends.filter((p) => !fits.includes(p) && p.e.area <= DASH_AREA * k * k && p.e.length < near)
    const joined = fits.length + dashes.length >= 2
    if (!joined && span < TIP_LEAST * k) continue
    const to = labels[fits[0].from]
    // Where two inks run out side by side to one point (a fang half white, half gray), the pixels past them are
    // both inks' taper: each goes to the ink it lies straight on from, so neither hooks round the other's end.
    // …the other ink being a shape's thin end too, in line with the run as this one is.
    const ended = new Map<number, boolean>()
    const beside = (j: number) => {
      const label = labels[j]
      if (!ended.has(label)) ended.set(label, leaves(endAt(j, label), gx, gy) && shapeAt(j, label))
      return ended.get(label)!
    }
    const left = new Set(run)
    for (let pass = 0; !joined && pass < run.length && left.size; pass++) {
      const took: [number, number][] = []
      for (const i of left) {
        const x = i % w
        let own = false
        let other = -1
        for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
          if (j < 0 || j >= n || left.has(j)) continue
          if (alike(labels[j], to)) own = true
          else if (rgbs[labels[j]] && labels[j] !== labels[i] && claimed.has(i * K + labels[j]) && beside(j)) other = labels[j]
        }
        if (own) took.push([i, to])
        else if (other >= 0) took.push([i, other])
      }
      if (!took.length) break
      for (const [i, label] of took) (labels[i] = label), left.delete(i)
    }
    for (const i of left) labels[i] = to
    for (const i of run) given.add(i)
    if (tips) for (const i of run) tips.push({ x: (i % w) + 0.5, y: Math.floor(i / w) + 0.5 })
    link(run, to)
    // The blends left beside the join (a few pixels in a shade between the ink and the ground) go, pixel by
    // pixel, to whichever neighbor each is nearest: left as they are, they sit in the taper as a nick.
    for (const i of run)
      around(i, (j) => {
        if (alike(labels[j], to)) return
        const piece = pieceAt(j, DASH_AREA * k * k)
        if (!piece) return
        const own = labels[j]
        for (const q of piece) {
          let best = -1
          let bd = Infinity
          const x = q % w
          for (const m of [x > 0 ? q - 1 : -1, x < w - 1 ? q + 1 : -1, q - w, q + w]) {
            if (m < 0 || m >= n || labels[m] === own || !rgbs[labels[m]]) continue
            const d = far(q, rgbs[labels[m]]!)
            if (d < bd) (bd = d), (best = labels[m])
          }
          if (best >= 0) labels[q] = best
        }
      })
    changed = true
  }

  // A small piece in a shade like the ink it touches (the palette's second black, on the last stretch of a
  // taper) is that ink: left as its own region, the taper is fitted in two parts that meet askew.
  // Touching corner to corner counts: a point's last pixels step along a slant.
  const border = new Int32Array(K)
  for (let i = 0; i < n; i++) {
    const l = labels[i]
    if (!rgbs[l]) continue
    const x = i % w
    if (x > 0 && x < w - 1 && i >= w && i + w < n && labels[i - 1] === l && labels[i + 1] === l && labels[i - w] === l && labels[i + w] === l && labels[i - w - 1] === l && labels[i - w + 1] === l && labels[i + w - 1] === l && labels[i + w + 1] === l) continue
    let meets = false
    const y = (i - x) / w
    for (let jy = Math.max(0, y - 1), yTo = Math.min(h - 1, y + 1); jy <= yTo && !meets; jy++)
      for (let jx = Math.max(0, x - 1), xTo = Math.min(w - 1, x + 1); jx <= xTo; jx++) {
        const m = labels[jy * w + jx]
        if (m !== l) meets = same(m, l)
        // The same ink, but only across a corner: two regions to everything after this.
        else if (jx !== x && jy !== y) meets = !same(labels[y * w + jx], l) && !same(labels[jy * w + x], l)
        if (meets) break
      }
    if (!meets) continue
    const piece = pieceAt(i, SHADE_AREA * k * k)
    if (!piece) continue
    // A taper's last stretch is a sliver; a dot or a patch in a close shade is a mark of its own.
    let x0 = w
    let y0 = h
    let x1 = 0
    let y1 = 0
    for (const q of piece) {
      const qx = q % w
      const qy = (q - qx) / w
      if (qx < x0) x0 = qx
      if (qy < y0) y0 = qy
      if (qx > x1) x1 = qx
      if (qy > y1) y1 = qy
    }
    if (piece.length > END_WIDE * k * hypot2(x1 - x0 + 1, y1 - y0 + 1)) continue
    // The pixels of the piece, whole, are the ones that search reached.
    const inside = search
    // The like ink it borders most: of two as much, the first met.
    const met: number[] = []
    let from = -1
    for (const q of piece) {
      const x = q % w
      const y = (q - x) / w
      for (let jy = Math.max(0, y - 1), yTo = Math.min(h - 1, y + 1); jy <= yTo; jy++)
        for (let jx = Math.max(0, x - 1), xTo = Math.min(w - 1, x + 1); jx <= xTo; jx++) {
          const j = jy * w + jx
          if (reached[j] === inside || !same(labels[j], l)) continue
          if (!border[labels[j]]++) met.push(j)
        }
    }
    if (!met.length) continue
    for (const j of met) if (from < 0 || border[labels[j]] > border[labels[from]]) from = j
    const to = labels[from]
    for (const j of met) border[labels[j]] = 0
    // And it carries on from a thin end of that ink, in line: the taper's own last stretch, not a faint mark
    // lying on a shape of nearly its color (a leaf's vein).
    let px = 0
    let py = 0
    for (const q of piece) (px += q % w), (py += Math.floor(q / w))
    px /= piece.length
    py /= piece.length
    if (!leaves(endAt(from, to, inside), px, py) || !shapeAt(from, to)) continue
    if (to !== l) changed = true
    for (const q of piece) labels[q] = to
    changed = link(piece, to) || changed
  }
  return changed
}
