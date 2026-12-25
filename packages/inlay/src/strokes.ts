/** Outline art's lines (`strokes`): thin, long parts of a line color traced down their middle as round-capped strokes. */
import { pointAt, type Cubic, type FitOptions } from './fit'
import { hexToRgb, oklab, type Rgb } from './palette'
import { serializePath, type Pt, type Subpath } from './path'
import { regionWidths, skeletonStrokes } from './skeleton'
import { closeGaps } from './gaps'
import { hypot2, hypot3 } from './hypot'
import { type InlayPath } from './inlay'
import { components, RegionMap, thinParts, VOID } from './regions'

/** A part of a region is thin enough to be a line up to this wide (px), times `scale`. */
const LINE_WIDEST = 8
/** A colour is drawn as lines when at least this share of it is in thin, long parts. */
const LINE_SHARE = 0.3
/** A line colour is at least this far (OKLab) from the paper. */
const LINE_CONTRAST = 0.25
/** Lines measured thinner than this (px, times `scale`) stay shapes: a centreline can't follow small lettering. */
const LINE_WIDTH = 2.5
/** Pieces of a colour's ink more than this many times wider or thinner than its usual width stay shapes. */
const LINE_SPREAD = 1.2
/** And pieces shorter than this many times their width stay shapes: a letter's skeleton is all branches. */
const LINE_PIECE = 8
/** How far off the line–paper blend (a share of the distance between them) its shades and edges may stray. */
const LINE_OFF = 0.15

/**
 * Outline art's lines. Finds the colours that are mostly thin, long parts (an
 * outline 3 px wide), traces those parts down their middle as strokes (one
 * path a colour, at the width measured from its ink), and hands their pixels
 * to the shapes either side, which meet under the line's middle. The paper is
 * never a line, however thin its gaps.
 */
export function strokesOf(rgba: ArrayLike<number>, labels: Int32Array, w: number, h: number, colors: string[], labs: (Rgb | null)[], drawn: boolean[], o: FitOptions & { scale?: number; closeGaps?: boolean }): InlayPath[] {
  const n = w * h
  const k = Math.max(1, o.scale ?? 1)
  const widest = LINE_WIDEST * k
  const { thin } = thinParts(labels, w, h, (l) => drawn[l], widest)
  // Colours that are mostly lines, but never the paper: the commonest colour,
  // unless more of the image is transparent than that.
  const total = new Map<number, number>()
  const inLines = new Map<number, number>()
  let clear = 0
  for (let i = 0; i < n; i++) {
    const l = labels[i]
    if (!drawn[l]) {
      clear++
      continue
    }
    total.set(l, (total.get(l) ?? 0) + 1)
    if (thin[i]) inLines.set(l, (inLines.get(l) ?? 0) + 1)
  }
  const [commonest, most] = [...total].reduce((a, b) => (b[1] > a[1] ? b : a), [-1, -1])
  const paper = most >= clear ? commonest : -1
  // A line stands out from the paper; a pale fill squeezed between two lines doesn't.
  const contrasts = (l: number) => paper < 0 || dist(labs[l]!, labs[paper]!) >= LINE_CONTRAST
  const lineColours = [...inLines].filter(([l, a]) => l !== paper && contrasts(l) && a >= LINE_SHARE * total.get(l)!).map(([l]) => l)
  if (!lineColours.length) return []

  const line = new Uint8Array(n)
  const out: InlayPath[] = []
  const lab = labCache(rgba)
  // Most line first: a shade of it (lossy compression leaves two) goes into
  // its ink, and has little of its own left after.
  for (const l of lineColours.sort((a, b) => inLines.get(b)! - inLines.get(a)!)) {
    // On transparency there's no paper to blend with: blends are taken from white (or, for a pale line, black).
    const ground: Rgb = paper >= 0 ? labs[paper]! : labs[l]![0] > 0.5 ? [0, 0, 0] : [1, 0, 0]
    const inky = blendTest(labs[l]!, ground)
    const like = labs.map((c, j) => j === l || (j !== paper && drawn[j] && !!c && inky(c)))
    // The line's ink: the thin parts of its colour and its shades taken
    // together, which a lossy save can cut into pieces too short to count alone.
    const mask = new Int32Array(n)
    for (let i = 0; i < n; i++) mask[i] = like[labels[i]] && !line[i] ? 1 : 0
    const parts = thinParts(mask, w, h, (v) => v === 1, widest)
    const ink = new Uint8Array(n)
    for (let i = 0; i < n; i++) if (!line[i] && ((thin[i] && like[labels[i]]) || parts.thin[i])) ink[i] = 1
    // Then its anti-aliased edges, and blots where it bends, short of solid
    // areas of its colour and of lines already drawn.
    edgesOf(ink, (i) => line[i] === 1 || parts.thick[i] === 1, w, (i) => rgba[i * 4 + 3] >= 128 && inky(lab(i)))
    // Each piece of ink is measured on its own, and only long pieces near
    // the colour's usual width are drawn as lines: lettering too small to
    // follow, specks that thin to a point, short marks and heavier strokes (a
    // heading in the same ink, whose letters' skeletons would branch) stay
    // shapes. And unless most of the ink is lines, none of it is.
    const pieces = components(Int32Array.from(ink), w, h, (v) => v === 1)
    const { width, length, skel } = regionWidths(ink, w, h, pieces.comp, pieces.compArea.length)
    const long = (c: number) => width[c] >= LINE_WIDTH * k && length[c] >= LINE_PIECE * width[c]
    const usual = weightedMedian(width, pieces.compArea, (c) => long(c))
    const fits = (c: number) => long(c) && width[c] >= usual / LINE_SPREAD && width[c] <= usual * LINE_SPREAD
    let kept = 0
    let all = 0
    for (let c = 0; c < pieces.compArea.length; c++) {
      all += pieces.compArea[c]
      if (fits(c)) kept += pieces.compArea[c]
    }
    if (kept < LINE_SHARE * all) continue
    for (let i = 0; i < n; i++) if (ink[i] && !fits(pieces.comp[i])) ink[i] = skel[i] = 0
    // Breaks in the line joined, and the skeleton thinned again to run through them.
    // Other colours' lines, already drawn, are in the way: a join doesn't cross them.
    const joined = o.closeGaps && closeGaps(ink, w, h, { scale: k, blocked: line, skel }) > 0
    const { subs, measured } = skeletonStrokes(ink, w, h, o, joined ? undefined : skel)
    if (!subs.length) continue
    // Ink past a line's end that the stroke doesn't reach stays a shape of the
    // line's colour: a dot drawn on the end, like a flagpole's knob.
    for (const i of beyondStroke(ink, w, h, subs, measured)) {
      ink[i] = 0
      labels[i] = l
    }
    out.push({ d: serializePath(subs), fill: colors[l], stroke: Math.round(measured * 100) / 100 })
    for (let i = 0; i < n; i++) if (ink[i]) line[i] = 1
  }
  if (!out.length) return out
  // The shapes either side grow into the line, a pixel a step, so they meet
  // under its middle.
  const taken = new Uint8Array(n)
  const queued = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (!line[i]) taken[i] = 1
  let front: number[] = []
  const push = (j: number, to: number[]) => {
    if (taken[j] || queued[j]) return
    queued[j] = 1
    to.push(j)
  }
  for (let i = 0; i < n; i++) {
    if (!taken[i]) continue
    const x = i % w
    if (x > 0) push(i - 1, front)
    if (x < w - 1) push(i + 1, front)
    if (i >= w) push(i - w, front)
    if (i + w < n) push(i + w, front)
  }
  while (front.length) {
    const grown: number[] = []
    for (const i of front) {
      const x = i % w
      const from = x > 0 && taken[i - 1] ? i - 1 : x < w - 1 && taken[i + 1] ? i + 1 : i >= w && taken[i - w] ? i - w : i + w < n && taken[i + w] ? i + w : -1
      if (from < 0) continue
      labels[i] = labels[from]
      grown.push(i)
    }
    const next: number[] = []
    for (const i of grown) taken[i] = 1
    for (const i of grown) {
      const x = i % w
      if (x > 0) push(i - 1, next)
      if (x < w - 1) push(i + 1, next)
      if (i >= w) push(i - w, next)
      if (i + w < n) push(i + w, next)
    }
    front = next
  }
  return out
}

/** Ink past a stroke's edge (px) before it counts as ink the stroke misses: anti-aliasing and fitting stay within it. */
const BEYOND = 0.75
/** A piece of missed ink is kept only if this many pixels or more; less is the edge's noise. */
const BEYOND_AREA = 6

/**
 * The ink a stroke of `width` along `subs` doesn't cover at the stroke's open
 * ends, in pieces of at least BEYOND_AREA pixels, each with the ink within
 * half the width of it so it comes out solid: a dot drawn on a line's end.
 * Missed ink elsewhere (the tip of a sharp corner, which a centreline turns
 * inside) is left to the line: as a shape it reads as a blob, not a point.
 */
function beyondStroke(ink: Uint8Array, w: number, h: number, subs: Subpath[], width: number): number[] {
  const n = w * h
  const covered = new Uint8Array(n)
  const r = width / 2 + BEYOND
  const stamp = (p: Pt) => {
    for (let y = Math.max(0, Math.floor(p.y - r)); y <= Math.min(h - 1, Math.ceil(p.y + r)); y++)
      for (let x = Math.max(0, Math.floor(p.x - r)); x <= Math.min(w - 1, Math.ceil(p.x + r)); x++)
        if ((x + 0.5 - p.x) ** 2 + (y + 0.5 - p.y) ** 2 <= r * r) covered[y * w + x] = 1
  }
  for (const sp of subs) {
    const m = sp.nodes.length
    if (m === 1) stamp(sp.nodes[0])
    for (let i = 0; i < (sp.closed ? m : m - 1); i++) {
      const a = sp.nodes[i]
      const b = sp.nodes[(i + 1) % m]
      const c: Cubic = [a, a.out ?? a, b.in ?? b, b]
      const steps = Math.max(2, Math.ceil(2 * (hypot2(c[1].x - c[0].x, c[1].y - c[0].y) + hypot2(c[2].x - c[1].x, c[2].y - c[1].y) + hypot2(c[3].x - c[2].x, c[3].y - c[2].y))))
      for (let k = 0; k <= steps; k++) stamp(pointAt(c, k / steps))
    }
  }
  const missed = new Int32Array(n)
  for (let i = 0; i < n; i++) missed[i] = ink[i] && !covered[i] ? 1 : 0
  const pieces = components(missed, w, h, (v) => v === 1)
  // Pieces touching a disc round an open end.
  const ends: Pt[] = subs.filter((sp) => !sp.closed && sp.nodes.length > 1).flatMap((sp) => [sp.nodes[0], sp.nodes[sp.nodes.length - 1]])
  const atEnd = new Uint8Array(pieces.compArea.length)
  const near = width + 1
  for (let i = 0; i < n; i++)
    if (missed[i] && !atEnd[pieces.comp[i]]) {
      const x = (i % w) + 0.5
      const y = Math.floor(i / w) + 0.5
      if (ends.some((e) => (e.x - x) ** 2 + (e.y - y) ** 2 <= near * near)) atEnd[pieces.comp[i]] = 1
    }
  const out: number[] = []
  const taken = new Uint8Array(n)
  for (let i = 0; i < n; i++)
    if (missed[i] && atEnd[pieces.comp[i]] && pieces.compArea[pieces.comp[i]] >= BEYOND_AREA) {
      taken[i] = 1
      out.push(i)
    }
  // Solid: the ink within half the width of what was missed, a step at a time.
  let front = out.slice()
  for (let step = 0; step < Math.round(width / 2) && front.length; step++) {
    const next: number[] = []
    for (const i of front) {
      const x = i % w
      for (let k = 0; k < 4; k++) {
        const j = k === 0 ? (x > 0 ? i - 1 : -1) : k === 1 ? (x < w - 1 ? i + 1 : -1) : k === 2 ? i - w : i + w
        if (j >= 0 && j < n && ink[j] && !taken[j]) {
          taken[j] = 1
          next.push(j)
          out.push(j)
        }
      }
    }
    front = next
  }
  return out
}

/** The median of `values` weighted by `weights`, over the indices `ok` takes; 0 if none. */
function weightedMedian(values: ArrayLike<number>, weights: ArrayLike<number>, ok: (i: number) => boolean): number {
  const order: number[] = []
  let total = 0
  for (let i = 0; i < values.length; i++)
    if (ok(i)) {
      order.push(i)
      total += weights[i]
    }
  order.sort((a, b) => values[a] - values[b])
  let run = 0
  for (const i of order) if ((run += weights[i]) >= total / 2) return values[i]
  return 0
}

const dist = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** OKLab of each pixel, cached by its colour (a drawing has few). */
function labCache(rgba: ArrayLike<number>): (i: number) => Rgb {
  const cache = new Map<number, Rgb>()
  return (i) => {
    const key = (rgba[i * 4] << 16) | (rgba[i * 4 + 1] << 8) | rgba[i * 4 + 2]
    let v = cache.get(key)
    if (!v) cache.set(key, (v = oklab([rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]])))
    return v
  }
}

/** Whether a colour lies between the paper and the line (or beyond, darker), nearer the line. */
function blendTest(line: Rgb, paper: Rgb): (lab: Rgb) => boolean {
  const span = [line[0] - paper[0], line[1] - paper[1], line[2] - paper[2]]
  const len2 = span[0] ** 2 + span[1] ** 2 + span[2] ** 2
  return (lab) => {
    if (!len2) return false
    const d = [lab[0] - paper[0], lab[1] - paper[1], lab[2] - paper[2]]
    const t = (d[0] * span[0] + d[1] * span[1] + d[2] * span[2]) / len2
    const off = (d[0] - t * span[0]) ** 2 + (d[1] - t * span[1]) ** 2 + (d[2] - t * span[2]) ** 2
    return t >= 0.5 && t <= 2 && off <= LINE_OFF ** 2 * len2
  }
}

/**
 * Grows a line's ink into every touching opaque pixel that passes `inky`,
 * short of `blocked` ones: its anti-aliased edges, and stretches the palette
 * gave a darker shade. Without them a line comes out broken and thinner than
 * drawn.
 */
function edgesOf(ink: Uint8Array, blocked: (i: number) => boolean, w: number, inky: (i: number) => boolean) {
  const n = ink.length
  const seen = ink.slice()
  let front: number[] = []
  for (let i = 0; i < n; i++) if (ink[i]) front.push(i)
  const visit = (j: number, to: number[]) => {
    if (seen[j]) return
    seen[j] = 1
    if (blocked(j) || !inky(j)) return
    ink[j] = 1
    to.push(j)
  }
  while (front.length) {
    const next: number[] = []
    for (const i of front) {
      const x = i % w
      if (x > 0) visit(i - 1, next)
      if (x < w - 1) visit(i + 1, next)
      if (i >= w) visit(i - w, next)
      if (i + w < n) visit(i + w, next)
    }
    front = next
  }
}

/** A hairline is at most this wide (px) and at least this long. */
const HAIR_WIDEST = 4.5
const HAIR_LONG = 30
/** And its pieces are this wide at most on average: their area over their length. */
const HAIR_WIDE = 1.7
/** It is lighter or darker by this (0-255) than every color beside at least HAIR_SIDE of it. */
const HAIR_BEYOND = 30
const HAIR_SIDE = 0.1
/** And has its own color (a broad part of it) beside at most this share of its outline. */
const HAIR_SELF = 0.2
/** A blot where hairlines cross is at most this many pixels. */
const HAIR_BLOT = 80
/** A lone hairline is at most this many times as long as its box is across. */
const HAIR_WINDING = 1.4
/** Two pieces of a dark line are joined through at most this many dark pixels (px) that took another color. */
const HAIR_BRIDGE = 24
/** A gap this short (px) in a dashed stretch is closed to a piece of at least HAIR_BIT pixels. */
const HAIR_GAP = 3
const HAIR_BIT = 2
/** A thin piece of another color carries a line on when at most this many of its pixels touch the line. */
const HAIR_TOUCH = 8
/** …where each has an end: at most HAIR_END_MOST of its pixels within HAIR_END px, and ours runs on within HAIR_IN_LINE px of their line. */
const HAIR_END = 8
const HAIR_END_MOST = 18
const HAIR_IN_LINE = 2
/** …and both lie on one shape: this share of what is beside each, near where they touch, is that shape. */
const HAIR_GROUND = 0.8
/** Two colors are one line's when no channel differs by more than this (0-255). */
const HAIR_ALIKE = 24
/** A pixel lies on a faint light line when it is lighter by this than the pixels two steps to both sides. */
const HAIR_RIDGE = 24
/** A hairline is one width all along: a piece with more pixels than this share of its length deeper inside than half of HAIR_WIDE is a brush line that swells, and stays a shape. */
const HAIR_SWELL = 0.03
/** A picture with more than this share of its lines' length in pieces that swell is drawn by hand, and none of its lines are strokes: a film poster measured 0.20 to 0.25, a faceted stag 0.014, an isometric laptop 0. */
const HAIR_DRAWN = 0.1

/**
 * Hairlines of any color, the paper's too (the white lines between the facets of a low-poly drawing): the thin,
 * long parts of each color traced down their middle as strokes, their pixels handed to the shapes either side,
 * which meet under the line. A line a pixel or two wide has no edges worth fitting: as a region its two edges
 * were fitted apart and it swelled, pinched and broke; as a stroke it is one path and one width.
 */
export function hairlinesOf(rgba: ArrayLike<number>, labels: Int32Array, w: number, h: number, colors: string[], drawn: boolean[], o: FitOptions & { scale?: number }, skip?: (label: number) => boolean, placed?: Uint8Array, verdict?: { brushed: boolean }, regions = new RegionMap(labels, w, h, (l) => drawn[l])): InlayPath[] {
  const n = w * h
  const k = Math.max(1, o.scale ?? 1)
  const { thin, thick } = thinParts(labels, w, h, (l) => drawn[l], HAIR_WIDEST * k)
  // Every part no wider than a hairline, long or short: a network of lines is short pieces between crossings, and
  // each piece of ink is judged by its whole length below. And the blot where lines cross, wider than a line.
  const blot = new Uint8Array(n)
  {
    for (let i = 0; i < n; i++) if (!thick[i] && drawn[labels[i]]) thin[i] = 1
    const blots = components(Int32Array.from(thick), w, h, (v) => v === 1)
    const joins = new Uint8Array(blots.compArea.length)
    for (let i = 0; i < n; i++) {
      if (!thick[i] || blots.compArea[blots.comp[i]] > HAIR_BLOT * k * k) continue
      const x = i % w
      if ((x > 0 && thin[i - 1] && labels[i - 1] === labels[i]) || (x < w - 1 && thin[i + 1] && labels[i + 1] === labels[i]) || (i >= w && thin[i - w] && labels[i - w] === labels[i]) || (i + w < n && thin[i + w] && labels[i + w] === labels[i])) joins[blots.comp[i]] = 1
    }
    for (let i = 0; i < n; i++) if (thick[i] && joins[blots.comp[i]]) thin[i] = blot[i] = 1
  }
  const byLabel = new Map<number, number>()
  for (let i = 0; i < n; i++) if (thin[i]) byLabel.set(labels[i], (byLabel.get(labels[i]) ?? 0) + 1)
  const rgbs = colors.map((c) => (c ? hexToRgb(c) : null))
  const lumOf = (j: number) => (rgbs[j] ? 0.299 * rgbs[j]![0] + 0.587 * rgbs[j]![1] + 0.114 * rgbs[j]![2] : 0)
  const whole = regions.get()
  const lum = (c: ArrayLike<number>, at = 0) => 0.299 * c[at] + 0.587 * c[at + 1] + 0.114 * c[at + 2]
  const line = new Uint8Array(n)
  // Where the picture itself shows a line the labels lost: beside a mid-tone shape a faint line's pixels took the
  // shape's color. A pixel on it is lighter than the pixels two steps to both sides, some way across. Light lines
  // only: followed the same way, dark ones took the eye beside a face's outline into the line (face sheets, 4 of 920).
  const ridge = new Uint8Array(n)
  // And the dark ones, followed only from one piece of a line to another close by (below).
  const furrow = new Uint8Array(n)
  {
    // Not through a small shape of its own (an eye beside an outline): that is a dot, and a line would erase it.
    const rim = new Float64Array(whole.compArea.length)
    for (let i = 0; i < n; i++) {
      const c = whole.comp[i]
      if (c < 0) continue
      const x = i % w
      if (x === 0 || whole.comp[i - 1] !== c) rim[c]++
      if (x === w - 1 || whole.comp[i + 1] !== c) rim[c]++
      if (i < w || whole.comp[i - w] !== c) rim[c]++
      if (i + w >= n || whole.comp[i + w] !== c) rim[c]++
    }
    const dot = new Uint8Array(whole.compArea.length)
    for (let c = 0; c < dot.length; c++) if (whole.compArea[c] <= HAIR_BLOT * k * k && (2 * whole.compArea[c]) / rim[c] > HAIR_WIDE * k) dot[c] = 1
    const lm = new Float32Array(n)
    for (let i = 0; i < n; i++) lm[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
    const read = Uint8Array.from(colors, (_, l) => (drawn[l] && !skip?.(l) ? 1 : 0))
    const across = [1, w, w + 1, w - 1]
    for (let y = 2; y < h - 2; y++)
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x
        if (!read[labels[i]] || dot[whole.comp[i]]) continue
        const v = lm[i]
        for (let a = 0; a < 4; a++) {
          const d = across[a]
          if (v - Math.max(lm[i - 2 * d], lm[i + 2 * d]) >= HAIR_RIDGE && v >= lm[i - d] && v >= lm[i + d]) ridge[i] = 1
          if (Math.min(lm[i - 2 * d], lm[i + 2 * d]) - v >= HAIR_RIDGE && v <= lm[i - d] && v <= lm[i + d]) furrow[i] = 1
        }
      }
  }
  // The thin parts as pieces of one color each: a line that changes color along its length is two of them, end to end.
  const thinLabels = new Int32Array(n)
  for (let i = 0; i < n; i++) thinLabels[i] = thin[i] ? labels[i] : VOID
  const thinPx = pixelsIn(thin)
  const bits = components(thinLabels, w, h, (v) => v >= 0 && drawn[v])
  const out: InlayPath[] = []
  const found: { l: number; tone: Int32Array; px: Int32Array; of: Int32Array; length: ArrayLike<number>; labelled: ArrayLike<number>; lines: Map<number, Subpath[]>; measured: number }[] = []
  // Kept between colors, and between the two ways round (below), and put back as they were after each use.
  const origin = new Int32Array(n).fill(-1)
  const from = new Int32Array(n).fill(-1)
  const root = new Int32Array(n).fill(-1)
  const steps = new Int32Array(n)

  /** Color `l`'s ink, its pieces measured and judged. `taken`: whether a line already drawn has pixel i; asked last, only where the answer matters. */
  const inkOf = (l: number, taken: (i: number) => boolean) => {
    const ink = new Uint8Array(n)
    // With the thin parts of the colors next to its own: one line a pixel wide comes out of the palette in two
    // close colors along its length, and is one line.
    const like = rgbs.map((c, j) => j === l || (!!c && !!rgbs[l] && drawn[j] && !skip?.(j) && Math.max(Math.abs(c[0] - rgbs[l]![0]), Math.abs(c[1] - rgbs[l]![1]), Math.abs(c[2] - rgbs[l]![2])) <= HAIR_ALIKE))
    let px: Int32Array = thinPx.filter((i) => like[labels[i]] && !taken(i))
    for (const i of px) ink[i] = 1
    // And with a thin piece of another color that only touches it at an end (a few pixels of contact: a line beside
    // a line touches all along): one line the palette gave two colors, which is drawn in the color most of it has.
    {
      const touch = new Map<number, number>()
      const where = new Map<number, number>()
      for (const i of px) {
        const x = i % w
        const y = (i - x) / w
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const q = (y + dy) * w + x + dx
            if (x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h || ink[q] || bits.comp[q] < 0 || like[labels[q]] || skip?.(labels[q]) || taken(q)) continue
            touch.set(bits.comp[q], (touch.get(bits.comp[q]) ?? 0) + 1)
            if (!where.has(bits.comp[q])) where.set(bits.comp[q], q)
          }
      }
      const joins = new Set<number>()
      // End to end, and carrying on the same way: round the place they touch each is an end (few pixels near it,
      // where the middle of a line has a line's worth both ways) and both run one way there.
      const near = (q: number, of: (i: number) => boolean, reach: number) => {
        const x = q % w
        const y = (q - x) / w
        const pts: Pt[] = []
        for (let yy = Math.max(0, y - reach); yy <= Math.min(h - 1, y + reach); yy++) for (let xx = Math.max(0, x - reach); xx <= Math.min(w - 1, x + reach); xx++) if (of(yy * w + xx)) pts.push({ x: xx, y: yy })
        return pts
      }
      const way = (pts: Pt[]) => {
        let cx = 0
        let cy = 0
        for (const p of pts) (cx += p.x / pts.length), (cy += p.y / pts.length)
        let xx = 0
        let xy = 0
        let yy = 0
        for (const p of pts) (xx += (p.x - cx) ** 2), (xy += (p.x - cx) * (p.y - cy)), (yy += (p.y - cy) ** 2)
        return Math.atan2(2 * xy, xx - yy) / 2
      }
      for (const [c, v] of touch) {
        if (v > HAIR_TOUCH * k || bits.compArea[c] < HAIR_LONG * k) continue
        const q = where.get(c)!
        const theirs = (i: number) => bits.comp[i] === c
        const end = Math.round(HAIR_END * k)
        const a = near(q, theirs, 2 * end)
        if (near(q, theirs, end).length > HAIR_END_MOST * k || a.length < 4) continue
        // Our side of it: this line's pixels that lie along their way on from where they touch (another line of
        // this color may run close by).
        const dir = way(a)
        const x0 = q % w
        const y0 = (q - x0) / w
        const along = (reach: number) => near(q, (i) => ink[i] === 1, reach).filter((p) => Math.abs((p.x - x0) * -Math.sin(dir) + (p.y - y0) * Math.cos(dir)) <= HAIR_IN_LINE * k)
        if (along(end).length > HAIR_END_MOST * k || along(2 * end).length < HAIR_END * k) continue
        // Both on one ground: a line across one shape that changes color, not the outlines of two shapes that meet.
        const ground = (pts: Pt[]) => {
          const votes = new Map<number, number>()
          let all = 0
          for (const p of pts)
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const xx = p.x + dx
              const yy = p.y + dy
              if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
              const j = yy * w + xx
              if (ink[j] || bits.comp[j] === c || !drawn[labels[j]]) continue
              votes.set(labels[j], (votes.get(labels[j]) ?? 0) + 1)
              all++
            }
          for (const [label, v] of votes) if (v >= HAIR_GROUND * all) return label
          return -1
        }
        const under = ground(a)
        if (under < 0 || ground(along(2 * end)) !== under) continue
        // And itself a hairline: about as many pixels as it is long, end to end.
        let x1 = w
        let y1 = h
        let x2 = -1
        let y2 = -1
        for (let i = 0; i < n; i++) {
          if (bits.comp[i] !== c) continue
          const x = i % w
          const y = (i - x) / w
          if (x < x1) x1 = x
          if (y < y1) y1 = y
          if (x > x2) x2 = x
          if (y > y2) y2 = y
        }
        if (bits.compArea[c] > HAIR_WIDE * k * HAIR_WINDING * hypot2(x2 - x1 + 1, y2 - y1 + 1)) continue
        joins.add(c)
      }
      if (joins.size) {
        for (const i of thinPx) if (joins.has(bits.comp[i]) && !taken(i)) ink[i] = 1
        px = pixelsIn(ink)
      }
    }
    // The line carries on through the faint pixels that touch it, corner to corner too (a pixel then bridges the step).
    {
      const own = lumOf(l)
      const faint = (j: number) => ridge[j] === 1 && !ink[j] && labels[j] !== l && own - lumOf(labels[j]) >= HAIR_BEYOND && !taken(j)
      const stack = Array.from(px)
      let grown = 0
      while (stack.length) {
        const i = stack.pop()!
        const x = i % w
        const y = (i - x) / w
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx
            const yy = y + dy
            if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= w || yy >= h) continue
            const j = yy * w + xx
            if (!faint(j)) continue
            if (dx && dy && !ink[y * w + xx] && !ink[yy * w + x]) {
              const a = y * w + xx
              const b = yy * w + x
              const pick = Math.abs(lum(rgba, a * 4) - own) <= Math.abs(lum(rgba, b * 4) - own) ? a : b
              if (!drawn[labels[pick]] || taken(pick)) continue
              ink[pick] = 1
              grown++
            }
            ink[j] = 1
            grown++
            stack.push(j)
          }
      }
      if (grown) px = pixelsIn(ink)
    }
    // Two pieces of a dark line joined through the few dark pixels between them that took a lighter shape's color
    // (where a line turns a corner and thins): a short way only, and only to reach another piece, so the line
    // never runs on into a dot beside it.
    // First the gaps of a pixel or two in a dashed stretch, to any piece; then the longer way, between two long pieces.
    let apart: ReturnType<typeof inkPieces> | null = null
    for (const [reach, least] of [
      [HAIR_GAP, HAIR_BIT],
      [HAIR_BRIDGE, HAIR_LONG],
    ]) {
      const own = lumOf(l)
      // The pieces as they are now, corner to corner too (a slanted line a pixel wide is steps that touch at corners).
      const before = (apart ??= inkPieces(ink, px, w, h, true))
      /** The pixels reached, to put `origin` and the rest back. */
      const reached: number[] = []
      // Two ends of one piece count as two pieces when the way between them along the line is many times the way
      // across (a line that comes back beside itself round a corner).
      const farAlong = (a: number, b: number, across: number) => {
        const most = 4 * across + 8
        const seen = new Map<number, number>([[a, 0]])
        const queue = [a]
        for (let q = 0; q < queue.length; q++) {
          const p = queue[q]
          const dist = seen.get(p)!
          if (p === b) return false
          if (dist >= most) continue
          for (const r of around(p)) if (ink[r] && !seen.has(r)) seen.set(r, dist + 1), queue.push(r)
        }
        return true
      }
      const other = (i: number, j: number) => ink[j] === 1 && before.comp[j] >= 0 && (before.comp[j] !== origin[i] || farAlong(root[i], j, steps[i]))
      let front: number[] = []
      const open = (j: number) => furrow[j] === 1 && !ink[j] && origin[j] < 0 && lumOf(labels[j]) - own >= HAIR_BEYOND && !taken(j)
      const around = (i: number) => {
        const x = i % w
        const y = (i - x) / w
        const out: number[] = []
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && x + dx >= 0 && y + dy >= 0 && x + dx < w && y + dy < h) out.push((y + dy) * w + x + dx)
        return out
      }
      for (const i of px) {
        if (before.compArea[before.comp[i]] < HAIR_LONG * k) continue
        const x = i % w
        const y = (i - x) / w
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const j = (y + dy) * w + x + dx
            if (x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h || !open(j)) continue
            origin[j] = before.comp[i]
            root[j] = i
            steps[j] = 1
            front.push(j)
            reached.push(j)
          }
      }
      const joined: number[] = []
      const corners: number[] = []
      while (front.length) {
        const next: number[] = []
        for (const i of front) {
          let met = false
          for (const j of around(i)) if (before.compArea[before.comp[j]] >= least * k && other(i, j)) met = true
          if (met) {
            joined.push(i)
            continue
          }
          // Or the way out from another piece, coming the other way.
          for (const j of around(i))
            if (!met && !ink[j] && origin[j] >= 0 && root[j] !== root[i] && steps[i] + steps[j] <= reach * k && before.compArea[before.comp[root[j]]] >= least * k && other(i, root[j])) {
              met = true
              joined.push(j)
              const c = (((i / w) | 0) * w + (j % w))
              const d = (((j / w) | 0) * w + (i % w))
              if (i % w !== j % w && ((i / w) | 0) !== ((j / w) | 0) && !ink[c] && !ink[d]) corners.push(lum(rgba, c * 4) <= lum(rgba, d * 4) ? c : d)
            }
          if (met) {
            joined.push(i)
            continue
          }
          if (steps[i] >= reach * k) continue
          for (const j of around(i))
            if (open(j)) {
              origin[j] = origin[i]
              root[j] = root[i]
              from[j] = i
              steps[j] = steps[i] + 1
              next.push(j)
              reached.push(j)
            }
        }
        front = next
      }
      // The pixels of each way across, and at a step corner to corner the darker of the two pixels beside it, so
      // the line is one piece edge to edge.
      const step = (a: number, b: number) => {
        if (b < 0 || a % w === b % w || ((a / w) | 0) === ((b / w) | 0)) return
        const c = ((a / w) | 0) * w + (b % w)
        const d = ((b / w) | 0) * w + (a % w)
        if (!ink[c] && !ink[d]) ink[lum(rgba, c * 4) <= lum(rgba, d * 4) ? c : d] = 1
      }
      // Where an end of the way touches its piece only corner to corner, that step too.
      const tie = (i: number, far: boolean) => {
        const of = (j: number) => ink[j] === 1 && before.comp[j] >= 0 && (far ? before.compArea[before.comp[j]] >= least * k && other(i, j) : before.comp[j] === origin[i])
        const near = around(i).filter(of)
        if (near.length && !near.some((j) => j % w === i % w || ((j / w) | 0) === ((i / w) | 0))) step(i, near[0])
      }
      // A short bit of the line that a way ended on touches the rest of its line only corner to corner: that step too.
      if (joined.length) {
        const four = inkPieces(ink, px, w, h, false)
        const bits = new Set<number>()
        for (const end of joined) {
          let i = end
          while (from[i] >= 0) i = from[i]
          for (const r of [root[i], ...around(end).filter((j) => ink[j] === 1)]) if (four.compArea[four.comp[r]] < HAIR_LONG * k) bits.add(four.comp[r])
        }
        if (bits.size)
          for (const i of px) {
            if (!bits.has(four.comp[i])) continue
            for (const j of around(i)) if (ink[j] && four.comp[j] !== four.comp[i]) step(i, j)
          }
      }
      for (const c of corners) ink[c] = 1
      for (const end of joined) {
        tie(end, true)
        for (let i = end; i >= 0; i = from[i]) {
          if (from[i] < 0) tie(i, false)
          ink[i] = 1
          step(i, from[i])
        }
      }
      for (const i of reached) (origin[i] = -1), (from[i] = -1), (root[i] = -1), (steps[i] = 0)
      if (joined.length || corners.length) {
        px = pixelsIn(ink)
        apart = null
      }
    }
    const pieces = inkPieces(ink, px, w, h, false)
    const { width, length, skel } = regionWidths(ink, w, h, pieces.comp, pieces.compArea.length)
    // What lies beside each piece: a line is lighter or darker than everything beside it. A strip between two
    // colors with its own color between theirs is a band of shading or an edge's blend, not a line.
    const sides: Map<number, number>[] = Array.from({ length: pieces.compArea.length }, () => new Map())
    const parts: Map<number, number>[] = Array.from({ length: pieces.compArea.length }, () => new Map())
    const self = new Float64Array(pieces.compArea.length)
    const onPlaced = new Float64Array(pieces.compArea.length)
    const box = new Float64Array(pieces.compArea.length * 4)
    for (let c = 0; c < pieces.compArea.length; c++) (box[c * 4] = w), (box[c * 4 + 1] = h), (box[c * 4 + 2] = -1), (box[c * 4 + 3] = -1)
    for (const i of px) {
      const c = pieces.comp[i] * 4
      const x = i % w
      const y = (i - x) / w
      if (x < box[c]) box[c] = x
      if (y < box[c + 1]) box[c + 1] = y
      if (x > box[c + 2]) box[c + 2] = x
      if (y > box[c + 3]) box[c + 3] = y
    }
    if (placed) for (const i of px) if (placed[i]) onPlaced[pieces.comp[i]]++
    for (const i of px) {
      const x = i % w
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= n || ink[j] || !drawn[labels[j]]) continue
        // More of its own color beside it: it is the rim of a broad shape (a row along the image's edge), not a line.
        if (like[labels[j]]) {
          self[pieces.comp[i]]++
          continue
        }
        const m = sides[pieces.comp[i]]
        m.set(labels[j], (m.get(labels[j]) ?? 0) + 1)
        const r = parts[pieces.comp[i]]
        r.set(whole.comp[j], (r.get(whole.comp[j]) ?? 0) + 1)
      }
    }
    const own = lumOf(l)
    const stands = (c: number) => {
      let all = 0
      for (const v of sides[c].values()) all += v
      // Beside a shape for a line's length at least (between two, or on one all round: a stroke on paper), and not
      // the rim of its own color.
      let apart = 0
      for (const v of parts[c].values()) if (v >= Math.min(HAIR_SIDE * all, HAIR_LONG * k)) apart++
      if (apart < 1 || self[c] > HAIR_SELF * (all + self[c])) return false
      // A lone line already read from the picture, with its true middle, width and ends (ridges.ts), stays that shape.
      // Only when it is that line and nothing more: with more pixels to it, it is fitted as any region, edge by edge.
      if (apart < 2 && placed && onPlaced[c] === pieces.compArea[c]) return false
      // And a lone piece is one line, about as long as it reaches: lettering is many times longer than its box.
      if (apart < 2 && length[c] > HAIR_WINDING * hypot2(box[c * 4 + 2] - box[c * 4] + 1, box[c * 4 + 3] - box[c * 4 + 1] + 1)) return false
      let over = 0
      let under = 0
      for (const [j, v] of sides[c]) {
        // Beside a gradient, a thin strip is the gradient's own band.
        if (skip?.(j)) return false
        if (v < HAIR_SIDE * all) continue
        const d = own - lumOf(j)
        if (d >= HAIR_BEYOND) over++
        else if (d <= -HAIR_BEYOND) under++
        else return false
      }
      return over + under > 0 && (over === 0 || under === 0)
    }
    const fits = (c: number) => width[c] > 0 && width[c] <= HAIR_WIDE * k && length[c] >= HAIR_LONG * k && stands(c)
    // A drawn line swells: count the pixels deeper inside than a hairline's half width, but for the blots where
    // lines cross, which every network has.
    const b = Math.ceil((HAIR_WIDE * k) / 2)
    const deep = new Float64Array(pieces.compArea.length)
    for (const i of px) {
      if (blot[i]) continue
      const x = i % w
      const y = (i - x) / w
      let full = x >= b && y >= b && x < w - b && y < h - b
      for (let dy = -b; dy <= b && full; dy++) for (let dx = -b; dx <= b && full; dx++) if (!ink[i + dy * w + dx]) full = false
      if (full) deep[pieces.comp[i]]++
    }
    const even = (c: number) => deep[c] <= HAIR_SWELL * length[c]
    return { ink, px, pieces, width, length, skel, fits, even }
  }

  // Where much of a picture's line work swells, all of it was drawn by hand: its even stretches are the same brush,
  // and as strokes they were stiff pieces in the middle of a smooth outline (half the edge of a mouth). So each color
  // is judged as if none were drawn yet, over the whole picture, and measured again only where a line drawn since
  // is in its way.
  let run = 0
  let brushed = 0
  for (const [l, area] of [...byLabel].sort((a, b) => b[1] - a[1])) {
    if (area < HAIR_LONG * k || skip?.(l)) continue
    let crossed = false
    let got = inkOf(l, (i) => {
      if (line[i] === 1) crossed = true
      return false
    })
    for (let c = 0; c < got.pieces.compArea.length; c++) {
      if (!got.fits(c)) continue
      run += got.length[c]
      if (!got.even(c)) brushed += got.length[c]
    }
    if (crossed) got = inkOf(l, (i) => line[i] === 1)
    const { ink, px, pieces, width, length, skel, fits, even } = got
    let kept = 0
    for (const i of px) {
      if (fits(pieces.comp[i]) && even(pieces.comp[i])) kept++
      else ink[i] = skel[i] = 0
    }
    if (!kept) continue
    const { subs, measured } = skeletonStrokes(ink, w, h, { ...o, hair: true, rgba }, skel)
    if (!subs.length) continue
    // Each piece (a line, or a network of them) keeps its own subpaths: its width is its own, read below.
    const lines = new Map<number, Subpath[]>()
    for (const sub of subs) {
      const at = sub.nodes[sub.nodes.length >> 1]
      let piece = -1
      for (let r = 0; r <= 3 && piece < 0; r++)
        for (let dy = -r; dy <= r && piece < 0; dy++)
          for (let dx = -r; dx <= r; dx++) {
            const x = Math.floor(at.x) + dx
            const y = Math.floor(at.y) + dy
            if (x < 0 || y < 0 || x >= w || y >= h || !ink[y * w + x]) continue
            piece = pieces.comp[y * w + x]
            break
          }
      lines.set(piece, [...(lines.get(piece) ?? []), sub])
    }
    // Each piece's color: the one most of its thin pixels were labelled.
    const tone = new Int32Array(pieces.compArea.length).fill(l)
    {
      const votes = new Map<number, number>()
      const most = new Float64Array(pieces.compArea.length)
      for (const i of px) {
        if (!ink[i] || !thin[i] || bits.comp[i] < 0) continue
        const c = pieces.comp[i]
        const key = c * colors.length + labels[i]
        const v = (votes.get(key) ?? 0) + 1
        votes.set(key, v)
        if (v > most[c]) (most[c] = v), (tone[c] = labels[i])
      }
    }
    const kepts = px.filter((i) => ink[i] === 1)
    found.push({ l, tone, px: kepts, of: kepts.map((i) => pieces.comp[i]), length, labelled: width, lines, measured })
    for (const i of kepts) line[i] = 1
  }
  if (brushed > HAIR_DRAWN * run) {
    // The fit is told too (`verdict`): a brush dash is no bar, and a dot no polygon.
    if (verdict) verdict.brushed = true
    return []
  }
  if (!found.length) return out
  growInto(labels, line, w, n)
  // Each color's width, from how much of the line's color its pixels and the ones beside them hold (the shape now
  // under each says what the rest of the pixel is): a hairline is thinner than the pixels it was labelled.
  const rgb = colors.map((c) => (c ? hexToRgb(c) : null))
  for (const { l, tone, px, of, length, labelled, lines, measured } of found) {
    const sum = new Float64Array(length.length)
    const seen = new Uint8Array(n)
    const own = new Uint8Array(n)
    for (const i of px) own[i] = 1
    const add = (i: number, c: number) => {
      if (seen[i]) return
      seen[i] = 1
      const under = rgb[labels[i]]
      if (!under) return
      const B = lum(under)
      const L = lum(rgb[tone[c]] ?? rgb[l]!)
      if (Math.abs(L - B) < 40) return void (sum[c] += own[i])
      sum[c] += Math.max(0, Math.min(1, (lum(rgba, i * 4) - B) / (L - B)))
    }
    for (let q = 0; q < px.length; q++) {
      const i = px[q]
      const c = of[q]
      add(i, c)
      const x = i % w
      if (x > 0) add(i - 1, c)
      if (x < w - 1) add(i + 1, c)
      if (i >= w) add(i - w, c)
      if (i + w < n) add(i + w, c)
    }
    // One path a width (to a tenth of a pixel), so lines of one width stay one path.
    const byWidth = new Map<string, { width: number; fill: string; subs: Subpath[] }>()
    for (const [c, subs] of lines) {
      // Its pixels and the ones beside them hold at most a pixel more than was labelled (half a pixel a side).
      const wide = c >= 0 && length[c] > 0 ? Math.min(labelled[c] + k, sum[c] / length[c]) : measured
      const width = Math.round(Math.max(0.5 * k, wide) * 10) / 10
      const fill = colors[c >= 0 ? tone[c] : l] ?? colors[l]
      const entry = byWidth.get(fill + width) ?? { width, fill, subs: [] }
      byWidth.set(fill + width, entry)
      entry.subs.push(...subs)
    }
    for (const { width, fill, subs } of byWidth.values()) out.push({ d: serializePath(subs), fill, stroke: width })
  }
  return out
}

/** The pixels of `ink`, in order. */
function pixelsIn(ink: Uint8Array): Int32Array {
  let m = 0
  for (let i = 0; i < ink.length; i++) m += ink[i]
  const out = new Int32Array(m)
  for (let i = 0, q = 0; q < m; i++) if (ink[i]) out[q++] = i
  return out
}

/** The pieces of `ink` (`px` its pixels, in order), numbered by their first pixels as `components` does; with `corners`, pixels that touch only at a corner are one piece. */
function inkPieces(ink: Uint8Array, px: Int32Array, w: number, h: number, corners: boolean): { comp: Int32Array; compArea: number[] } {
  const comp = new Int32Array(ink.length).fill(VOID)
  const compArea: number[] = []
  const stack: number[] = []
  for (const s of px) {
    if (comp[s] !== VOID) continue
    const id = compArea.length
    let area = 0
    comp[s] = id
    stack.push(s)
    while (stack.length) {
      const i = stack.pop()!
      area++
      const x = i % w
      const y = (i - x) / w
      for (let dy = y > 0 ? -1 : 0; dy <= 1 && y + dy < h; dy++)
        for (let dx = x > 0 ? -1 : 0; dx <= 1 && x + dx < w; dx++) {
          if (!corners && dx && dy) continue
          const j = i + dy * w + dx
          if (!ink[j] || comp[j] !== VOID) continue
          comp[j] = id
          stack.push(j)
        }
    }
    compArea.push(area)
  }
  return { comp, compArea }
}

/** The shapes either side of `line` pixels grow into them, a pixel a step, so they meet under its middle. */
function growInto(labels: Int32Array, line: Uint8Array, w: number, n: number): void {
  const taken = new Uint8Array(n)
  const queued = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (!line[i]) taken[i] = 1
  let front: number[] = []
  const push = (j: number, to: number[]) => {
    if (taken[j] || queued[j]) return
    queued[j] = 1
    to.push(j)
  }
  const around = (i: number, to: number[]) => {
    const x = i % w
    if (x > 0) push(i - 1, to)
    if (x < w - 1) push(i + 1, to)
    if (i >= w) push(i - w, to)
    if (i + w < n) push(i + w, to)
  }
  for (let i = 0; i < n; i++) if (taken[i]) around(i, front)
  while (front.length) {
    const grown: number[] = []
    for (const i of front) {
      const x = i % w
      const from = x > 0 && taken[i - 1] ? i - 1 : x < w - 1 && taken[i + 1] ? i + 1 : i >= w && taken[i - w] ? i - w : i + w < n && taken[i + w] ? i + w : -1
      if (from < 0) continue
      labels[i] = labels[from]
      grown.push(i)
    }
    const next: number[] = []
    for (const i of grown) taken[i] = 1
    for (const i of grown) around(i, next)
    front = next
  }
}
