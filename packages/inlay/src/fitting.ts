/**
 * Fitting (steps 3 and 4 of inlay.ts): the chains between the final regions, their points read between pixels,
 * their junctions moved, each chain fitted once, and chains that cross fitted again until none do.
 */
import { drawnMark } from './drawn'
import { fitChain, type Cubic, type FitOptions } from './fit'
import { crossingSteps, Crossings, splice } from './uncross'
import { hexToRgb, type Rgb } from './palette'
import { hypot2 } from './hypot'
import { type Pt } from './path'
import { type Gradient } from './gradient'
import { within } from './pause'
import { ontoThin, thinOutline, type ThinLine } from './ridges'
import { bandPoints } from './bands'
import { VOID } from './regions'
import { alongFrame, findChains, type Chain } from './chains'
import { edgePoints, inkLevels, INK_FIT, LOSSY_FIT, staircase } from './subpixel'
import { bridgeFeet, moveJunctions } from './junctions'
import { reverse } from './assembly'
import type { InlayOptions, TraceStep } from './inlay'

/** Fitting, the longest stage, pauses after this many edges (and reading them, before). */
const FIT_STEP = 32
/** Chains entered in the grid of crossings between pauses. */
const GRID_STEP = 512

/** The edges of a thin line that meets another shape are fitted this closely (px) at most: they are its width apart. */
const THIN_FIT = 0.3
/** A chain that ends within this (px, each way) of a pixel a taper was followed through ends on that taper. */
const TIP_BY = 3
/** A chain placed along a thin line (bands.ts) is fitted this closely (px) at most: at a looser fit the straight
 * between its two ends, which are pixel corners still, stood in for its points and the line's width went with it. */
const BAND_FIT = 0.3
/**
 * Where a chain crosses another (#375), the tolerance of each fit again, as a share of its first: each over the
 * chain within UNCROSS_REACH px (along it) of where it crossed, and all of the cubic it crossed in up to
 * UNCROSS_WHOLE px long (along its handles). Then as its pixels there, for up to UNCROSS_PIXELS rounds, and
 * at last all along, for up to UNCROSS_LAST.
 */
const UNCROSS = [1, 0.5, 0.25]
const UNCROSS_REACH = 6
const UNCROSS_WHOLE = [0, 24, Infinity, 24]
const UNCROSS_PIXELS = 4
const UNCROSS_LAST = 4

/** A region this wide or less (px, twice its area over its outline's length) is a line a pixel or so wide. */
const SLIM_WIDE = 1.5
/** And at least this long (px, half its outline): a dot stays a dot. */
const SLIM_LONG = 8

/** 1 for each region about a pixel wide and long (SLIM_WIDE, SLIM_LONG). */
function slimRegions(comp: Int32Array, w: number, h: number, compArea: number[]): Uint8Array {
  const edges = new Int32Array(compArea.length)
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const a = comp[i]
      if (a === VOID) continue
      if (x === 0 || comp[i - 1] !== a) edges[a]++
      if (x === w - 1 || comp[i + 1] !== a) edges[a]++
      if (y === 0 || comp[i - w] !== a) edges[a]++
      if (y === h - 1 || comp[i + w] !== a) edges[a]++
    }
  const slim = new Uint8Array(compArea.length)
  for (let r = 0; r < compArea.length; r++) if (edges[r] && (2 * compArea[r]) / edges[r] <= SLIM_WIDE && edges[r] / 2 >= SLIM_LONG) slim[r] = 1
  return slim
}

/** The regions that are one thin line's middle pixels and nothing else, each with its line. */
function thinRegions(thin: ThinLine[], comp: Int32Array, compArea: number[]): Map<number, ThinLine> {
  const out = new Map<number, ThinLine>()
  for (const line of thin) {
    const id = comp[line.pixels[0]]
    if (id === VOID || out.has(id)) continue
    const own = new Set(line.pixels)
    let all = true
    for (const i of own) if (comp[i] !== id) all = false
    if (all && compArea[id] === own.size) out.set(id, line)
  }
  return out
}

/** The picture's color at a point between pixels (a pixel's center at its index plus a half). */
function colorAt(rgba: ArrayLike<number>, w: number, h: number, p: Pt): Rgb {
  const x = Math.max(0, Math.min(w - 1.001, p.x - 0.5))
  const y = Math.max(0, Math.min(h - 1.001, p.y - 0.5))
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const x1 = Math.min(w - 1, x0 + 1)
  const y1 = Math.min(h - 1, y0 + 1)
  const at = (k: number) => (rgba[(y0 * w + x0) * 4 + k] * (1 - fx) + rgba[(y0 * w + x1) * 4 + k] * fx) * (1 - fy) + (rgba[(y1 * w + x0) * 4 + k] * (1 - fx) + rgba[(y1 * w + x1) * 4 + k] * fx) * fy
  return [at(0), at(1), at(2)]
}

/** A bar is a region of up to this many pixels (at 1x), this many times as long as wide, wider than a slim line. */
const BAR_AREA = 400
const BAR_LONG = 3
/** And its pixels fill this much of the slanted rectangle round them. */
const BAR_FILLS = 0.75
/** Its ends are round when the picture is a neighbor's color this share of its width in from each corner of its box. */
const BAR_CORNER = 0.12
/** And only on a bar this wide (px) or more: a thinner one shows no ends. */
const BAR_PILL = 3
/** With at most this share of them in the middle half of its length. */
const BAR_MIDDLE = 0.56
/** And each long side within this many pixels of straight, its ends aside. */
const BAR_EVEN = 2

/**
 * The small straight bars that other shapes meet (a slot between a body and its edge): each as a line down its
 * middle with one width, so its edges, fitted a chain at a time, are one rectangle's. A bar alone on one shape
 * is a closed outline and is fitted whole (fit.ts).
 */
export function barRegions(chains: Chain[], comp: Int32Array, w: number, compArea: number[], k: number, taken: Map<number, ThinLine>, shade?: { at: (p: Pt) => Rgb; of: (region: number) => Rgb }): void {
  const edges = new Int32Array(compArea.length)
  const holed = new Set<number>()
  const sides = new Map<number, Set<number>>()
  const beside = (a: number, b: number) => {
    if (a === VOID || b === VOID) return
    const set = sides.get(a) ?? new Set()
    sides.set(a, set.add(b))
  }
  for (const c of chains) {
    if (c.left !== VOID) edges[c.left]++
    if (c.right !== VOID) edges[c.right]++
    // A closed chain beside other chains is the loop round a mark inside the region (or the region's own outline
    // with one): moved onto the bar's outline, the mark would cover the bar. Such a region is no bar.
    if (c.closed) for (const r of [c.left, c.right]) if (r !== VOID) holed.add(r)
    beside(c.left, c.right)
    beside(c.right, c.left)
  }
  const sums = new Map<number, number[]>()
  for (let r = 0; r < compArea.length; r++) if (edges[r] >= 2 && !holed.has(r) && compArea[r] >= 12 && compArea[r] <= BAR_AREA * k * k && !taken.has(r)) sums.set(r, [0, 0, 0, 0, 0])
  if (!sums.size) return
  const pixels = new Map<number, number[]>()
  for (let i = 0; i < comp.length; i++) {
    const m = sums.get(comp[i])
    if (!m) continue
    const x = (i % w) + 0.5
    const y = ((i / w) | 0) + 0.5
    ;(m[0] += x), (m[1] += y), (m[2] += x * x), (m[3] += x * y), (m[4] += y * y)
    const list = pixels.get(comp[i])
    if (list) list.push(i)
    else pixels.set(comp[i], [i])
  }
  for (const [r, m] of sums) {
    const n = compArea[r]
    const cx = m[0] / n
    const cy = m[1] / n
    const angle = Math.atan2(2 * (m[3] / n - cx * cy), m[2] / n - cx * cx - (m[4] / n - cy * cy)) / 2
    const u = { x: Math.cos(angle), y: Math.sin(angle) }
    let lo = Infinity
    let hi = -Infinity
    let near = Infinity
    let far = -Infinity
    for (const i of pixels.get(r)!) {
      const dx = (i % w) + 0.5 - cx
      const dy = ((i / w) | 0) + 0.5 - cy
      const t = dx * u.x + dy * u.y
      const s = dy * u.x - dx * u.y
      if (t < lo) lo = t
      if (t > hi) hi = t
      if (s < near) near = s
      if (s > far) far = s
    }
    const length = hi - lo + 1
    const width = n / length
    if (width <= SLIM_WIDE || length < BAR_LONG * width || n < BAR_FILLS * length * (far - near + 1)) continue
    // As wide in its outer quarters as in the middle: a lens or a leaf holds more of itself in the middle half.
    let inner = 0
    for (const i of pixels.get(r)!) if (Math.abs(((i % w) + 0.5 - cx) * u.x + (((i / w) | 0) + 0.5 - cy) * u.y - (lo + hi) / 2) <= length / 4) inner++
    if (inner > BAR_MIDDLE * n) continue
    // Straight along both sides: a row of teeth fills its box as well as a bar does, but its sides rise and fall.
    const span = Math.max(1, Math.floor(length))
    const least = new Float64Array(span).fill(Infinity)
    const most = new Float64Array(span).fill(-Infinity)
    for (const i of pixels.get(r)!) {
      const dx = (i % w) + 0.5 - cx
      const dy = ((i / w) | 0) + 0.5 - cy
      const b = Math.min(span - 1, Math.floor(dx * u.x + dy * u.y - lo))
      const side = dy * u.x - dx * u.y
      if (side < least[b]) least[b] = side
      if (side > most[b]) most[b] = side
    }
    const ends = Math.min(Math.ceil(width / 2), (span - 1) >> 1)
    let sideLo = [Infinity, -Infinity]
    let sideHi = [Infinity, -Infinity]
    for (let b = ends; b < span - ends; b++) {
      if (least[b] === Infinity) continue
      sideLo = [Math.min(sideLo[0], least[b]), Math.max(sideLo[1], least[b])]
      sideHi = [Math.min(sideHi[0], most[b]), Math.max(sideHi[1], most[b])]
    }
    if (sideLo[1] - sideLo[0] > BAR_EVEN * k || sideHi[1] - sideHi[0] > BAR_EVEN * k) continue
    // The middle stops short of the ends by what the line is carried on past them.
    const at = (t: number): Pt => ({ x: cx + u.x * t, y: cy + u.y * t })
    // Round ends when the picture shows the corners of its box empty: just inside each corner, the color is
    // nearer a neighbor's than the bar's own (a half circle leaves that point outside it).
    let round = false
    if (shade && width >= BAR_PILL) {
      const v = { x: -u.y, y: u.x }
      const own = shade.of(r)
      const beside = [...(sides.get(r) ?? [])].map((id) => shade.of(id))
      let empty = 0
      for (const end of [lo - 0.5 + width * BAR_CORNER, hi + 0.5 - width * BAR_CORNER])
        for (const side of [-1, 1]) {
          const p = { x: cx + u.x * end + v.x * side * width * (0.5 - BAR_CORNER), y: cy + u.y * end + v.y * side * width * (0.5 - BAR_CORNER) }
          const c = shade.at(p)
          const far = (q: Rgb) => Math.abs(c[0] - q[0]) + Math.abs(c[1] - q[1]) + Math.abs(c[2] - q[2])
          if (beside.some((q) => far(q) < far(own))) empty++
        }
      round = empty >= 3
    }
    taken.set(r, { pts: [at(lo), at((lo + hi) / 2), at(hi)], width, label: -1, host: -1, pixels: pixels.get(r)!, round })
  }
}

/** A chain runs under a stroke when this share of its turns are within TRACK_NEAR px of the stroke's middle. */
const TRACK_SHARE = 0.8
const TRACK_NEAR = 1.6

/** For a chain that runs under a hairline's stroke, its points moved onto the stroke's middle (its ends stay). */
export function underStrokes(tracks: Pt[][], w: number, h: number): (c: Chain) => Pt[] | undefined {
  // Each pixel near a stroke's segment holds that segment.
  const segs: [Pt, Pt][] = []
  const near = new Int32Array(w * h).fill(-1)
  for (const pts of tracks)
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1]
      const b = pts[k]
      const id = segs.push([a, b]) - 1
      const steps = Math.max(1, Math.ceil(hypot2(b.x - a.x, b.y - a.y)))
      for (let s = 0; s <= steps; s++) {
        const x = Math.floor(a.x + ((b.x - a.x) * s) / steps)
        const y = Math.floor(a.y + ((b.y - a.y) * s) / steps)
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (x + dx >= 0 && y + dy >= 0 && x + dx < w && y + dy < h) near[(y + dy) * w + x + dx] = id
      }
    }
  const foot = (p: Pt): Pt | null => {
    let best: Pt | null = null
    let bd = TRACK_NEAR
    for (const [dx, dy] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
      const x = Math.floor(p.x) + dx
      const y = Math.floor(p.y) + dy
      if (x < 0 || y < 0 || x >= w || y >= h) continue
      const at = near[y * w + x]
      if (at < 0) continue
      for (let id = Math.max(0, at - 1); id <= Math.min(segs.length - 1, at + 1); id++) {
        const [a, b] = segs[id]
        const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
        const t = len2 < 1e-12 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2))
        const f = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }
        const d = hypot2(p.x - f.x, p.y - f.y)
        if (d < bd) (bd = d), (best = f)
      }
    }
    return best
  }
  return (c) => {
    // A whole loop moved onto the line would have no area left: a small shape on a hairline keeps its outline.
    if (c.closed || c.pts.length < 4) return undefined
    const feet = c.pts.map(foot)
    let on = 0
    for (const f of feet) if (f) on++
    if (on < TRACK_SHARE * feet.length) return undefined
    return c.pts.map((p, j) => (j === 0 || j === c.pts.length - 1 ? p : (feet[j] ?? p)))
  }
}

/** The thin line a chain is an edge of, when one side of it is a thin line's region and the other isn't. */
function thinEdge(c: Chain, thinOf: Map<number, ThinLine>): ThinLine | undefined {
  const l = thinOf.get(c.left)
  const r = thinOf.get(c.right)
  return l && r ? undefined : (l ?? r)
}

/** A closed loop of cubics, turned to run the way the pixel outline `pts` does. */
function turned(loop: Cubic[], pts: Pt[]): Cubic[] {
  let a = 0
  for (let i = 0; i < pts.length; i++) a += pts[i].x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * pts[i].y
  let b = 0
  for (const [p, , , q] of loop) b += p.x * q.y - q.x * p.y
  return a * b < 0 ? reverse(loop) : loop
}

/** What fitting reads: the image, the options, the final regions and their colors, and what the passes found. */
type FitInput = {
  rgba: ArrayLike<number>
  w: number
  h: number
  o: InlayOptions
  labels: Int32Array
  colors: string[]
  comp: Int32Array
  compLabel: number[]
  compArea: number[]
  /** The labels drawn as gradients (soft shading), with their gradients. */
  gradientOf: Map<number, Gradient>
  /** The pixels of faint shading taken as one flat color, or null. */
  faintPx: Uint8Array | null
  /** The thin lines found in the image (ridges.ts). */
  thin: ThinLine[]
  /** The middles of hairlines drawn as strokes over the shapes. */
  tracks?: Pt[][]
  /** The pixels a taper was followed through to its point (tapers.ts). */
  tips?: Pt[]
  /** The picture's lines were drawn by hand (strokes.ts HAIR_DRAWN): no small mark is fitted as a polygon or a bar. */
  brushed?: boolean
  /** Flat art in palette mode, whose edges are placed between pixels. */
  clean: boolean
  /** And saved without loss. */
  exact: boolean
}

/**
 * The chains between the regions, each fitted once: their points read between pixels (`edgePoints`), junctions
 * moved (`moveJunctions`, `bridgeFeet`), each chain fitted, then any two that cross fitted again until they don't
 * (uncross.ts). Pauses through `regions` from 0.7, then through `fit`.
 */
export function* fitSteps({ rgba, w, h, o, labels, colors, comp, compLabel, compArea, gradientOf, faintPx, thin, tracks, tips, brushed, clean, exact }: FitInput): Generator<TraceStep, { chains: Chain[]; fits: Cubic[][] }> {
  const faintRegion = new Uint8Array(compLabel.length)
  if (faintPx) for (let i = 0; i < faintPx.length; i++) if (faintPx[i] && comp[i] !== VOID) faintRegion[comp[i]] = 1
  const chains = yield* within('regions', 0.7, findChains(comp, w, h))
  yield { stage: 'regions', done: 0.8 }
  // Sub-pixel edges read a blend of two flat colours, so not beside a gradient.
  let rgbOf: ((id: number) => Rgb) | null = clean ? (id: number) => hexToRgb(colors[compLabel[id]]) : null
  // Line art has one edge to read, ink against paper (which is no region at all), each at its usual brightness.
  const ink = o.mode === 'binary' && !o.pixels
  if (ink) {
    const [dark, light] = inkLevels(rgba, labels)
    rgbOf = (id: number) => (id === VOID ? [light, light, light] : [dark, dark, dark])
  }
  // A region about a pixel wide (a rim drawn at a slant) has its two edges that far apart, as a thin line's. (Saved
  // without loss, its edges are the pixel grid's and the usual fit keeps them apart.)
  const slim = exact ? new Uint8Array(compArea.length) : slimRegions(comp, w, h, compArea)
  const band = new Set<number>()
  const slimEdge = (c: Chain) => (c.left !== VOID && slim[c.left] === 1) || (c.right !== VOID && slim[c.right] === 1)
  const flatSides = (c: Chain) =>
    !gradientOf.has(compLabel[c.left]) && !gradientOf.has(compLabel[c.right]) && !(c.left !== VOID && faintRegion[c.left]) && !(c.right !== VOID && faintRegion[c.right])
  const read: (ReturnType<typeof edgePoints> | undefined)[] = []
  // A region that is one thin line's middle pixels and nothing else has the line's own edges, its width apart
  // (ridges.ts): the loop round it whole, or each of its edges set onto the line's where another shape meets it.
  const thinOf = thinRegions(thin, comp, compArea)
  if (clean && !exact && !o.pixels && o.mode !== 'binary' && !brushed) barRegions(chains, comp, w, compArea, Math.max(1, o.scale ?? 1), thinOf, rgbOf ? { at: (p) => colorAt(rgba, w, h, p), of: rgbOf } : undefined)
  const thinLoop = new Map<number, Cubic[]>()
  // How many chains bound each thin line's region: one closed chain is its whole outline.
  const edgesOf = new Map<ThinLine, number>()
  if (thinOf.size)
    for (const c of chains) {
      const line = thinEdge(c, thinOf)
      if (line) edgesOf.set(line, (edgesOf.get(line) ?? 0) + 1)
    }
  const under = tracks?.length ? underStrokes(tracks, w, h) : null
  // The rules for flat art a JPEG blurred (points, crests, small polygons read more freely): not Line art's one
  // edge, a photo's shades or pixel art, whose `exact` is never set.
  const lossy = clean && !exact && !ink && !o.pixels
  // A brush dash is no bar and a painted dot no polygon: in a picture drawn by hand, small marks stay curves.
  const hand = brushed ? { polygons: false } : {}
  // Whether a chain ends by pixels joinTapers followed (the clean-up can carry the taper on a pixel or two): a
  // taper run out to nothing where three colors meet.
  const onTip = (p: Pt) => !!tips?.some((t) => Math.abs(t.x - p.x) <= TIP_BY && Math.abs(t.y - p.y) <= TIP_BY)
  const tapers = (c: Chain) => !!tips?.length && !c.closed && (onTip(c.pts[0]) || onTip(c.pts[c.pts.length - 1]))
  for (let k = 0; k < chains.length; k++) {
    if (k % FIT_STEP === 0) yield { stage: 'regions', done: 0.8 + (0.1 * k) / chains.length }
    const c = chains[k]
    const line = thinOf.size ? thinEdge(c, thinOf) : undefined
    if (line) {
      const loop = c.closed && edgesOf.get(line) === 1 ? thinOutline(line, o) : []
      if (loop.length) thinLoop.set(k, loop)
      read.push(loop.length ? undefined : c.pts.map((p, j) => (!c.closed && (j === 0 || j === c.pts.length - 1) ? p : ontoThin(line, p))))
      continue
    }
    // An edge that runs under a hairline's stroke lies on the stroke's middle: read from the pixels it would be
    // read off the line's own dark or light pixels, to one side of it, and show beside the stroke.
    const onto = under?.(c)
    if (onto) {
      read.push(onto)
      continue
    }
    const edge = !o.pixels && rgbOf && flatSides(c) ? edgePoints(c, comp, w, rgba, rgbOf, ink ? 'ink' : exact ? 'exact' : 'lossy') : undefined
    // Along a line the labels draw a pixel or two wide, both its edges from one middle and width (bands.ts).
    // A taper followed to where it runs out narrows to nothing: one width along it would end it blunt, a stub across.
    const along = clean && !exact && !ink && !o.pixels && rgbOf && flatSides(c) && !tapers(c) ? bandPoints(c, comp, w, h, rgba, rgbOf, edge) : null
    if (along) band.add(k)
    read.push(along ? along.pts : edge)
  }
  yield { stage: 'regions', done: 0.9 }
  // Line art's ink has no junctions: its outlines are loops.
  const moved = !o.pixels && !ink ? moveJunctions(chains, read, w, h) : read
  yield { stage: 'regions', done: 0.95 }
  // A JPEG's three-color blend where a stroke lands on a shape says little: the shape's outline carries on through.
  const { placed, coarse } = clean && !exact && !o.pixels ? bridgeFeet(chains, moved, read, w, h) : { placed: moved, coarse: new Set<number>() }
  // A pill has no corners: the junctions on its outline go onto its round ends, with every chain that ends there,
  // and its own edges follow.
  {
    const on = new Map<number, Pt>()
    const pills: [number, ThinLine][] = []
    chains.forEach((c, k) => {
      const line = thinOf.size ? thinEdge(c, thinOf) : undefined
      if (!line?.round || c.closed) return
      pills.push([k, line])
      const pts = placed[k] ?? c.pts
      if (!on.has(c.from)) on.set(c.from, ontoThin(line, pts[0]))
      if (!on.has(c.to)) on.set(c.to, ontoThin(line, pts[pts.length - 1]))
    })
    if (on.size) {
      chains.forEach((c, k) => {
        if (c.closed || c.pts.length < 2) return
        const from = on.get(c.from)
        const to = on.get(c.to)
        if (!from && !to) return
        const out = [...(placed[k] ?? c.pts)]
        if (from) out[0] = from
        if (to) out[out.length - 1] = to
        placed[k] = out
      })
      for (const [k, line] of pills) placed[k] = placed[k]!.map((p, j, all) => (j === 0 || j === all.length - 1 ? p : ontoThin(line, p)))
    }
  }
  /**
   * Chain k fitted. Points read from a JPEG are closer to the edge than the pixel grid was, and a curve allowed a
   * whole pixel off them gave that back (a disc traced 0.8 px small at its nodes), so those chains are fitted more
   * closely; a line's two edges closer still, since a stroke a few pixels wide shows every quarter pixel.
   */
  const fitOf = (k: number): Cubic[] => {
    const c = chains[k]
    const fine = placed[k]
    const loop = thinLoop.get(k)
    if (loop) return turned(loop, c.pts)
    if (o.pixels || alongFrame(c, w, h)) return staircase(c.pts, c.closed)
    if (thinOf.size && thinEdge(c, thinOf)) return fitChain(c.pts, c.closed, { ...o, ...hand, tolerance: Math.min(o.tolerance, THIN_FIT), shapes: false }, fine)
    if (slimEdge(c)) return fitChain(coarse.has(k) ? fine! : c.pts, c.closed, { ...o, ...hand, tolerance: Math.min(o.tolerance, THIN_FIT), shapes: false }, coarse.has(k) ? undefined : fine)
    if (band.has(k)) return fitChain(c.pts, c.closed, { ...o, ...hand, tolerance: Math.min(o.tolerance, BAND_FIT), shapes: false, lossy: true, tips }, fine)
    const fitted = fitChain(coarse.has(k) ? fine! : c.pts, c.closed, read[k] && !exact ? { ...o, ...hand, tolerance: o.tolerance * (ink ? INK_FIT : LOSSY_FIT), lossy, tips } : { ...o, ...hand, lossy, tips }, coarse.has(k) ? undefined : fine)
    // A small mark is drawn from its pixels where its outline says too little of it.
    const mark = c.closed && rgbOf && !ink && !brushed && o.cornerAngle < 180 && flatSides(c) ? drawnMark(c, fitted, comp, w, h, rgba, rgbOf, { lossy, exact: !!o.shapes, cornerAngle: o.cornerAngle, scale: o.scale }) : null
    return mark ? turned(mark, c.pts) : fitted
  }
  const fits: Cubic[][] = []
  for (let k = 0; k < chains.length; k++) {
    if (k % FIT_STEP === 0) yield { stage: 'fit', done: (0.9 * k) / chains.length }
    fits.push(fitOf(k))
  }
  // Two chains fitted apart can cross where they run a pixel or less apart (#375): each that crosses is fitted
  // again there, more closely each round, then drawn as its pixels there; one that still crosses after that, as
  // its pixels all along (in rounds too, as that can cross a neighbor's curve). Pixel art and the image's edge
  // are their pixels already. Line art's ink is left: its loops lie on paper, which is no shape, and closing in
  // on every touch of them cost the lemon 60% more nodes and some of its fine lines.
  if (!ink && !o.pixels) {
    const grid = new Crossings(w, h)
    for (let k = 0; k < chains.length; k++) {
      if (k % GRID_STEP === 0) yield { stage: 'fit', done: 0.9 }
      grid.set(k, fits[k])
    }
    // The chains that end at each junction, and at which end (0 its start, 1 its end).
    const atJunction = new Map<number, number[]>()
    const meet = (id: number, k: number, end: number) => {
      const list = atJunction.get(id)
      if (list) list.push(k, end)
      else atJunction.set(id, [k, end])
    }
    chains.forEach((c, k) => {
      if (c.closed) return
      meet(c.from, k, 0)
      meet(c.to, k, 1)
    })
    // Junctions put back on their pixel corners. A chain drawn as its pixels runs on the pixel grid, where no two
    // cross; a junction moved off it (moveJunctions, bridgeFeet) left the last step to a point among the chain's
    // own steps or on a neighbor's. So before a chain is drawn as its pixels its junctions go back, and every
    // chain that ends at one ends there again.
    const pinned = new Set<number>()
    const pinAt = (id: number, J: Pt, changed: Set<number>) => {
      if (pinned.has(id)) return
      pinned.add(id)
      const list = atJunction.get(id)!
      for (let i = 0; i < list.length; i += 2) {
        const k = list[i]
        const f = fits[k]
        if (!f.length) continue
        const q = list[i + 1] ? f[f.length - 1] : f[0]
        const at = list[i + 1] ? q[3] : q[0]
        const dx = J.x - at.x
        const dy = J.y - at.y
        if (!dx && !dy) continue
        const moved = [...f]
        if (list[i + 1]) moved[f.length - 1] = [q[0], q[1], { x: q[2].x + dx, y: q[2].y + dy }, J]
        else moved[0] = [J, { x: q[1].x + dx, y: q[1].y + dy }, q[2], q[3]]
        fits[k] = moved
        grid.set(k, moved)
        changed.add(k)
      }
    }
    const pin = (k: number, changed: Set<number>) => {
      const c = chains[k]
      if (c.closed) return
      pinAt(c.from, c.pts[0], changed)
      pinAt(c.to, c.pts[c.pts.length - 1], changed)
    }
    /** Chain k as its pixel outline, ending where its junctions are now. */
    const pixelsOf = (k: number): Cubic[] => {
      const c = chains[k]
      const f = fits[k]
      return c.closed || !f.length ? staircase(c.pts, c.closed) : staircase([f[0][0], ...c.pts.slice(1, -1), f[f.length - 1][3]], false)
    }
    /**
     * Chain k with its stretches near `near` (where it crossed another chain, see uncross.ts) fitted again: the
     * `closer`th time more closely, with no exact shape and no corner reaching past its pixels; from UNCROSS on, as
     * its pixels, which cross nothing. The rest of it stays as it was.
     */
    const refit = (k: number, closer: number, near: Pt[]): Cubic[] => {
      const c = chains[k]
      const fine = placed[k]
      const pixels = closer >= UNCROSS.length
      const thin = thinLoop.has(k) || (thinOf.size && thinEdge(c, thinOf)) || slimEdge(c)
      const tolerance = (thin ? Math.min(o.tolerance, THIN_FIT) : (band.has(k) ? Math.min(o.tolerance, BAND_FIT) : o.tolerance) * (band.has(k) ? 1 : read[k] && !exact ? LOSSY_FIT : 1)) * UNCROSS[Math.min(closer, UNCROSS.length - 1)]
      const opts: FitOptions = { ...o, ...hand, tolerance, shapes: false, maxRounding: 0, lossy }
      // The points it was fitted to where they are the chain's own, one for one (or replace it, bridged), ending
      // where its junctions are now.
      let pts = !pixels && fine && (coarse.has(k) || band.has(k) || fine.length === c.pts.length) ? fine : c.pts
      if (pts !== c.pts && !c.closed && (pinned.has(c.from) || pinned.has(c.to)))
        pts = [pinned.has(c.from) ? c.pts[0] : pts[0], ...pts.slice(1, -1), pinned.has(c.to) ? c.pts[c.pts.length - 1] : pts[pts.length - 1]]
      const redraw = (run: Pt[]) => (pixels ? staircase(run, false) : fitChain(run, false, opts))
      return splice(fits[k], c.closed, pts, near, UNCROSS_REACH, UNCROSS_WHOLE[Math.min(closer, UNCROSS_WHOLE.length - 1)], redraw) ?? (pixels ? pixelsOf(k) : fitChain(pts, c.closed, opts))
    }
    const closer = new Uint8Array(chains.length)
    const ROUNDS = UNCROSS.length + UNCROSS_PIXELS + UNCROSS_LAST
    let check: Set<number> | undefined
    for (let round = 0; round < ROUNDS; round++) {
      const done = 0.9 + (0.1 * round) / ROUNDS
      const crossed = yield* within('fit', done, crossingSteps(grid, check))
      check = new Set()
      let n = 0
      for (const [k, at] of crossed) {
        if (alongFrame(chains[k], w, h) || closer[k] > UNCROSS.length) continue
        if (++n % FIT_STEP === 0) yield { stage: 'fit', done }
        if (round < UNCROSS.length + UNCROSS_PIXELS) {
          closer[k] = Math.min(closer[k] + 1, UNCROSS.length)
          if (closer[k] === UNCROSS.length) pin(k, check)
          fits[k] = refit(k, closer[k], at)
        } else {
          closer[k] = UNCROSS.length + 1
          pin(k, check)
          fits[k] = pixelsOf(k)
        }
        grid.set(k, fits[k])
        check.add(k)
      }
      if (!check.size) break
    }
    // The last round's pins moved its neighbors' ends: any of them that cross now are drawn as their pixels,
    // ending where their junctions are, which moves nothing else.
    if (check?.size)
      for (const [k] of yield* within('fit', 1, crossingSteps(grid, check))) {
        if (alongFrame(chains[k], w, h)) continue
        fits[k] = pixelsOf(k)
        grid.set(k, fits[k])
      }
  }
  return { chains, fits }
}
