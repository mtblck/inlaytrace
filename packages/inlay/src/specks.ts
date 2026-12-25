/**
 * Clean-up (step 2 of inlay.ts), the passes on small pieces: spurs (`despur`), dashes and diagonal joins of a
 * line (`joinDashes`, `joinDiagonals`), specks (`mergeSpecks`, `keepGlints`) and slivers (`mergeSlivers`), with the
 * test for a small mark that stands out and is kept (`standsOut`), and the clean-up's sizes (`sizesAt`).
 */
import { oklabInto, type Rgb } from './palette'
import { hypot2, hypot3 } from './hypot'
import { findRoot } from './bulk'
import { finish, rows, spans, type Pauses } from './pause'
import { RegionMap, VOID, type Regions } from './regions'

// ---- 2. Spurs and specks ------------------------------------------------------------

/**
 * A pixel whose eight neighbours are at least seven of one other colour takes
 * that colour: a lone pixel jutting out of an edge, or a one-pixel nick in one.
 * Where several colours meet, JPEG noise leaves exactly these, and fitted they
 * become little bumps and notches. A pixel on a one-pixel line has two
 * neighbours of its own colour, so lines survive, though such a line loses up
 * to two pixels at each end (an end pixel looks exactly like a spur). Two passes.
 */
export function despur(labels: Int32Array, w: number, h: number, marks?: Marks, labs?: (Rgb | null)[]) {
  const offsets = NEIGHBOURS.map(([dx, dy]) => dy * w + dx)
  // Pieces found standing out in an earlier pass, so the second doesn't measure them again.
  const kept = marks ? new Uint8Array(w * h) : null
  for (let pass = 0; pass < 2; pass++) {
    const src = labels.slice()
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        const own = src[i]
        // Two neighbours of its own colour leave at most six of any other: most pixels stop here.
        let mine = 0
        for (let k = 0; k < 8 && mine < 2; k++) if (src[i + offsets[k]] === own) mine++
        if (mine >= 2) continue
        // The most common other label among the eight neighbours.
        let best = -1
        let bestCount = 0
        for (let k = 0; k < 8; k++) {
          const j = i + offsets[k]
          const l = src[j]
          if (l === own || l === best) continue
          let c = 0
          for (let q = 0; q < 8; q++) if (src[i + offsets[q]] === l) c++
          if (c > bestCount) {
            bestCount = c
            best = l
          }
        }
        if (bestCount < 7) continue
        if (kept?.[i]) continue
        if (marks && kept && labs?.[own] && labs[best]) {
          const piece = smallPiece(src, w, h, i, marks.sizes.pieceMost)
          if (piece && standsOut(src, marks, w, h, piece, best) > 0) {
            for (const p of piece) kept[p] = 1
            continue
          }
        }
        labels[i] = best
      }
  }
}

/** The longer side of a piece's bounding box (px). */
function extent(piece: ArrayLike<number>, w: number) {
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (let k = 0; k < piece.length; k++) {
    const x = piece[k] % w
    const y = (piece[k] - x) / w
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  return Math.max(x1 - x0, y1 - y0) + 1
}

/**
 * A mark that stands out (`standsOut`) and is no longer than a speck is wide
 * is a dot, kept from an area of speckle^2.5 / DOT_SHAPE (speck area^1.25 /
 * DOT_SHAPE): 2 px at Logo's speckle 8, as a thirty-second of the speck would
 * be, so small dots and the eyes of small faces stay; but growing faster
 * than the speck, so a raised speckle still clears small faint text (the
 * outline test's gray letters from 25; a thirty-second kept them to 32, the
 * slider's cap).
 */
const DOT_SHAPE = 90
/** …and never under this many pixels. */
const DOT_MIN = 1.5

/** A pixel between two dashes of a line joins them when it is this share of the way from its own colour to theirs… */
const DASH_JOIN = 0.2
/** …and no further off the way between them than this share of it (not some third colour). */
const DASH_OFF = 0.35

/**
 * A line thinner than a pixel, or fainter than its ink, labels as dashes: the
 * pixels where it crosses a pixel's middle take its colour, those where it
 * crosses a corner stay the paper's. Each dash is a speck, and the clean-up
 * ate the line dash by dash. A pixel of the paper with two separate pieces of
 * one colour among its eight neighbours, and mostly paper around it, takes
 * that colour when it is partly that colour itself (DASH_JOIN, DASH_OFF):
 * the line's blend across the corner. Strongest first, so one pixel joins
 * two dashes and its neighbour, then no longer between two, stays paper.
 */
export function joinDashes(labels: Int32Array, w: number, h: number, rgba: ArrayLike<number>, rgbs: (Rgb | null)[], sizes = CLEAN_PX) {
  const offsets = NEIGHBOURS.map(([dx, dy]) => dy * w + dx)
  // The neighbours' pieces of one colour: how many groups, 8-connected among the eight.
  const groups = (i: number, l: number) => {
    let seen = 0
    let n = 0
    for (let k = 0; k < 8; k++) {
      if (labels[i + offsets[k]] !== l || seen & (1 << k)) continue
      n++
      const stack = [k]
      seen |= 1 << k
      while (stack.length) {
        const a = stack.pop()!
        for (let b = 0; b < 8; b++)
          if (!(seen & (1 << b)) && labels[i + offsets[b]] === l && Math.abs(NEIGHBOURS[a][0] - NEIGHBOURS[b][0]) <= 1 && Math.abs(NEIGHBOURS[a][1] - NEIGHBOURS[b][1]) <= 1) {
            seen |= 1 << b
            stack.push(b)
          }
      }
    }
    return n
  }
  const found: { i: number; l: number; t: number }[] = []
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const own = labels[i]
      // Two separate pieces of another colour need two of the eight that are not its own, and mostly paper: 4 to 6 its own.
      const up = i - w
      const down = i + w
      const mine = +(labels[up - 1] === own) + +(labels[up] === own) + +(labels[up + 1] === own) + +(labels[i - 1] === own) +
        +(labels[i + 1] === own) + +(labels[down - 1] === own) + +(labels[down] === own) + +(labels[down + 1] === own)
      if (mine < 4 || mine > 6) continue
      const H = rgbs[own]
      if (!H) continue
      const p0 = rgba[i * 4] - H[0]
      const p1 = rgba[i * 4 + 1] - H[1]
      const p2 = rgba[i * 4 + 2] - H[2]
      let best = -1
      let bestT = DASH_JOIN
      for (let k = 0; k < 8; k++) {
        const l = labels[i + offsets[k]]
        const L = l === own || l === best ? null : rgbs[l]
        if (!L) continue
        const d0 = L[0] - H[0]
        const d1 = L[1] - H[1]
        const d2 = L[2] - H[2]
        const len2 = d0 * d0 + d1 * d1 + d2 * d2
        if (!len2) continue
        const t = (p0 * d0 + p1 * d1 + p2 * d2) / len2
        if (t <= bestT || t >= 1) continue
        const off = hypot3(p0 - t * d0, p1 - t * d1, p2 - t * d2) / Math.sqrt(len2)
        if (off <= DASH_OFF && groups(i, l) >= 2) (best = l), (bestT = t)
      }
      if (best >= 0) found.push({ i, l: best, t: bestT })
    }
  // Only dashes: small pieces with nothing but the paper round them. Beside a shape's edge it would grow a bump on
  // the shape, or join up the blends of an anti-aliased curve's steps into a sliver along it.
  const dashes = (i: number, l: number) => {
    const own = labels[i]
    for (let k = 0; k < 8; k++) {
      if (labels[i + offsets[k]] !== l) continue
      const piece = smallPiece(labels, w, h, i + offsets[k], sizes.pieceMost)
      if (!piece) return false
      // Its four neighbours are its own colour or the paper's.
      const other = (q: number) => labels[q] !== l && labels[q] !== own
      for (const p of piece) {
        const x = p % w
        if ((x > 0 && other(p - 1)) || (x < w - 1 && other(p + 1)) || (p >= w && other(p - w)) || (p + w < w * h && other(p + w))) return false
      }
    }
    return true
  }
  found.sort((a, b) => b.t - a.t)
  for (const { i, l } of found) if (groups(i, l) >= 2 && dashes(i, l)) labels[i] = l
}

/** A sliver touching this many regions, and of this many px or more, is a tray or grid between shapes: it stays. */
const TRAY_SHAPES = 8
const TRAY_AREA = 200

/** Slivers up to this many pixels are judged by how they stand out (larger ones by DRAWN_SPAN and DRAWN_ON). */
const MARK_MOST = 64

/** A piece of one colour up to this many pixels is small enough to be judged by how it stands out (`standsOut`). */
const PIECE_MOST = 24
/**
 * A piece stands out when it is this far (OKLab) from what is around it, in an image saved without loss. A leaf's
 * thin veins, blurred by a 2× enlargement, measure 0.049 to 0.055: at 0.06 the enlarged card lost them.
 */
export const STAND_OUT = 0.04
/**
 * In a JPEG, further: its chroma is stored at half size, so a dark fill's colour wanders by 2 × 2 blocks. The
 * benchmark's badge kept eleven such specks at 0.06 (24 more nodes, 0.01 points worse); at 0.15 none, and the
 * card's JPEGs keep as many features as at 0.08.
 */
export const STAND_OUT_LOSSY = 0.15
/** And always this many times as far as what is around it varies (the noise of a JPEG's flat fill). */
const STAND_NOISE = 4
/** The pixels small marks are measured on (`standsOut`), and how far one must stand out (STAND_OUT or STAND_OUT_LOSSY). */
export type Marks = {
  rgba: ArrayLike<number>
  least: number
  /** Flat art (not a photo): a mark is judged beside its own kind of ink (`standsOut`) and drawn in its ink (`toInk`). */
  flat: boolean
  sizes: CleanSizes
  labs: (Rgb | null)[]
  /** Scratch for `standsOut`, which runs thousands of times: a pixel near the piece holds `n`, one in its ring `n + 1`. */
  at: { stamp: Int32Array | null; n: number; tip: number[]; mean: number[] }
}

/** The pixels of `i`'s colour 8-connected to it, or null past `most`. */
function smallPiece(labels: Int32Array, w: number, h: number, i: number, most: number): number[] | null {
  const own = labels[i]
  const piece = [i]
  const seen = new Set(piece)
  for (let k = 0; k < piece.length; k++) {
    const p = piece[k]
    const x = p % w
    const y = (p - x) / w
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const q = ny * w + nx
        if (labels[q] !== own || seen.has(q)) continue
        if (piece.length >= most) return null
        seen.add(q)
        piece.push(q)
      }
  }
  return piece
}

/**
 * Whether a small piece is a mark on what is around it (a dot, an eye, a dash
 * of a faint line), not noise: everything REACH pixels out (times the
 * enlargement) is the one colour `host` (or the piece's own, a next dash), and
 * the piece's most different pixel lies further from those pixels' mean than
 * STAND_OUT and STAND_NOISE times their spread. A JPEG's stray pixels lie by
 * an edge, where that far out is another colour, or in a fill whose noise they
 * are part of. Its area if so (px, each pixel near it counted for its share of
 * the mark's colour), else 0.
 *
 * In flat art that far out may also be a shade of the host (HOST_NEAR), which
 * counts as the host, or the mark's own kind of ink (INK_SIDE: hair, a brow or
 * the face's outline beside an eye, or their blends with the skin), which is
 * passed over as long as the host is most of the ring (more pixels of it than
 * of such inks), unless the mark is a mid-tone of that ink with no darker core
 * (SMUDGE, DEEPER): a smudge beside a line goes. A small face's eye lies
 * within REACH of those: at 2× nearly every eye of the pumpkin poster's
 * 17 px faces did. Despur and mergeSlivers judge by these rules too: despur
 * took the right-hand pumpkin-wagon rider's 1 px eye at 1× without them.
 *
 * `around`, given by mergeSpecks, is the labels as they were before its first
 * pass, read that far out, so a mark found in one pass isn't lost in the next
 * as the blends round it merge into the host; a colour of another kind that
 * has merged into the host since (noise) counts as the host.
 */
function standsOut(labels: Int32Array, { rgba, least, sizes, labs, at, flat }: Marks, w: number, h: number, piece: number[], host: number, around?: Int32Array): number {
  const r = sizes.reach
  const own = labels[piece[0]]
  const stamp = (at.stamp ??= new Int32Array(w * h))
  const n = (at.n += 2)
  const near: number[] = []
  for (const p of piece) {
    const x = p % w
    const y = (p - x) / w
    for (let dy = 1 - r; dy < r; dy++)
      for (let dx = 1 - r; dx < r; dx++) {
        const q = p + dy * w + dx
        if (x + dx >= 0 && y + dy >= 0 && x + dx < w && y + dy < h && stamp[q] !== n) (stamp[q] = n), near.push(q)
      }
  }
  const ring: number[] = []
  // Flat art: a third colour in the ring is of the host's kind when it is a shade of the host (within HOST_NEAR), and
  // counts as the host; of the mark's when it lies INK_SIDE of the way from the host to the mark or further (an
  // outline or hair beside an eye, or its blend with the host), and is passed over. Anything else, and it is no mark.
  const mine = labs[own]
  const back = labs[host]
  const kinds = flat ? new Map<number, number>() : null
  // How far its darkest (or lightest) pixel goes past its own colour, from the host's: a blurred dot's core goes on to the ink.
  let deep = -1
  const deeper = () => {
    if (deep < 0 && mine && back) {
      const px = [0, 0, 0]
      const d0 = mine[0] - back[0]
      const d1 = mine[1] - back[1]
      const d2 = mine[2] - back[2]
      const len2 = d0 * d0 + d1 * d1 + d2 * d2
      deep = 0
      for (const p of piece) {
        oklabInto(rgba[p * 4], rgba[p * 4 + 1], rgba[p * 4 + 2], px, 0)
        deep = Math.max(deep, ((px[0] - back[0]) * d0 + (px[1] - back[1]) * d1 + (px[2] - back[2]) * d2) / len2)
      }
    }
    return deep
  }
  // A mid-tone of the host and that ink (as `between`), less than SMUDGE of the way to it and with no darker core: a smudge of
  // the ink beside it, not a mark (a blurred eye's core goes on past the blend it is labeled).
  const smudge = (c: Rgb) => {
    const d = (p: Rgb, q: Rgb) => hypot3(p[0] - q[0], p[1] - q[1], p[2] - q[2])
    if (!mine || !back || d(mine, back) + d(mine, c) >= 1.1 * d(back, c)) return false
    const e0 = c[0] - back[0]
    const e1 = c[1] - back[1]
    const e2 = c[2] - back[2]
    const t = ((mine[0] - back[0]) * e0 + (mine[1] - back[1]) * e1 + (mine[2] - back[2]) * e2) / (e0 * e0 + e1 * e1 + e2 * e2)
    return t < SMUDGE && deeper() < DEEPER
  }
  const kind = (l: number) => {
    let k = kinds?.get(l)
    if (k === undefined) {
      const c = labs[l]
      k = 0
      if (kinds && c && mine && back) {
        const d = (p: Rgb, q: Rgb) => hypot3(p[0] - q[0], p[1] - q[1], p[2] - q[2])
        const d0 = mine[0] - back[0]
        const d1 = mine[1] - back[1]
        const d2 = mine[2] - back[2]
        const len2 = d0 * d0 + d1 * d1 + d2 * d2
        if (d(c, back) <= HOST_NEAR) k = 1
        else if (len2 > 0 && ((c[0] - back[0]) * d0 + (c[1] - back[1]) * d1 + (c[2] - back[2]) * d2) / len2 >= INK_SIDE && !smudge(c)) k = 2
        kinds.set(l, k)
      }
    }
    return k
  }
  // …which mustn't touch it, not even at a corner: a blend at the tip of a shape in that colour is no mark.
  if (flat)
    for (const p of piece) {
      const x = p % w
      const y = (p - x) / w
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx
        const ny = y + dy
        const l = nx >= 0 && ny >= 0 && nx < w && ny < h ? labels[ny * w + nx] : own
        if (l !== own && l !== host && kind(l) === 2) return 0
      }
    }
  let beside = 0
  for (const p of piece) {
    const x = p % w
    const y = (p - x) / w
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < r) continue
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) return 0
        const q = ny * w + nx
        if (stamp[q] === n || stamp[q] === n + 1) continue
        stamp[q] = n + 1
        // A colour that was there before the passes and has merged into the host since (noise) is the host now.
        let l = (around ?? labels)[q]
        if (around && l !== own && l !== host && labels[q] === host && kind(l) !== 2) l = host
        if (l === own) continue
        if (l !== host) {
          const k = kind(l)
          if (!k) return 0
          if (k === 2) {
            beside++
            continue
          }
        }
        ring.push(q)
      }
  }
  const full = labs[own]
  if (ring.length < 8 || !full || beside >= ring.length) return 0
  const lab = new Float64Array(3 * ring.length)
  const mean = [0, 0, 0]
  ring.forEach((q, k) => {
    oklabInto(rgba[q * 4], rgba[q * 4 + 1], rgba[q * 4 + 2], lab, 3 * k)
    for (let c = 0; c < 3; c++) mean[c] += lab[3 * k + c] / ring.length
  })
  let spread = 0
  for (let k = 0; k < ring.length; k++) spread += (lab[3 * k] - mean[0]) ** 2 + (lab[3 * k + 1] - mean[1]) ** 2 + (lab[3 * k + 2] - mean[2]) ** 2
  spread = Math.sqrt(spread / ring.length)
  const px = [0, 0, 0]
  let most = 0
  for (const p of piece) {
    oklabInto(rgba[p * 4], rgba[p * 4 + 1], rgba[p * 4 + 2], px, 0)
    const d = hypot3(px[0] - mean[0], px[1] - mean[1], px[2] - mean[2])
    if (d > most) (most = d), (at.tip[0] = px[0]), (at.tip[1] = px[1]), (at.tip[2] = px[2])
  }
  ;(at.mean[0] = mean[0]), (at.mean[1] = mean[1]), (at.mean[2] = mean[2])
  if (most < least || most < STAND_NOISE * spread) return 0
  // Its area: each pixel near it counted by how far it is from the colour round it to its own, so the
  // blends along its edge count for their share, and a dot is as large at any enlargement.
  const d = [full[0] - mean[0], full[1] - mean[1], full[2] - mean[2]]
  const len2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2
  if (!len2) return 0
  let area = 0
  for (const p of near) {
    if (labels[p] !== own && labels[p] !== host) continue
    oklabInto(rgba[p * 4], rgba[p * 4 + 1], rgba[p * 4 + 2], px, 0)
    area += Math.min(1, Math.max(0, ((px[0] - mean[0]) * d[0] + (px[1] - mean[1]) * d[1] + (px[2] - mean[2]) * d[2]) / len2))
  }
  return area
}

/**
 * A mark kept in a colour between the host's and an ink of the palette further from it: a dark eye on skin, blended by
 * the enlargement and labeled a mid-tone (a green, an orange), is drawn in the ink. The ink is the palette's colour
 * nearest the mark's most different pixel, when that is further from the colour round the mark than the mark's own;
 * each of its pixels at least halfway from that colour to the ink takes the ink, the rest the host's. Not when that
 * is under DOT_MIN px, nor, for a line kept for its length, shorter than `long`. Whether it did.
 */
function toInk(labels: Int32Array, w: number, { rgba, labs, at }: Marks, piece: number[], own: number, host: number, long = 0) {
  const { tip, mean } = at
  const d = (p: ArrayLike<number>, q: ArrayLike<number>) => hypot3(p[0] - q[0], p[1] - q[1], p[2] - q[2])
  const mine = labs[own]
  if (!mine) return false
  let ink = own
  let near = d(mine, tip)
  labs.forEach((lab, l) => {
    if (lab && l !== host && d(lab, tip) < near) (near = d(lab, tip)), (ink = l)
  })
  const to = labs[ink]
  if (ink === own || !to || d(to, mean) <= d(mine, mean)) return false
  const v0 = to[0] - mean[0]
  const v1 = to[1] - mean[1]
  const v2 = to[2] - mean[2]
  const len2 = v0 * v0 + v1 * v1 + v2 * v2
  const px = [0, 0, 0]
  const inked = piece.filter((p) => {
    oklabInto(rgba[p * 4], rgba[p * 4 + 1], rgba[p * 4 + 2], px, 0)
    return ((px[0] - mean[0]) * v0 + (px[1] - mean[1]) * v1 + (px[2] - mean[2]) * v2) / len2 >= 0.5
  })
  // Not a pixel or two of it; nor less of a line than was kept, which the next pass would merge. (Where it meets a
  // shape in that ink, even at a corner, `standsOut` didn't keep it: the tip of a shape, not a mark.)
  if (inked.length < DOT_MIN || (long && extent(inked, w) < long)) return false
  for (const p of piece) labels[p] = host
  for (const p of inked) labels[p] = ink
  return true
}

/**
 * Regions are 4-connected, so a line one pixel wide that runs diagonally, a
 * staircase of pixels touching only at corners, fell apart into specks, and
 * mergeSpecks then erased them: a 1 px outline at a slant traced as dashes or
 * not at all. Where two pixels of a colour touch only at a corner, across two
 * of another (a 2 × 2 checkerboard), one pair has to be joined. Join the pair
 * that isn't the background (the commonest label, or one that isn't drawn),
 * so the paper parts and the line goes on; between two inks, the pair whose
 * colour the corner pixel is nearer. The corner pixel that joins them is the
 * one whose colour is nearer the pair's: the anti-aliased half of the step.
 */
export function joinDiagonals(labels: Int32Array, w: number, h: number, rgba: ArrayLike<number>, drawn: boolean[], speck = 0, given = rgba, regions = new RegionMap(labels, w, h, () => true)): boolean {
  let changed = speck > 1 && joinSpeckDiagonals(labels, w, h, given, drawn, speck, regions)
  // Every label's regions, as they were before any join below.
  const found = speck > 1 ? regions.get() : null
  const pieces = found?.comp
  const thin = found && lineLikeOf(found, w, h, speck)
  const count: number[] = []
  // In the order they are met: of two as common, the first.
  const met: number[] = []
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i]
    if (count[l]) count[l]++
    else (count[l] = 1), met.push(l)
  }
  let paper = -1
  for (const l of met) if (paper < 0 || count[l] > count[paper]) paper = l
  const back = (l: number) => l === paper || !drawn[l]
  const far = (i: number, a: number, b: number) =>
    hypot3(rgba[i * 4] - (rgba[a * 4] + rgba[b * 4]) / 2, rgba[i * 4 + 1] - (rgba[a * 4 + 1] + rgba[b * 4 + 1]) / 2, rgba[i * 4 + 2] - (rgba[a * 4 + 2] + rgba[b * 4 + 2]) / 2)
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const tl = y * w + x
      const tr = tl + 1
      const bl = tl + w
      const br = bl + 1
      // Either diagonal can be the pair: tl–br across tr and bl, or tr–bl across tl and br.
      if (labels[tl] !== labels[br] || labels[tr] !== labels[bl] || labels[tl] === labels[tr]) continue
      const a = labels[tl]
      const b = labels[tr]
      let joinMain: boolean
      if (back(a) !== back(b)) joinMain = back(b)
      // A pair already joined the long way round (a pale rim beside a dark outline at a slant) parts, and the other joins.
      else if (pieces && thin && (pieces[tl] === pieces[br]) !== (pieces[tr] === pieces[bl]) && (pieces[tl] === pieces[br] ? thin[pieces[tr]] : thin[pieces[tl]]))
        joinMain = pieces[tr] === pieces[bl]
      else {
        // Each pair's cost: how far its best corner pixel's colour is from it.
        const costMain = Math.min(far(tr, tl, br), far(bl, tl, br))
        const costAnti = Math.min(far(tl, tr, bl), far(br, tr, bl))
        joinMain = costMain <= costAnti
      }
      if (joinMain) labels[far(tr, tl, br) <= far(bl, tl, br) ? tr : bl] = a
      else labels[far(tl, tr, bl) <= far(br, tr, bl) ? tl : br] = b
      changed = true
    }
  return changed
}

/**
 * The same staircase where the line parts two different colors: a dark outline along the edge of a pale shape, with
 * the page on its other side, has a different label in each of the two pixels across its corner, so it is no
 * checkerboard and stayed dashes (a laptop's trackpad lost its rim to mergeSpecks). Here a pair touching only at a
 * corner is joined when it is drawn, both its pieces are specks (so two shapes meeting at a corner are left alone)
 * and the corner pixel nearer its color joins it.
 */
function joinSpeckDiagonals(labels: Int32Array, w: number, h: number, rgba: ArrayLike<number>, drawn: boolean[], speck: number, pieces: RegionMap) {
  // Each label's color, as the mean of its pixels.
  let count = 0
  for (let i = 0; i < labels.length; i++) if (labels[i] >= count) count = labels[i] + 1
  const sum = new Float64Array(count * 4)
  for (let i = 0; i < labels.length; i++) {
    const s = labels[i] * 4
    sum[s] += rgba[i * 4]
    sum[s + 1] += rgba[i * 4 + 1]
    sum[s + 2] += rgba[i * 4 + 2]
    sum[s + 3]++
  }
  const labelsOf: number[] = []
  const means: number[][] = []
  for (let l = 0; l < count; l++) {
    const n = sum[l * 4 + 3]
    if (n) labelsOf.push(l), (means[l] = [sum[l * 4] / n, sum[l * 4 + 1] / n, sum[l * 4 + 2] / n])
  }
  const dist = (i: number, l: number) => {
    const m = means[l]
    return hypot3(rgba[i * 4] - m[0], rgba[i * 4 + 1] - m[1], rgba[i * 4 + 2] - m[2])
  }
  // A color on the way from one of the others to the other (give or take a tenth, as `between`) is their blend: a
  // ring of specks round a small dark mark, not a line.
  const blend = (a: number, b: number, c: number) => {
    const [p, q, r] = [means[a], means[b], means[c]]
    const d = (u: number[], v: number[]) => hypot3(u[0] - v[0], u[1] - v[1], u[2] - v[2])
    return d(p, q) + d(p, r) < 1.1 * d(q, r)
  }
  // A color between two others of the picture is a mid-tone, which a JPEG scatters as specks along every edge: only
  // lines in the picture's own extremes are joined (a dark rim, not the gray its soft edge also is).
  const midTone = new Uint8Array(count)
  for (const a of labelsOf) if (labelsOf.some((b) => b !== a && labelsOf.some((c) => c !== a && c !== b && blend(a, b, c)))) midTone[a] = 1
  const offsets = NEIGHBOURS.map(([dx, dy]) => dy * w + dx)
  // Each pixel joined, then the label it had.
  const undo: number[] = []
  // Twice: a faint stretch given the line's color can leave pieces that now meet at a corner. Not after a round that joined nothing.
  for (let round = 0, before = -1; round < 2 && undo.length > before; round++) {
    before = undo.length
    const { comp } = pieces.get()
    const lineLike = lineLikeOf(pieces.get(), w, h, speck)
    let joined = undo.length
    for (let y = 0; y < h - 1; y++)
      for (let x = 0; x < w - 1; x++) {
        const tl = y * w + x
        const tr = tl + 1
        const bl = tl + w
        const br = bl + 1
        if (labels[tl] !== labels[br] && labels[tr] !== labels[bl]) continue
        for (let pair = 0; pair < 2; pair++) {
          const p = pair ? tr : tl
          const q = pair ? bl : br
          const c1 = pair ? tl : tr
          const c2 = pair ? br : bl
          const a = labels[p]
          if (labels[q] !== a || labels[c1] === a || labels[c2] === a || labels[c1] === labels[c2] || !drawn[a]) continue
          if (comp[p] === comp[q] || !lineLike[comp[p]] || !lineLike[comp[q]] || midTone[a] || blend(a, labels[c1], labels[c2])) continue
          const c = dist(c1, a) <= dist(c2, a) ? c1 : c2
          undo.push(c, labels[c])
          labels[c] = a
        }
      }
    // A pixel missing from such a line: one pixel of another color between two of its pieces (8-connected, each a speck),
    // which don't touch, takes the line's color when it is nearer that than any other pixel there.
    if (undo.length > joined) pieces.changed()
    const again = pieces.get()
    const thin = undo.length > joined ? lineLikeOf(again, w, h, speck) : lineLike
    joined = undo.length
    // The pixels beside a thin piece: only they can lie between two of them.
    const beside = new Uint8Array(w * h)
    for (let i = 0; i < w * h; i++) if (thin[again.comp[i]]) for (let k = 0; k < 8; k++) beside[i + offsets[k]] = 1
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const c = y * w + x
        if (!beside[c]) continue
        const own = labels[c]
        // Nothing but its own color around it: most pixels.
        if (labels[c - 1] === own && labels[c + 1] === own && labels[c - w] === own && labels[c + w] === own && labels[c - w - 1] === own && labels[c - w + 1] === own && labels[c + w - 1] === own && labels[c + w + 1] === own) continue
        for (let n = 0; n < 8; n++) {
          const p = c + NEIGHBOURS[n][1] * w + NEIGHBOURS[n][0]
          const a = labels[p]
          if (a === own || !drawn[a] || midTone[a] || !thin[again.comp[p]]) continue
          let other = -1
          for (let m = n + 1; m < 8 && other < 0; m++) {
            const q = c + NEIGHBOURS[m][1] * w + NEIGHBOURS[m][0]
            if (labels[q] !== a || again.comp[q] === again.comp[p] || !thin[again.comp[q]]) continue
            if (Math.abs((p % w) - (q % w)) <= 1 && Math.abs(((p / w) | 0) - ((q / w) | 0)) <= 1) continue
            other = q
          }
          if (other < 0) continue
          // Nearer the line than its own label, or labeled a blend of the line's color and one beside it (a thin
          // outline color of the palette, which a dark line's soft edge also is).
          const ofLine = (l: number) => l !== a && l !== own && blend(own, a, l)
          if (dist(c, a) >= dist(c, own) * GAP_NEARER && !NEIGHBOURS.some(([dx, dy]) => ofLine(labels[c + dy * w + dx]))) continue
          if (NEIGHBOURS.some(([dx, dy]) => {
            const l = labels[c + dy * w + dx]
            return l !== a && l !== own && blend(a, own, l)
          }))
            continue
          undo.push(c, labels[c])
          labels[c] = a
          break
        }
      }
    // A stretch of the line fainter than the rest, labeled a blend of its color and one beside it (in a JPEG a dark
    // rim fades to the palette's thin-outline color for a few pixels): a speck of that blend between two pieces of
    // the line, which don't touch, takes the line's color whole.
    {
      if (undo.length > joined) pieces.changed()
      const { comp: c2, compArea: a2, compLabel: l2 } = pieces.get()
      const e2 = outlineLengths(pieces.get(), w, h)
      // A line of the rim's width here: up to two pixels (twice its area over its outline).
      const slim = a2.map((area, r) => area < speck || (2 * area) / e2[r] <= 2)
      const touches = new Map<number, Map<number, Set<number>>>()
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x
          const r = c2[i]
          if (a2[r] >= speck) continue
          // Within two pixels: the faint stretch can stop a pixel short of the line's next piece.
          for (let k = 0; k < NEAR_TWO.length; k++) {
            const dx = NEAR_TWO[k][0]
            const dy = NEAR_TWO[k][1]
            if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h) continue
            const q = c2[i + dy * w + dx]
            if (q === r || !slim[q] || !drawn[l2[q]]) continue
            let by = touches.get(r)
            if (!by) touches.set(r, (by = new Map()))
            let set = by.get(l2[q])
            if (!set) by.set(l2[q], (set = new Set()))
            set.add(q)
          }
        }
      const to = new Int32Array(a2.length).fill(-1)
      let some = false
      for (const [r, by] of touches)
        for (const [a, pieces] of by) {
          if (pieces.size < 2 || a === l2[r] || midTone[a]) continue
          // Its own color a blend of the line's and another color of the picture.
          if (labelsOf.some((l) => l !== a && l !== l2[r] && blend(l2[r], a, l))) (to[r] = a), (some = true)
        }
      if (some) {
        for (let i = 0; i < w * h; i++) {
          const a = to[c2[i]]
          if (a < 0) continue
          undo.push(i, labels[i])
          labels[i] = a
        }
        pieces.changed()
      }
    }
  }
  // Kept only where they made a line: a piece a pixel or so wide and at least LINE_JOINED long. Specks joined into
  // anything else (a blot of a blurred eye's ring) go back as they were, for mergeSpecks and keepGlints to judge.
  if (!undo.length) return false
  const made = pieces.get()
  const line = longLines(made, w, h)
  let kept = false
  for (let k = undo.length - 2; k >= 0; k -= 2) {
    if (line[made.comp[undo[k]]]) kept = true
    else {
      labels[undo[k]] = undo[k + 1]
      pieces.changed()
    }
  }
  return kept
}
/** A region this wide or less (px, twice its area over its outline's length) is a line a pixel or so wide. */
export const SLIM_WIDE = 1.5

/** A line joined from specks is kept from this long (px, half its outline) up. */
const LINE_JOINED = 16
/** …and at most this wide (px, twice its area over its outline): a JPEG thickens a dark rim to two pixels in places. */
const LINE_WIDE = 2

/** Region outline lengths, in pixel edges: measured once, and kept with the regions. */
function outlineLengths(found: Regions, w: number, h: number): Int32Array {
  if (found.outline) return found.outline
  const { comp } = found
  const edges = (found.outline = new Int32Array(found.compArea.length))
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const a = comp[i]
      if (a === VOID) continue
      if (x === 0 || comp[i - 1] !== a) edges[a]++
      if (x === w - 1 || comp[i + 1] !== a) edges[a]++
      if (y === 0 || comp[i - w] !== a) edges[a]++
      if (y === h - 1 || comp[i + w] !== a) edges[a]++
    }
  return edges
}

/** 1 for each region a pixel or so wide (SLIM_WIDE) and LINE_JOINED long. */
function longLines(found: Regions, w: number, h: number): Uint8Array {
  const { compArea } = found
  const edges = outlineLengths(found, w, h)
  const out = new Uint8Array(compArea.length)
  for (let r = 0; r < compArea.length; r++) if ((2 * compArea[r]) / edges[r] <= LINE_WIDE && edges[r] / 2 >= LINE_JOINED) out[r] = 1
  return out
}

/** 1 for each region that is a speck (under `speck` px) or a line a pixel or so wide (SLIM_WIDE). */
function lineLikeOf(found: Regions, w: number, h: number, speck: number): Uint8Array {
  const { compArea } = found
  const edges = outlineLengths(found, w, h)
  const out = new Uint8Array(compArea.length)
  for (let r = 0; r < compArea.length; r++) if (compArea[r] < speck || (edges[r] && (2 * compArea[r]) / edges[r] <= LINE_WIDE)) out[r] = 1
  return out
}
/** The offsets within two pixels (a 5 × 5 square, less its middle). */
const NEAR_TWO = Array.from({ length: 25 }, (_, k) => [(k % 5) - 2, Math.floor(k / 5) - 2] as const).filter(([dx, dy]) => dx || dy)
/** A gap pixel joins a line when it is at most this share of the way from the line's color to its own label's. */
const GAP_NEARER = 2

const NEIGHBOURS = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
] as const

/**
 * Relabel every region smaller than `minArea` with the label it shares the
 * most edge with, smallest first, until none is left (at most eight passes).
 *
 * One pass isn't enough: when a speck has joined a slightly larger small
 * region, and that region then joins a third, the speck's pixels keep the
 * label they took and are stranded as a new speck. On photos that left
 * thousands of fragments, and a larger `speckle` left more, not fewer.
 */
export function mergeSpecks(labels: Int32Array, w: number, h: number, minArea: number, labs?: (Rgb | null)[], photo = false, marks?: Marks, sizes = CLEAN_PX) {
  finish(mergeSpeckSteps(labels, w, h, minArea, labs, photo, marks, sizes))
}

/**
 * `mergeSpecks` as steps, pausing after each pass (see pause.ts): whether it changed any label. `pieces` holds the
 * regions of every label, kept current (the last pass's, when it merged nothing, are the next pass's).
 */
export function* mergeSpeckSteps(labels: Int32Array, w: number, h: number, minArea: number, labs?: (Rgb | null)[], photo = false, marks?: Marks, sizes = CLEAN_PX, pieces = new RegionMap(labels, w, h, () => true)): Pauses<boolean> {
  if (minArea <= 1) return false
  let changed = false
  const before = marks?.flat ? labels.slice() : labels
  for (let pass = 0; pass < 8; pass++, yield) {
    if (!mergeSpecksOnce(labels, w, h, minArea, pieces.get(), labs, photo, marks, sizes, before)) return changed
    pieces.changed()
    changed = true
  }
  return changed
}

/**
 * A speck at least this far (OKLab) from every colour around it is a shape,
 * not noise: a letter or a dot on paper. Ringing and anti-aliasing specks are
 * blends, close to a neighbour; grey text on white is 0.47 from it.
 */
const SPECK_CONTRAST = 0.25
/**
 * But only from this share of the speck size up, and never under 6 px, so
 * raising Speckle still clears dust and text: at the default 8 (64 px) a
 * letter of 1.5 px strokes (10–40 px) stays and a 2 × 2 dot goes.
 */
const SPECK_SHAPE = 1 / 8
const SPECK_MIN = 6
/**
 * Photos: a speck joins the colour it shares the most edge with, but only of
 * the colours around it within this (OKLab) of the nearest to its own. By
 * edge alone, a drawing's black outline lost bites to the paper: Poster's
 * clusters split the black into five near-blacks (0.02–0.08 apart), in pieces
 * of a few dozen pixels, and a piece at the outline's edge touched more paper
 * (0.75 away) than ink, so it became paper and left a notch: 9% of the
 * outline's pixels went that way. Shades this close are one ink (as
 * `SLIVER_DISTANCE`). With no margin at all (the nearest colour, as flat
 * art) photos kept a quarter more shapes and bytes; with this one they are
 * 10% closer to the photo for 4% more bytes (`score:photos`).
 */
const SPECK_NEAR = 0.1
/** Flat art: a speck is named for the wrong color when its pixels' mean is this share as far from a color beside it as from its own label's, or less (the strand: 0.47). */
const SPECK_MISNAMED = 0.5
const SEEN = [0, 0, 0]
/** Flat art: a speck this far (OKLab) from another speck is another color altogether (two shades of one ink are 0.11 apart, hair brown and navy 0.17 to 0.2). */
const SPECK_APART = 0.15
/**
 * Whether a colour is a blend of two of the colours `around` it: on the way
 * from one to the other, give or take a tenth. A photo's clusters include the
 * blends along its edges, in strips far from the colour on either side; kept
 * as spots, they more than doubled the shapes in a JPEG badge traced as a poster.
 */
function between(mine: Rgb, around: number[], labs: (Rgb | null)[]) {
  const d = (p: Rgb, q: Rgb) => hypot3(p[0] - q[0], p[1] - q[1], p[2] - q[2])
  for (let i = 0; i < around.length; i++)
    for (let j = i + 1; j < around.length; j++) {
      const p = labs[around[i]]
      const q = labs[around[j]]
      if (p && q && d(mine, p) + d(mine, q) < 1.1 * d(p, q)) return true
    }
  return false
}
/** Whether a colour lies on the way from `ink` to one of the colours `around` it, give or take a tenth (as `between`). */
function blendOf(mine: Rgb | null, ink: Rgb, around: Iterable<number>, labs: (Rgb | null)[]) {
  if (!mine) return false
  const d = (p: Rgb, q: Rgb) => hypot3(p[0] - q[0], p[1] - q[1], p[2] - q[2])
  for (const l of around) {
    const q = labs[l]
    if (q && d(mine, ink) + d(mine, q) < 1.1 * d(ink, q)) return true
  }
  return false
}
/** Flat art: a mark's core stands out from this (OKLab), as a letter does (SPECK_CONTRAST). */
const MARK_CORE = SPECK_CONTRAST
/** A photo's spot stands out from this (OKLab): a jay's eye glint, grey on slate, is 0.25 from the eye. */
const GLINT_CONTRAST = 0.2
/**
 * Photos: a small spot that stands out from what's around it, kept whole. In
 * flat art (`flat`), a small dark (or light) mark's core and its ring of blends.
 *
 * Quantized to a couple of dozen clusters, a small spot is a core in its own
 * colour inside a ring of blends with its surroundings, each a speck. Speck
 * by speck the core joined the ring (the nearest colour) and the ring joined
 * what's around, so a bird's eye lost its glint (7 × 9 px in a 1024 px
 * trace) and looked dead. Here a group of touching specks that is itself
 * speck-sized takes the colour of its core, the piece furthest from every
 * larger region beside the group, when that is past GLINT_CONTRAST: one
 * region, which mergeSpecks then keeps as it keeps a letter on paper.
 *
 * Flat art has the same core and ring where a small mark is blurred, as an
 * eye 1–2 px wide is in a JPEG or once enlarged: its dark core is a speck
 * beside specks in mid-tones of the palette (a green, an orange) that are its
 * blend with the skin, and the core joined the nearest of them. There the
 * group takes its core's colour from any size (mergeSpecks judges it as a mark
 * next), the core stands out by MARK_CORE, and only the pieces that are blends
 * of the core with what is round the group join it.
 */
export function* keepGlints(labels: Int32Array, w: number, h: number, minArea: number, labs: (Rgb | null)[], sizes = CLEAN_PX, pieces = new RegionMap(labels, w, h, () => true), flat = false): Pauses<boolean> {
  if (minArea <= 1) return false
  const { comp, compLabel, compArea } = pieces.get()
  yield
  const m = compArea.length
  const small = (c: number) => c !== VOID && compArea[c] < minArea
  const group = Array.from({ length: m }, (_, c) => c)
  const find = (c: number) => findRoot(group, c)
  // Each group's larger neighbours, by label.
  const beside = new Map<number, Set<number>>()
  const open = new Set<number>()
  const pairs: [number, number][] = []
  yield* spans(w * h, (from, to) => {
    for (let i = from, x = from % w; i < to; i++, x = x === w - 1 ? 0 : x + 1) {
      const a = comp[i]
      for (let side = 0; side < 2; side++) {
        const j = side ? i + w : i + 1
        if (side ? j >= w * h : x === w - 1) continue
        const b = comp[j]
        if (a === b) continue
        // On a cut-out's silhouette a spot is a spur, and goes as before.
        if (a === VOID || b === VOID) {
          open.add(a === VOID ? b : a)
          continue
        }
        if (small(a) && small(b)) group[find(a)] = find(b)
        else if (small(a) !== small(b)) pairs.push(small(a) ? [a, b] : [b, a])
      }
    }
  })
  yield
  if (!settle()) return false
  pieces.changed()
  return true

  // The loops, in plain functions (see pause.ts).

  /** Gives each glint its core's color: whether there was one. */
  function settle() {
    for (const [c, big] of pairs) {
      const g = find(c)
      if (!beside.has(g)) beside.set(g, new Set())
      beside.get(g)!.add(compLabel[big])
    }
    const area = new Int32Array(m)
    const members = new Map<number, number[]>()
    for (let c = 0; c < m; c++) {
      if (compArea[c] >= minArea) continue
      const g = find(c)
      area[g] += compArea[c]
      if (!members.has(g)) members.set(g, [])
      members.get(g)!.push(c)
    }
    const to = new Int32Array(m).fill(-1)
    for (const [g, parts] of members) {
      const around = beside.get(g)
      if (parts.length < 2 || !around || parts.some((c) => open.has(c)) || area[g] >= minArea || (!flat && area[g] < Math.max(sizes.speckMin, minArea * SPECK_SHAPE))) continue
      let core = -1
      let most = flat ? MARK_CORE : GLINT_CONTRAST
      for (const c of parts) {
        const mine = labs[compLabel[c]]
        if (!mine || (!flat && compArea[c] < sizes.speckMin)) continue
        let near = Infinity
        for (const l of around) {
          const lab = labs[l]
          if (lab) near = Math.min(near, hypot3(lab[0] - mine[0], lab[1] - mine[1], lab[2] - mine[2]))
        }
        if (near < Infinity && near > most && !between(mine, [...around], labs)) (most = near), (core = c)
      }
      if (core < 0) continue
      const ink = labs[compLabel[core]]!
      // Flat art: only the blends of the core with what is around it join it.
      for (const c of parts) if (!flat || c === core || blendOf(labs[compLabel[c]], ink, around, labs)) to[c] = compLabel[core]
    }
    if (!to.some((l) => l >= 0)) return false
    for (let i = 0; i < w * h; i++) if (comp[i] !== VOID && to[comp[i]] >= 0) labels[i] = to[comp[i]]
    return true
  }
}

/** One pass of mergeSpecks over the regions of every label as they are now; false when there was nothing left to merge. */
function mergeSpecksOnce(labels: Int32Array, w: number, h: number, minArea: number, { comp, compArea }: Regions, labs?: (Rgb | null)[], photo = false, marks?: Marks, sizes = CLEAN_PX, before = labels) {
  const small = compArea.map((a, id) => ({ a, id })).filter((c) => c.a < minArea)
  if (!small.length) return false
  let changed = false
  // Pixels grouped by component (counting sort).
  const start = new Int32Array(compArea.length + 1)
  for (let i = 0; i < compArea.length; i++) start[i + 1] = start[i] + compArea[i]
  const fill = start.slice(0, compArea.length)
  const pixels = new Int32Array(w * h)
  for (let i = 0; i < w * h; i++) pixels[fill[comp[i]]++] = i
  small.sort((p, q) => p.a - q.a)
  for (const { id } of small) {
    const begin = start[id]
    const end = start[id + 1]
    const own = labels[pixels[begin]]
    const votes = new Map<number, number>()
    // The largest region of each label it touches.
    const largest = new Map<number, number>()
    let joined = 0
    for (let k = begin; k < end; k++) {
      const i = pixels[k]
      const x = i % w
      const y = (i - x) / w
      const vote = (j: number) => {
        const l = labels[j]
        if (l !== own) {
          votes.set(l, (votes.get(l) ?? 0) + 1)
          if (compArea[comp[j]] > (largest.get(l) ?? 0)) largest.set(l, compArea[comp[j]])
        } else if (comp[j] !== id) joined++
      }
      if (x > 0) vote(i - 1)
      if (x < w - 1) vote(i + 1)
      if (y > 0) vote(i - w)
      if (y < h - 1) vote(i + w)
    }
    // A neighbour merged into this speck's own colour earlier in the pass, so
    // it is part of a larger region now: the next pass decides whether it's
    // still small. (Flat art only: on photos waiting kept regions that, merged
    // a pass early as before, cost nothing visible.)
    // Flat art: a speck named for the wrong color. Its pixels, taken together, are much nearer a color beside it than
    // its label's (a paler strand of orange hair, named the skin's color): it joins that one, whatever else has
    // joined it meanwhile, or the wait leaves it large enough to stay.
    if (marks?.flat && labs?.[own] && !photo) {
      let r = 0
      let g = 0
      let b = 0
      for (let k = begin; k < end; k++) (r += marks.rgba[pixels[k] * 4]), (g += marks.rgba[pixels[k] * 4 + 1]), (b += marks.rgba[pixels[k] * 4 + 2])
      const n = end - begin
      oklabInto(r / n, g / n, b / n, SEEN, 0)
      const from = (l: number) => (labs[l] ? hypot3(labs[l]![0] - SEEN[0], labs[l]![1] - SEEN[1], labs[l]![2] - SEEN[2]) : Infinity)
      let to = -1
      let least = SPECK_MISNAMED * from(own)
      for (const l of votes.keys()) if (from(l) < least) (least = from(l)), (to = l)
      // …unless it is a mark on that one color that stands out from it (a soft pupil on skin, most of it the blend around its core): the rule below keeps those.
      if (to >= 0 && !(votes.size === 1 && standsOut(labels, marks, w, h, Array.from(pixels.subarray(begin, end)), to, before) > 0)) {
        for (let k = begin; k < end; k++) labels[pixels[k]] = to
        changed = true
        continue
      }
    }
    if (joined && labs && !photo) continue
    // A mark on one colour that stands out from it: a dot, an eye, a faint line. Kept when it is as long as a speck
    // is wide, or (a dot) from an area growing faster than the speck's (DOT_SHAPE), so raising Speckle still clears dust and small text.
    // In flat art, drawn in the ink it is a blend of (`toInk`).
    if (marks && votes.size === 1 && labs?.[own] && labs[votes.keys().next().value!]) {
      const piece = Array.from(pixels.subarray(begin, end))
      const host = votes.keys().next().value!
      const area = standsOut(labels, marks, w, h, piece, host, marks.flat ? before : undefined)
      // Measured at the size it is traced at, not grown with the enlargement: enlarging must never lose a mark.
      const traced = minArea / sizes.k ** 2
      const dot = area >= Math.max(DOT_MIN, traced ** 1.25 / DOT_SHAPE)
      if (area > 0 && (dot || extent(piece, w) >= Math.sqrt(traced))) {
        // Inked, a line kept for its length must still be as long, or the next pass merges what is left of it.
        if (marks.flat && toInk(labels, w, marks, piece, own, host, dot ? 0 : Math.sqrt(traced))) changed = true
        continue
      }
    }
    let best = own
    let most = 0
    const mine = labs?.[own]
    if (mine) {
      // Nearest colour first: a stroke broken into pieces of two shades of
      // its ink rejoins the ink, rather than the paper it mostly touches.
      const far = (l: number) => {
        const lab = labs![l]
        return lab ? hypot3(lab[0] - mine[0], lab[1] - mine[1], lab[2] - mine[2]) : Infinity
      }
      let near = Infinity
      // Flat art: not a smaller speck of another color altogether, while there is anything else beside it. That speck
      // is still waiting for its own turn, and the two together would be a shape of its color that neither was: a
      // pocket of brown hair between two outlines, joined to three blue pixels, came out as a blue blot. (A larger
      // one may be a line's next piece, in its other shade.)
      const lesser = (l: number) => !photo && largest.get(l)! < end - begin && far(l) > SPECK_APART
      const apart = [...votes.keys()].some((l) => !lesser(l))
      for (const [l, v] of votes) {
        const d = far(l)
        if (apart && lesser(l)) continue
        if (d < near || (d === near && v > most)) (near = d), (most = v), (best = l)
      }
      // Nothing around it is anywhere near its colour: a letter, not noise.
      // (Not one with only transparency around it: that's dust on nothing.)
      // On photos too: the glint in an eye is a dozen pixels of pale on dark, and without it the eye is dead.
      // (There, not a spur on a cut-out's silhouette, nor a blend along an edge: see `between`.)
      if (near > (photo ? GLINT_CONTRAST : SPECK_CONTRAST) && near < Infinity && end - begin >= Math.max(sizes.speckMin, minArea * SPECK_SHAPE) && !(photo && ([...votes.keys()].some((l) => !labs![l]) || between(mine, [...votes.keys()], labs!)))) continue
      if (photo) {
        // Photos: the most edge, among the colours about as near as the nearest. A speck whose
        // neighbour took its colour earlier in the pass has that as its near colour, so with nothing
        // else near it stays (the neighbour doesn't vote, and the speck went to the paper instead).
        if (joined && near > SPECK_NEAR) continue
        // Transparency has no colour to be near. With none of the speck's own ink beside it, it competes by
        // edge as before, so a spur on a cut-out's silhouette still goes; with its ink beside it, the ink keeps it.
        const inRange = (l: number) => (labs![l] ? far(l) <= near + SPECK_NEAR : near > SPECK_NEAR)
        most = 0
        let bestFar = Infinity
        // Equal edge: the nearer colour, not whichever was met first.
        for (const [l, v] of votes) if (inRange(l) && (v > most || (v === most && far(l) < bestFar))) (most = v), (best = l), (bestFar = far(l))
      }
    } else for (const [l, v] of votes) if (v > most) (most = v), (best = l)
    if (best !== own) {
      for (let k = begin; k < end; k++) labels[pixels[k]] = best
      changed = true
    }
  }
  return changed
}

/** Regions narrower than this on average (2 × area / perimeter, px) are slivers. */
const SLIVER_WIDTH = 2
/** A sliver joins a neighbour only this close in colour (OKLab): two shades of one ink (0.08–0.11 apart), not a grey hairline on white (#d4d4d4 is 0.13 from it). */
const SLIVER_DISTANCE = 0.12
/** A sliver with one neighbour all round is a line drawn on that shape when it spans this many px (bounding-box diagonal: a leaf's short vein was 15)… */
const DRAWN_SPAN = 12
/** …and the shape is this wide on average (2 × area / perimeter, px): a letter's stem, which a smear splits down the middle, is 3–4… */
const DRAWN_ON = 8
/** …or, where thin parts joined to the shape bring that average down (a leaf with its stems), goes on this many px either side of the sliver. */
const DRAWN_BESIDE = 6

/**
 * Whether the host goes on DRAWN_BESIDE px either side of a sliver (left and right of it, or above and below) at half
 * its pixels or more: the sliver lies in the broad of the shape, whatever the shape's thin parts elsewhere.
 */
function liesWithin(comp: Int32Array, w: number, h: number, id: number, host: number, x0: number, x1: number, y0: number, y1: number, beside = DRAWN_BESIDE) {
  let all = 0
  let broad = 0
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      if (comp[y * w + x] !== id) continue
      all++
      // Past the sliver's own pixels that way, then the host all the way.
      const run = (dx: number, dy: number) => {
        let px = x + dx
        let py = y + dy
        while (px >= 0 && py >= 0 && px < w && py < h && comp[py * w + px] === id) (px += dx), (py += dy)
        for (let k = 0; k < beside; k++, px += dx, py += dy) if (px < 0 || py < 0 || px >= w || py >= h || comp[py * w + px] !== host) return false
        return true
      }
      if ((run(-1, 0) && run(1, 0)) || (run(0, -1) && run(0, 1))) broad++
    }
  return 2 * broad >= all
}
/** A painted line's piece spans this many px (bounding-box diagonal) before it is kept from folding into a shape. */
const LINE_PIECE_SPAN = 16

/** A third colour in a mark's ring is of its kind when it lies this share of the way from the host to the mark's colour, or further. */
const INK_SIDE = 0.25
/** …and of the host's when it is this near the host's colour (OKLab; as SLIVER_DISTANCE, two shades of one ink). */
const HOST_NEAR = 0.12
/** …nor a mid-tone less than this far from the host to an ink beside it (`standsOut`): a smudge of that ink. */
const SMUDGE = 0.7
/** …unless its pixels go on this far past its colour, from the host's: a blurred dot's core. */
const DEEPER = 1.2

/** How far round a small mark `standsOut` looks for what it stands out from (px). */
const REACH = 2

/**
 * The clean-up's sizes, in the source image's pixels: lengths, and areas
 * (speckMin, pieceMost, markMost). Each is described where it is
 * defined. A flat drawing enlarged `scale` times before tracing (a small image
 * the app enlarged for fine detail) has every one grown with it (`sizesAt`),
 * so a speck or a sliver is the same thing in the picture whatever size it is
 * traced at. The speck size asked for (`speckle`) grows with them, but a mark
 * that stands out is judged at the size it is traced at, so enlarging never
 * loses one. Photos and line art keep the sizes as traced (see `traceSteps`).
 */
const CLEAN_PX = {
  k: 1,
  speckMin: SPECK_MIN,
  pieceMost: PIECE_MOST,
  markMost: MARK_MOST,
  reach: REACH,
  sliverWidth: SLIVER_WIDTH,
  drawnSpan: DRAWN_SPAN,
  drawnOn: DRAWN_ON,
  drawnBeside: DRAWN_BESIDE,
  linePieceSpan: LINE_PIECE_SPAN,
}
export type CleanSizes = typeof CLEAN_PX

/**
 * The clean-up's sizes grow with an enlargement up to this, Fine detail's 2×. Further is a small image (under 512 px)
 * the app enlarged to 1024 px, up to 8×, and blurred by half the factor: its marks come out faint and soft, and sizes
 * grown with it lost them. Traced from 400 px (2.56×) the card kept 41 / 32 / 31 features with Logo where it kept
 * 46 / 32 / 33 before (49 / 34 / 33 with the sizes as traced), a 96 px icon lost a 3 × 2 mark across an edge, and 225
 * letters from 128 px took 5.1 s against 2.5 (2.1 s as traced). Grown at most 2× still lost features (the card from
 * 256 px: 5 / 6 / 7 against 10 / 8 / 6), so past 2× the sizes stay as traced.
 */
export const GROWN_MOST = 2

/** The clean-up's sizes in the pixels of a drawing enlarged `scale` times. */
export function sizesAt(scale = 1): CleanSizes {
  const k = Math.max(1, scale)
  if (k === 1) return CLEAN_PX
  const area = (a: number) => Math.round(a * k * k)
  const length = (l: number) => l * k
  return {
    k,
    speckMin: area(SPECK_MIN),
    pieceMost: area(PIECE_MOST),
    markMost: area(MARK_MOST),
    reach: Math.round(REACH * k),
    sliverWidth: length(SLIVER_WIDTH),
    drawnSpan: length(DRAWN_SPAN),
    drawnOn: length(DRAWN_ON),
    drawnBeside: Math.round(length(DRAWN_BESIDE)),
    linePieceSpan: length(LINE_PIECE_SPAN),
  }
}

/**
 * Fold slivers into a neighbour of nearly the same colour. JPEG and WebP
 * smear a thin stroke into two shades of its ink (a 3 px letter stem came
 * out dark at its edges and lighter down the middle), and a one-pixel strip
 * of one shade inside the other fitted as a spike shooting out of the
 * letter. A hairline of a colour of its own has no neighbour that close, so
 * it stays. Within a pass a sliver waits if a neighbour has already moved, so
 * two side by side don't just swap colours.
 *
 * A long sliver wholly inside one broad shape stays too: a leaf's vein, a
 * lighter green 0.09 from the leaf and a pixel wide once its soft sides went
 * to the leaf, is a line drawn on the leaf, where the smear's strip lies
 * inside a stroke hardly wider than itself (DRAWN_SPAN, DRAWN_ON).
 *
 * A region mostly on a painted line marked in `lines` folds only into another
 * such region, sliver or not: a dark outline between two dark shapes is
 * nearly their colour, and folding it in joined them, but one line labels as
 * several dark shades along its length, and keeping each piece apart cost a
 * painted film poster a third of its shapes. A line piece shorter than
 * LINE_PIECE_SPAN is too short to part anything, and folds as any sliver.
 */
export function* mergeSlivers(labels: Int32Array, w: number, h: number, labs: (Rgb | null)[], lines?: ArrayLike<number>, marks?: Marks, sizes = CLEAN_PX, pieces = new RegionMap(labels, w, h, () => true)): Pauses<boolean> {
  let changed = false
  for (let pass = 0; pass < 4; pass++) {
    yield
    const { comp, compArea } = pieces.get()
    yield
    const m = compArea.length
    const perimeter = new Int32Array(m)
    const label = new Int32Array(m)
    const onLine = new Int32Array(m)
    // Each region's bounding box on the lines, for a line piece's span.
    const x0 = new Int32Array(m).fill(w)
    const x1 = new Int32Array(m).fill(-1)
    const y0 = new Int32Array(m).fill(h)
    const y1 = new Int32Array(m).fill(-1)
    const bx0 = new Int32Array(m).fill(w)
    const bx1 = new Int32Array(m).fill(-1)
    const by0 = new Int32Array(m).fill(h)
    const by1 = new Int32Array(m).fill(-1)
    // Each region's neighbouring regions.
    const around = new Map<number, Set<number>>()
    const touch = (a: number, b: number) => {
      const id = comp[a]
      perimeter[id]++
      let c = around.get(id)
      if (!c) around.set(id, (c = new Set()))
      c.add(comp[b])
    }
    yield* rows(0, h, (y) => {
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        const c = comp[i]
        label[c] = labels[i]
        if (x < bx0[c]) bx0[c] = x
        if (x > bx1[c]) bx1[c] = x
        if (y < by0[c]) by0[c] = y
        if (y > by1[c]) by1[c] = y
        if (lines?.[i]) {
          onLine[c]++
          if (x < x0[c]) x0[c] = x
          if (x > x1[c]) x1[c] = x
          if (y < y0[c]) y0[c] = y
          if (y > y1[c]) y1[c] = y
        }
        if (x < w - 1 && comp[i + 1] !== comp[i]) touch(i, i + 1), touch(i + 1, i)
        if (y < h - 1 && comp[i + w] !== comp[i]) touch(i, i + w), touch(i + w, i)
      }
    })
    // The rest in a plain function too (see pause.ts): whether any sliver merged.
    const merge = () => {
      const to = new Int32Array(m).fill(-1)
      let changed = false
      // Smallest first, so a fleck of one shade inside a letter joins the
      // letter, not the letter the fleck.
      const onALine = (id: number) => 2 * onLine[id] > compArea[id]
      for (const [id, near] of [...around].sort((a, b) => compArea[a[0]] - compArea[b[0]])) {
        const sliver = (2 * compArea[id]) / perimeter[id] < sizes.sliverWidth
        const line = onALine(id)
        if (!sliver && !line) continue
        // A thin network between many shapes is drawn, not a smear of one's edge: a keyboard's tray showing between its keys.
        if (sliver && !line && near.size >= TRAY_SHAPES && compArea[id] >= TRAY_AREA * sizes.k * sizes.k) continue
        const mine = labs[label[id]]
        if (!mine || [...near].some((n) => to[n] >= 0)) continue
        // A long sliver inside one broad shape is a line drawn on it (a leaf's vein), not a smear of its edge.
        if (sliver && !line && near.size === 1) {
          const host = near.values().next().value!
          if (hypot2(bx1[id] - bx0[id], by1[id] - by0[id]) >= sizes.drawnSpan && ((2 * compArea[host]) / perimeter[host] >= sizes.drawnOn || liesWithin(comp, w, h, id, host, bx0[id], bx1[id], by0[id], by1[id], sizes.drawnBeside))) continue
          // A small one that stands out from the one colour round it is a mark on it: a vein's end, a dot.
          if (marks && compArea[id] <= sizes.markMost && labs[label[host]]) {
            const piece: number[] = []
            for (let y = by0[id]; y <= by1[id]; y++) for (let x = bx0[id]; x <= bx1[id]; x++) if (comp[y * w + x] === id) piece.push(y * w + x)
            if (standsOut(labels, marks, w, h, piece, label[host]) > 0) continue
          }
        }
        // The neighbour of nearest colour that `ok` accepts, within SLIVER_DISTANCE.
        const nearest = (ok: (n: number) => boolean) => {
          let best = -1
          let bd = SLIVER_DISTANCE
          for (const n of near) {
            const lab = labs[label[n]]
            const d = lab && ok(n) ? hypot3(lab[0] - mine[0], lab[1] - mine[1], lab[2] - mine[2]) : Infinity
            if (d < bd) (bd = d), (best = label[n])
          }
          return best
        }
        // A line piece joins another piece of line, but never one in the colour
        // of a shape it touches: that would join the shapes it parts.
        const sides = new Set([...near].filter((n) => !onALine(n)).map((n) => label[n]))
        let best = nearest(line ? (n) => onALine(n) && !sides.has(label[n]) : () => true)
        if (best < 0 && line && sliver && hypot2(x1[id] - x0[id], y1[id] - y0[id]) < sizes.linePieceSpan) best = nearest(() => true)
        if (best < 0) continue
        to[id] = best
        changed = true
      }
      if (!changed) return false
      for (let i = 0; i < w * h; i++) if (to[comp[i]] >= 0) labels[i] = to[comp[i]]
      return true
    }
    if (!merge()) return changed
    pieces.changed()
    changed = true
  }
  return changed
}
