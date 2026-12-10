/**
 * Inlay, our shared-edge tracer: every preset, from logos to photos.
 * Like inlaid wood, every piece is cut to fit its neighbours exactly.
 *
 * VTracer traces every colour region on its own, so an edge between two
 * regions is traced twice. Fitting the two copies separately leaves hairline
 * gaps and slivers; leaving them to VTracer's spline fitter gives the wobbly
 * lines and rounded corners this replaces. Instead:
 *
 *  1. Label every pixel with a palette colour (or ink / paper for line art).
 *     Anti-aliased pixels, which sit between two colours, take the closest
 *     colour *among their neighbours*, so an edge between red and blue never
 *     grows a one-pixel purple sliver.
 *  2. Merge specks smaller than `speckle`² pixels into whatever surrounds them.
 *  3. Walk the cracks between differently labelled pixels. Where three or more
 *     regions meet (or two meet diagonally) is a junction; every boundary
 *     between two junctions is one chain, with one region on each side.
 *  4. Fit each chain once (src/lib/fit.ts): corners first, then straight lines
 *     where they fit and curves where they don't.
 *  5. Build each region's outline from its chains, reversing the ones it sees
 *     from the other side. Neighbours share the exact same fitted edge: no
 *     gaps. Each shape is written whole under the shapes painted on it (see
 *     `wholeBackground`), so a shape's edge with the one it sits on is drawn
 *     over that one's color, not over a seam; without that, the shapes tile,
 *     with no overlaps, which is what a cutter that cuts each piece wants.
 *
 * Regions are 4-connected, so two pixels touching only at a corner are
 * separate shapes, and each region is one <path> (its outline plus its holes,
 * wound oppositely so the default nonzero fill rule cuts the holes). With
 * `stacked`, a region keeps only its outline (and any holes onto
 * transparency), and paint order does the rest; for flat art, a region behind
 * another is also completed where it is hidden (layers.ts).
 */
import { fitChain, isFlat, line, pointAt, type Cubic, type FitOptions } from './fit'
import { crossingSteps, Crossings, splice } from './uncross'
import { hexToRgb, oklab, oklabInto, toHex, type Rgb } from './palette'
import { serializePath, type PathNode, type Pt, type Subpath } from './path'
import { complete, endDir, sample, SHARP, SMOOTH, startDir, straightEnd, turn } from './layers'
import { regionWidths, regionWidthSteps, skeletonStrokes } from './skeleton'
import { faintShadeSteps, shadingSteps, type Gradient } from './gradient'
import { closeGaps } from './gaps'
import { hypot2, hypot3 } from './hypot'
import { stage } from './stages'
import { findRoot, maxBy, minBy, pushAll } from './bulk'
import { EVERY, finish, rows, spans, within, type Pauses } from './pause'
import { ontoThin, thinLineSteps, thinOutline, type ThinLine } from './ridges'

export type InlayOptions = FitOptions & {
  /** Regions smaller than speckle × speckle pixels (times `scale`, up to 2, in flat art) are merged into their surroundings; in flat art, not one that stands out from them and is as long as that, or a dot a sixteenth of that area. */
  speckle: number
  /**
   * Pixel art: keep every pixel. No clean-up of single pixels, and no curve
   * fitting: each boundary is its exact pixel staircase, with straight runs
   * joined into single lines.
   */
  pixels?: boolean
  /**
   * Stacked shapes, for photos: each region is drawn whole, without the holes
   * other regions sit in, larger shapes first so smaller ones paint over them,
   * and reaching under every neighbour painted after it. So each shared edge
   * is drawn once, by the later shape over the earlier one's colour, and no
   * hairline seam shows where anti-aliased edges meet (on photos, 12% closer
   * to the photo than without, for about a third more path data). A hole with transparency anywhere inside it, however deep, is
   * kept, so transparency stays transparent. Default: cut out, which is what a
   * vinyl cutter or a screen printer wants.
   *
   * For flat art (not `photo`) it means layers instead: shapes in front-to-back
   * order, each whole. Which of two touching shapes is in front is read from
   * the junctions where their boundary ends, and a shape behind another is
   * completed under it (its circle, its corner, or a smooth continuation),
   * so a moon behind a bar is one disc. Holes that later shapes fill are
   * dropped, as for photos.
   */
  stacked?: boolean
  /**
   * Cut out (not `stacked`): shapes written whole under what is painted on
   * them. Each shape is painted on the neighbor it shares the most edge with
   * among those painted before it (larger outlines first), and is written as
   * its own region plus everything painted on it, without the holes those sit
   * in: the background is one shape under everything, a leaf runs on under
   * its veins. Two shapes are still either nested or side by side along one
   * shared edge, never partly overlapping, and the visible shapes tile as
   * before. An edge between a shape and the one it is painted on is drawn
   * once, over that one's solid color, where a thin shape cut out of its host
   * showed what lay beneath along both its anti-aliased edges. An edge between
   * two shapes side by side is written in both their paths and in those of
   * the shapes each is painted on, up to the one under both (many deep on
   * striped art). Holes onto transparency stay. Off: every shape is cut out
   * and tiles, which is what a cutter that cuts each piece separately wants.
   */
  wholeBackground?: boolean
  /**
   * Photos: specks join the colour they share the most edge with, of those
   * about as near their own as the nearest (see `SPECK_NEAR`), and slivers
   * are left alone. Clusters nearly the same colour that are blotched into
   * each other settle into one (see `PHOTO_CLOSE_PAIR`), and a line blotched with a chain of them takes one
   * colour end to end (see `settleLines`); not with `faint: false`. Flat art's clean-up (specks join the nearest colour, and
   * slivers of one ink's two shades fold together) keeps thin strokes whole,
   * but on photos it kept so many real regions that files grew by half.
   */
  photo?: boolean
  /**
   * Outline art: draw thin lines of ink as lines. A colour that is mostly
   * thin, long regions (outlines, small lettering) is traced down its middle
   * as round-capped strokes of the width measured from it, and the shapes
   * around each line grow to meet under it, so a line can be moved or
   * restyled without a gap opening. Palette mode only; ignored for photos
   * and pixel art.
   */
  strokes?: boolean
  /**
   * How many times the drawing was enlarged before tracing (an upscaled small
   * image, or a full-size trace of one usually traced smaller). In flat art
   * (palette mode, not photos) `speckle` and the clean-up's other sizes are in
   * the image's own pixels and grow with it (`sizesAt`), up to 2× (GROWN_MOST);
   * photos and line art, and anything enlarged further, keep them in the
   * pixels traced. The widths `strokes` takes as lines
   * (2.5–8 px) and the gaps `closeGaps` closes grow with it too; and whether
   * it was saved without loss is judged as before it was enlarged. Default 1.
   */
  scale?: number
  /**
   * Soft shading as gradients: neighbouring tints that are bands of one
   * smooth shade become one shape with a linear or radial gradient, when it
   * fits much better than a flat colour (gradient.ts). Palette mode only, not
   * pixel art. Off by default: a cutter or a plotter can't draw a gradient.
   */
  gradients?: boolean
  /**
   * Faint shading as one shape: neighbouring regions in close colours that
   * the image passes between without an edge (a barely-there gradient in a
   * background, banded by close tints) join, in their commonest colour.
   * Palette mode, not photos or pixel art. On by default; the presets turn it
   * off with your own palette, whose every colour you chose. Off, a photo's
   * close clusters are not settled into one either (see `photo`), a faint
   * stroke inside a flat shape stays part of the shape (see `faintStrokes`),
   * and a line too thin for the labels isn't looked for (ridges.ts).
   */
  faint?: boolean
  /**
   * Each shape in its own measured color: a flat shape whose shade lies clearly off the palette color it was given takes
   * a color of its own, shared with the shapes of that shade. Up to this many colors are added to the palette. Palette
   * mode, not photos or pixel art. 0 or unset: off. The presets set it when they picked the palette and found fewer
   * colors than `colors` allows.
   */
  shades?: number
  /** The image before it was smoothed for tracing (RGBA, the same size), when it was: faint shading is told from a pale fill by how softly the colours meet there. */
  given?: ArrayLike<number>
  /**
   * Painted lines (one entry per pixel, non-zero on a line), as `boostLines`
   * marks them. A region mostly on them is a drawn line, not one ink's two
   * shades, so it folds only into another piece of line: a dark outline
   * between two dark shapes is nearly their colour, and folding it in joined
   * them.
   */
  lines?: ArrayLike<number>
  /**
   * Join a line's ends across small breaks (up to 1.6 times the line's width,
   * and 5.5 px) before tracing (gaps.ts): line art's ink, and Outline art's
   * lines (`strokes`). Off by default: some gaps are drawn.
   */
  closeGaps?: boolean
} & (
    /**
     * `merge` folds colours together before any region is built, so the edge
     * between them disappears: { from: to }, traced hex to traced hex, chains
     * followed (a → b → c is a → c).
     */
    | { mode: 'palette'; palette: string[]; merge?: Record<string, string> }
    /**
     * Ink is darker than `threshold` (0–255). With 'auto', the threshold is
     * the image's own split between ink and paper (Otsu's), so coloured ink
     * works as well as black (a page with no clear ink, such as a blank
     * scan, falls back to 128). When null, each pixel is compared with its
     * neighbourhood instead, for photos of paper under uneven light.
     * Only ink is drawn.
     */
    | { mode: 'binary'; threshold: number | 'auto' | null }
  )

const VOID = -1 // outside the image, transparent pixels, and line art's paper

/**
 * One filled shape: path data (M/L/C/Z, absolute, nonzero fill) and its
 * colour. With `stroke` (a width in px), a line drawn in that colour instead,
 * with round caps and joins. With `gradient`, the shape is filled with it, and
 * `fill` is its average colour, for anything that can only draw flat colour.
 */
export type InlayPath = { d: string; fill: string; stroke?: number; gradient?: Gradient }
/** A trace: the drawing's size in pixels and its shapes, largest first (paint order). */
export type InlayResult = {
  width: number
  height: number
  paths: InlayPath[]
  /** Centerline only: the stroke width measured from the ink, in px (whatever `strokeWidth` asked for). */
  measuredWidth?: number
  /** Colour presets: true when the image was smoothed before tracing (`smoothShading`, asked for or because it measured noisy). */
  smoothed?: boolean
  /** Logo and Poster: true when the image measured softly shaded (`shadeLevel`), so gradient fills were turned on without being asked for. */
  shaded?: boolean
}

/**
 * A value made safe inside a double-quoted attribute. Colours come from the
 * caller's palette as given, so a stray quote mustn't end the attribute.
 */
export const attr = (v: string | number) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** The trace as an SVG document. */
export function toSvg(r: InlayResult): string {
  const defs: string[] = []
  // Ids are named after the drawing, so two traces inlined in one page don't paint with each other's gradients.
  const tag = r.paths.some((p) => p.gradient) ? fnv(r.paths.map((p) => p.d + (p.gradient ? JSON.stringify(p.gradient) : '')).join('|')) : ''
  const path = (p: InlayPath) => {
    if (p.stroke) return `<path d="${attr(p.d)}" fill="none" stroke="${attr(p.fill)}" stroke-width="${attr(p.stroke)}" stroke-linecap="round" stroke-linejoin="round"/>`
    if (!p.gradient) return `<path d="${attr(p.d)}" fill="${attr(p.fill)}"/>`
    const id = `g${tag}-${defs.length}`
    defs.push(gradientMarkup(p.gradient, id))
    // The flat colour after the url is the fallback for anything that can't draw the gradient.
    return `<path d="${attr(p.d)}" fill="url(#${id}) ${attr(p.fill)}"/>`
  }
  const body = r.paths.map(path).join('\n')
  const head = defs.length ? `<defs>\n${defs.join('\n')}\n</defs>\n` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${attr(r.width)}" height="${attr(r.height)}" viewBox="0 0 ${attr(r.width)} ${attr(r.height)}">\n${head}${body}\n</svg>\n`
}

const num = (v: number) => String(Math.round(v * 100) / 100)

/** A short hash (FNV-1a, base 36). */
function fnv(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}

/** A gradient element, in the drawing's pixels. */
function gradientMarkup(g: Gradient, id: string): string {
  const stops = g.stops.map((s) => `<stop offset="${num(s.offset * 100)}%" stop-color="${attr(s.color)}"/>`).join('')
  // An oval's squash keeps more digits than a coordinate: it multiplies them.
  const transform = g.transform ? ` gradientTransform="matrix(${g.transform.map((v) => String(Math.round(v * 1e5) / 1e5)).join(' ')})"` : ''
  return g.type === 'linear'
    ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${num(g.x1)}" y1="${num(g.y1)}" x2="${num(g.x2)}" y2="${num(g.y2)}"${transform}>${stops}</linearGradient>`
    : `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${num(g.cx)}" cy="${num(g.cy)}" r="${num(g.r)}"${transform}>${stops}</radialGradient>`
}

/** Trace to an SVG string; `trace` gives the shapes as data. */
export const traceInlay = (rgba: ArrayLike<number>, w: number, h: number, o: InlayOptions): string => toSvg(traceRaw(rgba, w, h, o))

/**
 * Trace RGBA pixels (`w` × `h`, 4 bytes a pixel, as from canvas getImageData)
 * into filled shapes that share their edges exactly.
 */
export function traceRaw(rgba: ArrayLike<number>, w: number, h: number, o: InlayOptions): InlayResult {
  return run(traceSteps(rgba, w, h, o))
}

/** What a trace is doing: take the blur out (only with `deblur`), pick the palette, label the pixels, clean up the labels, find the regions and their edges, fit the edges, build the shapes. */
export type TraceStage = 'deblur' | 'palette' | 'label' | 'clean' | 'regions' | 'fit' | 'shapes'
/** A point a trace can pause at: the stage, and how far through it (0 to 1). */
export type TraceStep = { stage: TraceStage; done: number }
/** Fitting, the longest stage, pauses after this many edges (and reading them, before). */
const FIT_STEP = 32
/** Chains entered in the grid of crossings between pauses. */
const GRID_STEP = 512
/** Building the shapes pauses after this many (a power of two minus one, for a mask). */
const SHAPE_STEP = 255

/** A trace's steps run straight through, as the synchronous `trace` does. */
export function run<T>(steps: Generator<TraceStep, T>): T {
  for (;;) {
    const r = steps.next()
    if (r.done) return r.value
  }
}

/** `traceRaw` as steps, pausing between stages (and every so many edges while fitting), so an async caller can report progress or stop. */
export function* traceSteps(rgba: ArrayLike<number>, w: number, h: number, o: InlayOptions): Generator<TraceStep, InlayResult> {
  yield { stage: 'label', done: 0 }
  const { labels, colors, drawn } = o.mode === 'palette' ? yield* within('label', 0, labelPalette(rgba, w, h, o.palette, !o.photo)) : labelBinary(rgba, w, h, o.threshold)
  // Edges placed between pixels, from their anti-aliasing, and not for photos. An image saved without loss
  // (judged before merged inks and lines relabel pixels) is read exactly; a JPEG more warily (see `edgePoints`).
  const clean = o.mode === 'palette' && !o.pixels && !o.photo
  const exact = clean && lossless(rgba, labels, w, h, colors, o.scale)
  // The label each merged pixel had, for `ownShades` and the thin lines.
  let mergedFrom: Int32Array | null = null
  if (o.mode === 'palette' && o.merge) {
    const was = Int32Array.from(labels)
    mergeLabels(labels, colors, o.merge)
    for (let i = 0; i < was.length; i++) if (was[i] === labels[i]) was[i] = -1
    if (was.some((l) => l >= 0)) mergedFrom = was
  }
  stage('label', labels, colors)
  if (o.mode === 'palette' && !o.pixels) {
    // Photos: only clusters closer still, and regions more blotched (see PHOTO_CLOSE_PAIR).
    // Not your own palette (`faint: false`): its every colour was chosen, where a cluster is only a mean.
    if (o.photo) {
      if (o.faint !== false) {
        yield* within('label', 0.4, settleLines(labels, rgba, w, h, colors, o.lines))
        yield* within('label', 0.6, settleClosePairs(labels, rgba, w, h, colors, o.lines, PHOTO_CLOSE_PAIR, PHOTO_INTERLEAVED))
      }
    }
    else yield* within('label', 0.4, settleClosePairs(labels, rgba, w, h, colors, o.lines))
    // A stem drawn in a shade between two of the palette's takes one of them, end to end.
    if (!o.photo) yield* within('label', 0.7, settleStems(labels, rgba, w, h, colors, o.lines))
    yield { stage: 'label', done: 0.9 }
    // A JPEG's blends between two fills, labelled as a third colour: each pixel to the side it is as bright as.
    if (clean && !exact) yield* within('label', 0.9, splitFringes(labels, rgba, w, h, colors, drawn, o.lines))
  }
  stage('settle', labels, colors)
  yield { stage: 'clean', done: 0 }
  const photo = o.mode === 'palette' && !!o.photo
  const allLabs = o.mode === 'palette' ? colors.map((c, l) => (c && drawn[l] ? oklab(hexToRgb(c)) : null)) : undefined
  const labs = photo ? undefined : allLabs
  // The clean-up's sizes, grown with the enlargement, and the speck size asked for (in the source's pixels) with them.
  // Flat art only. Photos (Poster) keep a spot by its size, and line art's ink has no gate for a mark that stands out
  // (`standsOut`): grown 2×, the card's Poster lost 31 of 336 features and the benchmark's lemon line art 0.24 points.
  // And only up to GROWN_MOST: see there.
  const sizes = sizesAt(photo || o.mode === 'binary' || (o.scale ?? 1) > GROWN_MOST ? 1 : o.scale)
  const speck = Math.round(Math.max(0, o.speckle) * sizes.k) ** 2
  // A small mark that stands out from what is around it is kept (see `standsOut`). Photos too: Poster's card kept
  // 15 more of 672 features, and its photos came 0.02 closer for 0.7% more bytes (`score:photos`).
  const marks: Marks | undefined = o.mode === 'palette' && !o.pixels ? { rgba, least: exact ? STAND_OUT : STAND_OUT_LOSSY, sizes, labs: allLabs!, at: { stamp: null, n: 0 } } : undefined
  // A line labelled as dashes is joined up first, so it isn't cleaned away dash by dash. Not in a JPEG, whose
  // corner blends are as much its noise as a line's: there it cost the benchmark's badge 0.04 points.
  if (marks && exact) joinDashes(labels, w, h, rgba, colors.map((c, l) => (c && drawn[l] ? hexToRgb(c) : null)), sizes)
  // A lone pixel in pixel art is deliberate, not a stray.
  if (!o.pixels) despur(labels, w, h, marks, labs)
  stage('despur', labels, colors)
  yield { stage: 'clean', done: 0.1 }
  // Not photos: there it traded 2% less error for 5% more size (score:photos).
  if (!o.pixels && !(o.mode === 'palette' && o.photo)) joinDiagonals(labels, w, h, rgba, drawn)
  yield { stage: 'clean', done: 0.2 }
  if (photo && allLabs) yield* within('clean', 0.2, keepGlints(labels, w, h, speck, allLabs, sizes))
  yield* within('clean', 0.3, mergeSpeckSteps(labels, w, h, speck, allLabs, photo, marks, sizes))
  stage('specks', labels, colors)
  // Joins can close off a pocket of paper too small to keep: specks again after.
  if (o.mode === 'binary' && o.closeGaps && closeInkGaps(labels, w, h, o.scale)) yield* within('clean', 0.5, mergeSpeckSteps(labels, w, h, speck, undefined, false, undefined, sizes))
  yield { stage: 'clean', done: 0.6 }
  if (labs && !o.pixels) yield* within('clean', 0.6, mergeSlivers(labels, w, h, labs, o.lines, marks, sizes))
  stage('slivers', labels, colors)
  yield { stage: 'clean', done: 0.8 }
  // A piece given the wrong one of two colours joins the region beside it that is the same shade.
  if (clean) joinSameShade(labels, rgba, w, h, colors, drawn)
  yield { stage: 'clean', done: 0.9 }
  // A JPEG's edge pixel that clean-up left on the wrong side: to the fill it is as bright as.
  if (clean && !exact) settleEdges(labels, rgba, w, h, colors, drawn, o.lines)
  stage('cleaned', labels, colors)
  yield { stage: 'clean', done: 0.95 }
  const lines = o.mode === 'palette' && o.strokes && labs && !o.pixels ? strokesOf(rgba, labels, w, h, colors, labs, drawn, o) : []

  yield { stage: 'regions', done: 0 }
  // Final regions: 4-connected components of drawn labels. Everything else is VOID.
  let { comp, compLabel, compArea } = components(labels, w, h, (l) => drawn[l])
  // Soft shading: each run of bands that one gradient draws becomes one region, with a label of its own.
  const gradientOf = new Map<number, Gradient>()
  if (o.gradients && o.mode === 'palette' && !o.pixels) {
    const found = yield* within('regions', 0.1, shadingSteps(rgba, w, h, comp, compLabel.length, (id) => hexToRgb(colors[compLabel[id]])))
    if (found.length) {
      const relabel = new Int32Array(compLabel.length).fill(-1)
      for (const s of found) {
        const l = colors.length
        colors.push(s.mean)
        drawn.push(true)
        gradientOf.set(l, s.gradient)
        for (const id of s.comps) relabel[id] = l
      }
      for (let i = 0; i < labels.length; i++) if (comp[i] !== VOID && relabel[comp[i]] >= 0) labels[i] = relabel[comp[i]]
      ;({ comp, compLabel, compArea } = components(labels, w, h, (l) => drawn[l]))
    }
  }
  yield { stage: 'regions', done: 0.4 }
  // Faint shading (a barely-there gradient in a background, banded by close tints) as one flat colour.
  // Its regions' pixels, so sub-pixel edges (which read a blend of two flat colours) skip them too.
  let faintPx: Uint8Array | null = null
  if (o.mode === 'palette' && !o.pixels && !o.photo && o.faint !== false) {
    const rgbs = colors.map((c, l) => (c && drawn[l] && !gradientOf.has(l) ? hexToRgb(c) : null))
    const into = yield* within('regions', 0.4, faintShadeSteps(o.given ?? rgba, w, h, comp, compLabel.length, (id) => compLabel[id], rgbs, (id) => compArea[id], (id) => gradientOf.has(compLabel[id])))
    if (into.some((l) => l >= 0)) {
      faintPx = new Uint8Array(labels.length)
      for (let i = 0; i < labels.length; i++)
        if (comp[i] !== VOID && into[comp[i]] >= 0) {
          labels[i] = into[comp[i]]
          faintPx[i] = 1
        }
      ;({ comp, compLabel, compArea } = components(labels, w, h, (l) => drawn[l]))
    }
  }
  yield { stage: 'regions', done: 0.5 }
  // A faint stroke inside a flat shape (a vein's far end), which the labels gave to the shape (see `faintStrokes`).
  // Not where lines are drawn as strokes: there the fills run on under them.
  if (clean && !exact && !o.strokes && o.faint !== false && (yield* within('regions', 0.5, faintStrokeSteps(labels, rgba, w, h, colors, drawn, (l) => gradientOf.has(l), faintPx)))) {
    yield { stage: 'regions', done: 0.55 }
    ;({ comp, compLabel, compArea } = components(labels, w, h, (l) => drawn[l]))
  }
  // Thin lines the labels miss (ridges.ts), read from the image as it was given: smoothing takes them out first.
  // After the faint strokes, which a line found first would carry on into the pixels beside a shape's edge.
  // Not in an image enlarged past THIN_MOST: see there.
  let thin: ThinLine[] = []
  if (clean && !o.strokes && o.faint !== false && (o.scale ?? 1) <= THIN_MOST) {
    const before = mergedFrom && labels.slice()
    thin = yield* within('regions', 0.55, thinLineSteps(labels, o.given ?? rgba, w, h, colors, drawn, { exact: exact && !o.given, scale: o.scale, skip: (l) => gradientOf.has(l), faint: faintPx }))
    const found = thin.length > 0
    if (found && o.merge) {
      // Merged as you asked. A line drawn over pixels whose color you merged away is that color again, measured
      // anew: it stays merged. A line in a color you merged goes where that color went.
      if (mergedFrom && before)
        thin = thin.filter((line) => {
          let away = 0
          for (const i of line.pixels) if (mergedFrom[i] >= 0) away++
          if (away * 2 <= line.pixels.length) return true
          for (const i of line.pixels) labels[i] = before[i]
          return false
        })
      mergeLabels(labels, colors, o.merge)
    }
    if (found) ({ comp, compLabel, compArea } = components(labels, w, h, (l) => drawn[l]))
  }
  yield { stage: 'regions', done: 0.6 }
  // Each shape in its own measured color, where the palette's nearest is off (see `ownShades`).
  if (clean && o.shades) {
    const first = colors.length
    if (yield* within('regions', 0.6, ownShadeSteps(labels, rgba, w, h, colors, drawn, o.shades, (l) => gradientOf.has(l), faintPx, mergedFrom))) {
      // A merge you made of one of the new colors, which the palette did not have when merges were applied.
      if (o.merge) {
        const index = new Map<string, number>()
        colors.forEach((c, l) => c && drawn[l] && !gradientOf.has(l) && !index.has(c) && index.set(c, l))
        const remap = new Map<number, number>()
        for (let l = first; l < colors.length; l++) {
          const to = mergedInto(colors[l], l, o.merge, index)
          if (to !== l) remap.set(l, to)
        }
        if (remap.size) for (let i = 0; i < labels.length; i++) if (remap.has(labels[i])) labels[i] = remap.get(labels[i])!
      }
      ;({ comp, compLabel, compArea } = components(labels, w, h, (l) => drawn[l]))
    }
  }
  yield { stage: 'regions', done: 0.7 }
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
  const flatSides = (c: Chain) =>
    !gradientOf.has(compLabel[c.left]) && !gradientOf.has(compLabel[c.right]) && !(c.left !== VOID && faintRegion[c.left]) && !(c.right !== VOID && faintRegion[c.right])
  // Each chain is fitted once, then shared by every shape it bounds.
  const fitted: { chain: Chain; cubics: Cubic[]; back: Cubic[] }[] = []
  const chainsOf = new Map<number, number[]>()
  const read: (ReturnType<typeof edgePoints> | undefined)[] = []
  // A region that is one thin line's middle pixels and nothing else has the line's own edges, its width apart
  // (ridges.ts): the loop round it whole, or each of its edges set onto the line's where another shape meets it.
  const thinOf = thinRegions(thin, comp, compArea)
  const thinLoop = new Map<number, Cubic[]>()
  // How many chains bound each thin line's region: one closed chain is its whole outline.
  const edgesOf = new Map<ThinLine, number>()
  if (thinOf.size)
    for (const c of chains) {
      const line = thinEdge(c, thinOf)
      if (line) edgesOf.set(line, (edgesOf.get(line) ?? 0) + 1)
    }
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
    read.push(!o.pixels && rgbOf && flatSides(c) ? edgePoints(c, comp, w, rgba, rgbOf, ink ? 'ink' : exact ? 'exact' : 'lossy') : undefined)
  }
  yield { stage: 'regions', done: 0.9 }
  // Line art's ink has no junctions: its outlines are loops.
  const moved = !o.pixels && !ink ? moveJunctions(chains, read, w, h) : read
  yield { stage: 'regions', done: 0.95 }
  // A JPEG's three-color blend where a stroke lands on a shape says little: the shape's outline carries on through.
  const { placed, coarse } = clean && !exact && !o.pixels ? bridgeFeet(chains, moved, read, w, h) : { placed: moved, coarse: new Set<number>() }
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
    if (thinOf.size && thinEdge(c, thinOf)) return fitChain(c.pts, c.closed, { ...o, tolerance: Math.min(o.tolerance, THIN_FIT), shapes: false }, fine)
    return fitChain(coarse.has(k) ? fine! : c.pts, c.closed, read[k] && !exact ? { ...o, tolerance: o.tolerance * (ink ? INK_FIT : LOSSY_FIT) } : o, coarse.has(k) ? undefined : fine)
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
      const thin = thinLoop.has(k) || (thinOf.size && thinEdge(c, thinOf))
      const tolerance = (thin ? Math.min(o.tolerance, THIN_FIT) : o.tolerance * (read[k] && !exact ? LOSSY_FIT : 1)) * UNCROSS[Math.min(closer, UNCROSS.length - 1)]
      const opts: FitOptions = { ...o, tolerance, shapes: false, maxRounding: 0 }
      // The points it was fitted to where they are the chain's own, one for one (or replace it, bridged), ending
      // where its junctions are now.
      let pts = !pixels && fine && (coarse.has(k) || fine.length === c.pts.length) ? fine : c.pts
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
  for (let k = 0; k < chains.length; k++) {
    const c = chains[k]
    const cubics = fits[k]
    if (!cubics.length) continue
    const i = fitted.push({ chain: c, cubics, back: reverse(cubics) }) - 1
    for (const id of new Set([c.left, c.right]))
      if (id !== VOID) {
        const list = chainsOf.get(id)
        if (list) list.push(i)
        else chainsOf.set(id, [i])
      }
  }
  /** The outline of a set of regions: the chains with exactly one side in it, walked with the set on the left. */
  const outline = (inSet: (id: number) => boolean, ids: Iterable<number>) => {
    const seen = new Set<number>()
    const out: Oriented[] = []
    for (const id of ids)
      for (const i of chainsOf.get(id) ?? []) {
        if (seen.has(i)) continue
        seen.add(i)
        const { chain, cubics, back } = fitted[i]
        const l = chain.left !== VOID && inSet(chain.left)
        const r = chain.right !== VOID && inSet(chain.right)
        if (l !== r) out.push({ ...chain, cubics: l ? cubics : back, reversed: !l, i })
      }
    return assemble(out)
  }

  yield { stage: 'shapes', done: 0 }
  // Each shape's path is written as it is made, so its outline's points can go (#370): 89,000 shapes' points
  // were 400 MB of a 3200 px photo's trace as pixel art.
  const shapes: { d: string; fill: string; area: number; gradient?: Gradient }[] = []
  const paint = (id: number) => ({ fill: colors[compLabel[id]], ...(gradientOf.has(compLabel[id]) ? { gradient: gradientOf.get(compLabel[id]) } : {}) })
  /** Paint order by outline area, largest first, so containers come before what they contain. */
  const byArea = () => {
    const own = new Map<number, number>()
    for (const id of chainsOf.keys()) {
      const loops = outline((r) => r === id, [id])
      if (loops.length) own.set(id, maxBy(loops, (l) => Math.abs(l.area)))
    }
    const order = [...own.keys()].sort((a, b) => own.get(b)! - own.get(a)! || a - b)
    return { own, order, rank: new Map(order.map((id, i) => [id, i])) }
  }
  if (!o.stacked && o.wholeBackground) {
    // Nested: each shape is painted on one neighbor painted before it, the one it shares the most edge
    // with, and is written whole: its own region and everything painted on it, however deep, without
    // the holes those sit in. So the background is one shape under everything, and a leaf is whole
    // under its veins. Two written shapes are nested or meet along one shared edge, never partly
    // overlapping. An edge with the shape a shape is painted on is drawn once, over that one's solid
    // color: a thin shape cut out of its host showed whatever lay beneath along both its anti-aliased
    // edges (a 1 px vein half the color under the leaf). An edge between two shapes side by side is
    // written in both their paths and in every path between each and the shape under both, up to
    // 18 deep on striped art. Every hole left is onto a shape not painted on this one, or transparency.
    const { own, order, rank } = byArea()
    /** The shape painted before `before` that shares the most edge with these regions, or -1. */
    const hostOf = (set: Set<number>, before: number) => {
      const shared = new Map<number, number>()
      for (const id of set)
        for (const i of chainsOf.get(id)!) {
          const { left, right, pts } = fitted[i].chain
          if (set.has(left) === set.has(right)) continue
          const other = set.has(left) ? right : left
          if (other !== VOID && rank.has(other) && rank.get(other)! < before) shared.set(other, (shared.get(other) ?? 0) + crackLength(pts))
        }
      let host = -1
      for (const [other, length] of shared) if (host < 0 || length > shared.get(host)!) host = other
      return host
    }
    const onIt = new Map<number, number[]>(order.map((id) => [id, []]))
    const under = (id: number) => {
      const all = [id]
      // A loop, not push(...): a background can carry more shapes than a spread passes as arguments.
      for (let k = 0; k < all.length; k++) for (const on of onIt.get(all[k])!) all.push(on)
      return all
    }
    const roots: number[] = []
    for (const id of order) {
      const host = hostOf(new Set([id]), rank.get(id)!)
      if (host >= 0) onIt.get(host)!.push(id)
      else roots.push(id)
    }
    // A shape whose neighbors are all painted after it (a smaller outline round a larger region) is
    // painted, with everything on it, on what they lie on, rather than left in a hole of its own.
    for (const id of roots.reverse()) {
      const host = hostOf(new Set(under(id)), rank.get(id)!)
      if (host >= 0) onIt.get(host)!.push(id)
    }
    for (const id of order) {
      const set = new Set(under(id))
      shapes.push({ d: serializePath(outline((r) => set.has(r), set).map((l) => l.sub)), ...paint(id), area: own.get(id)! })
    }
  } else if (!o.stacked) {
    // Cut out: each shape is its own region, holes and all, and tiles with its neighbors.
    for (const id of chainsOf.keys()) {
      if ((shapes.length & SHAPE_STEP) === SHAPE_STEP) yield { stage: 'shapes', done: 0.5 }
      const loops = outline((r) => r === id, [id])
      if (loops.length) shapes.push({ d: serializePath(loops.map((l) => l.sub)), ...paint(id), area: compArea[id] })
    }
  } else if (o.mode === 'palette' && !o.photo && !o.pixels) {
    // Flat art stacked: in front-to-back order, each shape whole (see layers.ts).
    const loopsOf = new Map<number, Loop[]>()
    for (const id of chainsOf.keys()) {
      const loops = outline((r) => r === id, [id])
      if (loops.length) loopsOf.set(id, loops)
    }
    const layered = layerShapes(loopsOf, comp, w, h, voidSeeds(comp, w, h))
    layered.forEach(({ id, subs }, k) => shapes.push({ d: serializePath(subs), ...paint(id), area: layered.length - k }))
  } else {
    // Stacked: each shape also covers every neighbor painted after it, so each
    // shared edge is drawn once, by the later shape, over solid color. Two
    // shapes meeting over a third left a hairline of the third where their
    // anti-aliased edges met (on a photo, 11% of the error).
    const { own, order, rank } = byArea()
    // Transparency stays transparent: a hole is kept if any is inside it, however deep.
    const voids = voidSeeds(comp, w, h)
    for (const id of order) {
      if ((shapes.length & SHAPE_STEP) === SHAPE_STEP) yield { stage: 'shapes', done: 0.5 }
      const set = new Set([id])
      for (const i of chainsOf.get(id)!) {
        const { left, right } = fitted[i].chain
        const other = left === id ? right : left
        if (other !== VOID && rank.has(other) && rank.get(other)! > rank.get(id)!) set.add(other)
      }
      const loops = outline((r) => set.has(r), set)
      if (!loops.length) continue
      const outer = loops.reduce((a, b) => (Math.abs(b.area) > Math.abs(a.area) ? b : a))
      // A hole stays if transparency is inside it, or a shape painted earlier
      // (which this one would otherwise cover). Whatever else is inside is
      // painted later: anything enclosing a shape is larger, so earlier.
      const kept = loops.filter(
        (l) => l === outer || l.touchesVoid || [...l.across].some((r) => r !== VOID && rank.get(r)! < rank.get(id)!) || voids.some((p) => encloses(l.pts, p)),
      )
      shapes.push({ d: serializePath(kept.map((l) => l.sub)), ...paint(id), area: own.get(id)! })
    }
  }
  // Largest first: for stacked shapes that is containers before what they contain.
  shapes.sort((a, b) => b.area - a.area)
  // Lines on top, over the seams of the shapes that meet under them.
  return { width: w, height: h, paths: [...shapes.map((x) => ({ d: x.d, fill: x.fill, ...(x.gradient ? { gradient: x.gradient } : {}) })), ...lines] }
}

/**
 * Thin lines are looked for in an image enlarged up to this many times. The app enlarges a small image up to 8×, with
 * a blur of half the factor: from 256 px (4×) the pass still finds the hairlines the blur left (the card's Logo
 * 10 / 8 / 6 to 14 / 25 / 20), but from 128 px (8×) a line there is under a sixth of a source pixel, the blur's
 * tails between two marks read as one, and it joined separate marks with hairs for 3 features.
 */
const THIN_MOST = 4

/** The edges of a thin line that meets another shape are fitted this closely (px) at most: they are its width apart. */
const THIN_FIT = 0.3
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

/**
 * Flat art, stacked: each region whole, back to front. Which of two touching
 * regions is in front is voted at the ends of the boundary between them (the
 * one whose outline carries straight on is in front), and each run of a back
 * region's outline that a front one hides is replaced by its continuation
 * (layers.ts). Then, as for photos, a hole is dropped when the shapes in it
 * are all painted later and cover it, so a background is one whole shape.
 */
function layerShapes(loopsOf: Map<number, Loop[]>, comp: Int32Array, w: number, h: number, voids: Pt[]): { id: number; subs: Subpath[] }[] {
  // Each region's turn at each end of each of its chains.
  const turns = new Map<string, number>()
  const chains = new Map<number, Oriented>()
  for (const [id, loops] of loopsOf)
    for (const l of loops) {
      for (const c of l.chains) chains.set(c.i, c)
      const n = l.chains.length
      if (n < 2) continue
      for (let k = 0; k < n; k++) {
        const c = l.chains[k]
        const next = l.chains[(k + 1) % n]
        const u = endDir(c.cubics)
        const v = startDir(next.cubics)
        if (!u || !v) continue
        const at = c.reversed ? c.from : c.to
        const t = turn(u, v)
        turns.set(`${c.i}:${at}:${id}`, t)
        turns.set(`${next.i}:${at}:${id}`, t)
      }
    }
  // Votes for which side of each boundary is in front.
  const votes = new Map<string, number>()
  const vote = (a: number, b: number) => votes.set(`${a}>${b}`, (votes.get(`${a}>${b}`) ?? 0) + 1)
  for (const c of chains.values()) {
    if (c.closed || c.left === VOID || c.right === VOID) continue
    for (const at of [c.from, c.to]) {
      const tl = turns.get(`${c.i}:${at}:${c.left}`)
      const tr = turns.get(`${c.i}:${at}:${c.right}`)
      if (tl === undefined || tr === undefined) continue
      if (tl < SMOOTH && tr > SHARP) vote(c.left, c.right)
      else if (tr < SMOOTH && tl > SHARP) vote(c.right, c.left)
    }
  }
  const inFront = (a: number, b: number) => (votes.get(`${a}>${b}`) ?? 0) > 0 && !votes.get(`${b}>${a}`)

  // Paint order: back before front, and otherwise larger first (containers before their contents).
  const size = new Map([...loopsOf].map(([id, loops]) => [id, maxBy(loops, (l) => Math.abs(l.area))]))
  const ids = [...loopsOf.keys()].sort((a, b) => size.get(b)! - size.get(a)! || a - b)
  const behind = new Map<number, number[]>(ids.map((id) => [id, []]))
  const before = new Map<number, number>(ids.map((id) => [id, 0]))
  for (const key of votes.keys()) {
    const [a, b] = key.split('>').map(Number)
    if (!inFront(a, b) || !behind.has(a) || !behind.has(b)) continue
    behind.get(b)!.push(a)
    before.set(a, before.get(a)! + 1)
  }
  const order: number[] = []
  const done = new Set<number>()
  while (order.length < ids.length) {
    // The largest shape with nothing left behind it; on a cycle, the largest left.
    const next = ids.find((id) => !done.has(id) && before.get(id) === 0) ?? ids.find((id) => !done.has(id))!
    done.add(next)
    order.push(next)
    for (const a of behind.get(next)!) before.set(a, before.get(a)! - 1)
  }
  const rank = new Map(order.map((id, k) => [id, k]))

  // Is a point under one of these regions? A completion is only hidden by shapes painted after it.
  const under = (id: number, fronts: Set<number>) => {
    if ([...fronts].some((f) => rank.get(f)! < rank.get(id)!)) return null
    const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && fronts.has(comp[y * w + x])
    return {
      hidden: (p: Pt) => at(Math.floor(p.x), Math.floor(p.y)),
      // The share of the pixels inside a polygon that are under these regions.
      covered: (poly: Pt[]) => {
        let inside = 0
        let under = 0
        const y0 = Math.max(0, Math.floor(minBy(poly, (p) => p.y)))
        const y1 = Math.min(h - 1, Math.ceil(maxBy(poly, (p) => p.y)))
        for (let y = y0; y <= y1; y++) {
          const cy = y + 0.5
          const xs: number[] = []
          for (let i = 0; i < poly.length; i++) {
            const a = poly[i]
            const b = poly[(i + 1) % poly.length]
            if (a.y <= cy !== b.y <= cy) xs.push(a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x))
          }
          xs.sort((a, b) => a - b)
          for (let k = 0; k + 1 < xs.length; k += 2)
            for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(w - 1, Math.floor(xs[k + 1] - 0.5)); x++) {
              inside++
              if (at(x, y)) under++
            }
        }
        return inside ? under / inside : 1
      },
    }
  }

  // Which regions touch which, to find everything inside a hole.
  const touching = new Map<number, Set<number>>()
  for (const c of chains.values()) {
    if (c.left === VOID || c.right === VOID) continue
    for (const [a, b] of [[c.left, c.right], [c.right, c.left]]) {
      const set = touching.get(a)
      if (set) set.add(b)
      else touching.set(a, new Set([b]))
    }
  }
  // Whether a shape painted before `id` is anywhere inside its hole `l`, not
  // only along its edge: an eye's dark rim, painted after the white inside it,
  // has a pale sliver between them, and dropping the hole because the sliver
  // comes later painted the white over (a fish's eye traced as a black disc).
  const earlierInside = (l: Loop, id: number) => {
    const seen = new Set<number>([id])
    const queue = [...l.across].filter((r) => r !== VOID)
    for (const r of queue) seen.add(r)
    for (let k = 0; k < queue.length; k++) {
      const r = queue[k]
      if (rank.has(r) && rank.get(r)! < rank.get(id)!) return true
      for (const n of touching.get(r) ?? []) {
        if (seen.has(n)) continue
        seen.add(n)
        queue.push(n)
      }
    }
    return false
  }

  return order.map((id) => {
    const loops = loopsOf.get(id)!
    const outer = loops.reduce((a, b) => (Math.abs(b.area) > Math.abs(a.area) ? b : a))
    const kept = loops.filter((l) => l === outer || l.touchesVoid || earlierInside(l, id) || voids.some((p) => encloses(l.pts, p)))
    return { id, subs: kept.map((l) => (l === outer ? completeLoop(l, id, inFront, under) : l.sub)) }
  })
}

/** The share of what a completion adds that must be under the shapes in front. */
const COVERED = 0.95

/** A loop with each run of chains hidden by a region in front replaced by its continuation. */
function completeLoop(
  l: Loop,
  id: number,
  inFront: (a: number, b: number) => boolean,
  under: (id: number, fronts: Set<number>) => { hidden: (p: Pt) => boolean; covered: (poly: Pt[]) => number } | null,
): Subpath {
  const cs = l.chains
  const n = cs.length
  const hiddenAt = cs.map((c) => across(c) !== VOID && inFront(across(c), id))
  const start = hiddenAt.indexOf(false)
  if (start < 0 || !hiddenAt.some(Boolean)) return l.sub
  const visible = sample(cs.filter((_, k) => !hiddenAt[k]).flatMap((c) => c.cubics))
  const out: Cubic[] = []
  // Where a completion meets the visible outline (indices into out).
  const joins = new Set<number>()
  let changed = false
  for (let j = 0; j < n; ) {
    const k = (start + j) % n
    if (!hiddenAt[k]) {
      pushAll(out, cs[k].cubics)
      j++
      continue
    }
    // A run of hidden chains, from k to before the next visible one.
    let e = j
    while (e < n && hiddenAt[(start + e) % n]) e++
    const run = Array.from({ length: e - j }, (_, q) => cs[(start + j + q) % n])
    const prev = cs[(start + j - 1 + n) % n]
    const next = cs[(start + e) % n]
    const t0 = endDir(prev.cubics)
    const t1 = startDir(next.cubics)
    const p0 = run[0].cubics[0][0]
    const last = run[run.length - 1].cubics
    const p1 = last[last.length - 1][3]
    const front = under(id, new Set(run.map(across)))
    let fill = t0 && t1 && front ? complete(p0, t0, p1, t1, visible, straightEnd(prev.cubics, true), straightEnd(next.cubics, false), front.hidden) : null
    // What the completion adds must all be under the shapes in front too: not
    // another shape it would paint over, nor this one's own pixels.
    if (fill && front!.covered([...sample(fill), ...sample(run.flatMap((c) => c.cubics)).reverse()]) < COVERED) fill = null

    if (fill) {
      joins.add(out.length)
      pushAll(out, fill)
      joins.add(out.length)
      changed = true
    } else for (const c of run) pushAll(out, c.cubics)
    j = e
  }
  if (!changed) return l.sub
  // A side carried straight on under a shape in front is one line, not two.
  const merged: Cubic[] = []
  out.forEach((c, k) => {
    const last = merged[merged.length - 1]
    if (k > 0 && joins.has(k) && collinear(last, c)) merged[merged.length - 1] = line(last[0], c[3])
    else merged.push(c)
  })
  if (merged.length > 2 && joins.has(out.length) && collinear(merged[merged.length - 1], merged[0])) merged[0] = line(merged.pop()![0], merged[0][3])
  return toSubpath(merged)
}

/** Two flat cubics, end to start, along one line (within a degree). */
function collinear(a: Cubic, b: Cubic) {
  if (!isFlat(a) || !isFlat(b)) return false
  const u = { x: a[3].x - a[0].x, y: a[3].y - a[0].y }
  const v = { x: b[3].x - b[0].x, y: b[3].y - b[0].y }
  const lu = hypot2(u.x, u.y)
  const lv = hypot2(v.x, v.y)
  return lu > 0 && lv > 0 && (u.x * v.x + u.y * v.y) / (lu * lv) > Math.cos(Math.PI / 180)
}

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
function moveJunctions(chains: Chain[], read: (Pt[] | undefined)[], w: number, h: number): (Pt[] | undefined)[] {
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

/** How far into the ink's pixels, from the darkest, its own level is read. */
const INK_LEVEL = 0.1

/**
 * The brightness of line art's ink and of its paper. The paper's is the median
 * of its pixels. The ink's is nearer its darkest: in a stroke a few pixels wide
 * most ink pixels are part paper already, and their median made a 90% pixel
 * read as full ink.
 */
function inkLevels(rgba: ArrayLike<number>, labels: Int32Array): [number, number] {
  const counts = [new Uint32Array(256), new Uint32Array(256)]
  for (let i = 0; i < labels.length; i++)
    if (rgba[i * 4 + 3] >= 128) counts[labels[i] === 0 ? 0 : 1][Math.round(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2])]++
  const level = (of: Uint32Array, share: number) => {
    let total = 0
    for (const v of of) total += v
    let seen = 0
    for (let k = 0; k < 256; k++) if ((seen += of[k]) >= share * total && seen > 0) return k
    return 255
  }
  return [level(counts[0], INK_LEVEL), level(counts[1], 0.5)]
}

/** How much further (px) an edge's blend reaches for each time a drawing was enlarged past its own size (`lossless`). */
const ENLARGED_BLEND = 1.5
/** The share of solid pixels within SOLID of their colour, from which an image counts as saved without loss. */
const LOSSLESS = 0.99

/**
 * Whether an image looks saved without loss: the pixels inside each region
 * (all four neighbours the same colour) are its colour, within SOLID. In the
 * score's drawings saved as PNG, 99.99% are; as JPEG q72, 84–97%. JPEG
 * spreads the blend at an edge over a few pixels and adds noise to it, so
 * its edges are read another way (`edgePoints`, lossy).
 *
 * Decided as on the image before it was enlarged: a smooth enlargement
 * spreads an edge's blend over more pixels (ENLARGED_BLEND each way for each
 * time it was enlarged past the first), and a pixel a pixel in from an edge
 * was part blend. A clean drawing enlarged 2× counted 97.0% solid, and was read
 * as a JPEG; three pixels in, 99.3%. So inside is then the same colour that far.
 */
function lossless(rgba: ArrayLike<number>, labels: Int32Array, w: number, h: number, colors: string[], scale = 1) {
  const pal = colors.map((c) => (c ? hexToRgb(c) : null))
  const r = 1 + Math.ceil(ENLARGED_BLEND * Math.max(0, scale - 1))
  const same = (i: number, l: number, step: number) => {
    for (let k = 1; k <= r; k++) if (labels[i - k * step] !== l || labels[i + k * step] !== l) return false
    return true
  }
  let inside = 0
  let exact = 0
  for (let y = r; y < h - r; y++)
    for (let x = r; x < w - r; x++) {
      const i = y * w + x
      const l = labels[i]
      const c = pal[l]
      if (!c || !same(i, l, 1) || !same(i, l, w)) continue
      inside++
      if (Math.abs(rgba[i * 4] - c[0]) <= SOLID && Math.abs(rgba[i * 4 + 1] - c[1]) <= SOLID && Math.abs(rgba[i * 4 + 2] - c[2]) <= SOLID) exact++
    }
  return inside > 0 && exact >= LOSSLESS * inside
}

/** How far (px) an edge point may move off its pixel crack… */
const SUBPIXEL = 0.35
/** …and in a lossy image, whose blend is spread over a few pixels and read from that many each side of the crack. */
const LOSSY_SUBPIXEL = 0.5
const LOSSY_REACH = 3
/** There a pixel within this much (per channel) of its colour is solid: JPEG's noise is well past `SOLID`. */
const LOSSY_SOLID = 48
/** The share of the fitting tolerance that chains placed from a lossy image's blends are fitted to… */
const LOSSY_FIT = 0.7
/** …and the edges of line art's ink. */
const INK_FIT = 0.5
/** Runs of cracks at least this long either side of a turn make it a corner. */
const CORNER_RUN = 3
/** A pixel within this much (per channel, 0–255) of its colour is solid. */
const SOLID = 3
/** Two colours closer than this (RGB) are too alike to place an edge between by blending. */
const SUBPIXEL_CONTRAST = 48

/**
 * A chain's points at sub-pixel precision: each pixel corner along it, moved
 * across to where the anti-aliasing puts the edge. A pixel between
 * colours A and B is a blend, a share α of A; with A's pixel and B's pixel
 * either side of the crack, the edge is α_A + α_B − 1 px from the crack, into
 * B (Open Vectorizer's reading of anti-aliasing as coverage). The ends stay on
 * their junctions, so neighbours still share them.
 */
function edgePoints(c: Chain, comp: Int32Array, w: number, rgba: ArrayLike<number>, rgbOf: (id: number) => Rgb, reading: 'exact' | 'lossy' | 'ink' = 'exact'): Pt[] | undefined {
  const lossy = reading === 'lossy'
  // Line art's paper is no region: its ink has paper on one side, and the image's edge is no edge to read.
  if (reading === 'ink' ? (c.left === VOID) === (c.right === VOID) : c.left === VOID || c.right === VOID) return undefined
  const A = rgbOf(c.left)
  const B = rgbOf(c.right)
  const d: Rgb = [B[0] - A[0], B[1] - A[1], B[2] - A[2]]
  const len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
  if (len2 < SUBPIXEL_CONTRAST * SUBPIXEL_CONTRAST) return undefined
  const dLum = 0.299 * d[0] + 0.587 * d[1] + 0.114 * d[2]
  // A JPEG keeps colour at half resolution, so its blends are read from brightness or not at all.
  if (lossy && Math.abs(dLum) < SUBPIXEL_CONTRAST) return undefined
  const tol = lossy ? LOSSY_SOLID : SOLID
  const cap = lossy ? LOSSY_SUBPIXEL : SUBPIXEL
  // A's share of a pixel, or null if its colour isn't on the way from A to B.
  const share = (x: number, y: number, id: number) => {
    const i = y * w + x
    if (x < 0 || x >= w || comp[i] !== id) return null
    // Paper only where there is a pixel to read: not past the image's edge, nor where it is see-through.
    if (id === VOID && !(rgba[i * 4 + 3] >= 128)) return null
    const p = [rgba[i * 4] - A[0], rgba[i * 4 + 1] - A[1], rgba[i * 4 + 2] - A[2]]
    let t = (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / len2
    const off = hypot3(p[0] - t * d[0], p[1] - t * d[1], p[2] - t * d[2])
    // Ink of any color is read by its brightness alone.
    if (reading !== 'ink' && off > Math.sqrt(len2) / 4) return null
    // JPEG keeps colour at half resolution and brightness at full: where the
    // two differ in brightness, read the blend from that alone.
    if (Math.abs(dLum) >= SUBPIXEL_CONTRAST) t = (0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]) / dLum
    return 1 - Math.min(1, Math.max(0, t))
  }
  // Every unit crack, as its start vertex, its normal (towards the right-hand
  // region, y down) and how far the edge sits off it along that normal.
  const pts = c.pts
  const cracks: { x: number; y: number; nx: number; ny: number; e: number; run: number }[] = []
  let good = 0
  const m = c.closed ? pts.length : pts.length - 1
  for (let k = 0; k < m; k++) {
    const a = pts[k]
    const b = pts[(k + 1) % pts.length]
    const L = Math.abs(b.x - a.x) + Math.abs(b.y - a.y)
    const dx = Math.sign(b.x - a.x)
    const dy = Math.sign(b.y - a.y)
    const nx = -dy
    const ny = dx
    for (let s = 0; s < L; s++) {
      const mx = a.x + dx * (s + 0.5)
      const my = a.y + dy * (s + 0.5)
      const l = share(Math.floor(mx - nx / 2), Math.floor(my - ny / 2), c.left)
      const r = share(Math.floor(mx + nx / 2), Math.floor(my + ny / 2), c.right)
      // Only where the next two pixels in on each side are solidly its colour.
      // Across a line a few pixels wide neither side is (JPEG lightens its
      // ink), and moving both its edges, and its pixel corners at each end,
      // tapered it and broke it.
      const solid = (depth: number, id: number, C: Rgb) => {
        const x = Math.floor(mx + (nx * depth) / 2)
        const y = Math.floor(my + (ny * depth) / 2)
        if (x < 0 || y < 0 || x >= w || y >= comp.length / w) return false
        const i = (y * w + x) * 4
        return comp[i / 4] === id && Math.abs(rgba[i] - C[0]) <= tol && Math.abs(rgba[i + 1] - C[1]) <= tol && Math.abs(rgba[i + 2] - C[2]) <= tol
      }
      // A line is too thin to have solid pixels two and three in, and its ink is never one flat level.
      let ok = l !== null && r !== null && (reading === 'ink' || (solid(-3, c.left, A) && solid(3, c.right, B) && solid(-5, c.left, A) && solid(5, c.right, B)))
      let e = ok ? l! + r! - 1 : NaN
      if (ok && reading === 'ink') {
        // A line one pixel wide has that pixel on both its edges: each takes half of what the pixel lacks,
        // or the two between them took it twice and drew a hairline at a third of its width.
        const inkLeft = c.left !== VOID
        const bx = Math.floor(mx + (inkLeft ? -1 : 1) * nx * 1.5)
        const by = Math.floor(my + (inkLeft ? -1 : 1) * ny * 1.5)
        const deep = bx >= 0 && bx < w && by >= 0 && by < comp.length / w && comp[by * w + bx] === (inkLeft ? c.left : c.right)
        if (!deep) e = inkLeft ? (1 + l!) / 2 + r! - 1 : l! + r! / 2 - 1
      }
      if (ok && lossy) {
        // JPEG spreads the blend over a few pixels (a disc's edge 0.6 px into a pixel read as 0.2 there, and
        // the rest in the two pixels beyond): A's share of all of them, less the half that is A's side.
        let sum = 0
        for (let depth = 1; depth <= LOSSY_REACH && ok; depth++) {
          const a = share(Math.floor(mx - (nx * (2 * depth - 1)) / 2), Math.floor(my - (ny * (2 * depth - 1)) / 2), c.left)
          const b = share(Math.floor(mx + (nx * (2 * depth - 1)) / 2), Math.floor(my + (ny * (2 * depth - 1)) / 2), c.right)
          if (a === null || b === null) ok = false
          else sum += a + b
        }
        e = ok ? sum - LOSSY_REACH : NaN
      }
      if (ok) good++
      cracks.push({ x: mx, y: my, nx, ny, e: ok ? Math.max(-cap, Math.min(cap, e)) : NaN, run: L })
    }
    // Near a corner the pixels in are the other side's, so no crack there is
    // measured: it takes the nearest measured offset along its own straight
    // run, and the run reaches the corner where it would. Left on the pixel
    // grid, it bent the run's end by a third of a pixel and rounded the corner.
    const run = cracks.slice(cracks.length - L)
    const measured = run.map((q) => q.e)
    run.forEach((q, s) => {
      if (!Number.isNaN(q.e)) return
      let best = NaN
      for (let step = 1; step < L && Number.isNaN(best); step++) best = [measured[s - step], measured[s + step]].find((e) => e !== undefined && !Number.isNaN(e)) ?? NaN
      q.e = Number.isNaN(best) ? 0 : best
    })
  }
  // Mostly a thin line, or blended where it shouldn't be: leave it on its pixel corners.
  if (good < cracks.length / 2) return undefined
  // The midpoint of each crack, moved; and each pixel corner between two long
  // runs (a real corner, not a step of a slanted edge), moved by both its
  // cracks' offsets, to where the two moved runs meet. Without them the
  // square ends of a bar fitted as round.
  const out: Pt[] = c.closed ? [] : [pts[0]]
  const n = cracks.length
  cracks.forEach((q, k) => {
    const p = cracks[(k - 1 + n) % n]
    if ((c.closed || k > 0) && (p.nx !== q.nx || p.ny !== q.ny) && p.run >= CORNER_RUN && q.run >= CORNER_RUN)
      out.push({ x: q.x - q.ny / 2 + p.nx * p.e + q.nx * q.e, y: q.y + q.nx / 2 + p.ny * p.e + q.ny * q.e })
    out.push({ x: q.x + q.nx * q.e, y: q.y + q.ny * q.e })
  })
  if (!c.closed) out.push(pts[pts.length - 1])
  return out
}

/**
 * A chain as its exact pixel boundary: a line between each pair of turns.
 * The points are pixel corners about a pixel apart, so a run of them in one
 * direction is one straight edge. A closed loop starts at a turn, so its seam
 * isn't a node in the middle of an edge.
 */
export function staircase(pts: Pt[], closed: boolean): Cubic[] {
  const n = pts.length
  if (n < 2) return []
  const dir = (a: Pt, b: Pt) => `${Math.sign(b.x - a.x)},${Math.sign(b.y - a.y)}`
  const isTurn = (i: number) => {
    const a = pts[(i - 1 + n) % n]
    const b = pts[i]
    const c = pts[(i + 1) % n]
    return dir(a, b) !== dir(b, c)
  }
  const keep: Pt[] = []
  if (closed) {
    const start = pts.findIndex((_, i) => isTurn(i))
    if (start < 0) return [] // a loop with no turns can't happen on a pixel grid
    for (let k = 0; k < n; k++) {
      const i = (start + k) % n
      if (isTurn(i)) keep.push(pts[i])
    }
    keep.push(keep[0])
  } else {
    keep.push(pts[0])
    for (let i = 1; i < n - 1; i++) if (isTurn(i)) keep.push(pts[i])
    keep.push(pts[n - 1])
  }
  const out: Cubic[] = []
  for (let i = 1; i < keep.length; i++) {
    const a = keep[i - 1]
    const b = keep[i]
    out.push([a, { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 }, { x: a.x + ((b.x - a.x) * 2) / 3, y: a.y + ((b.y - a.y) * 2) / 3 }, b])
  }
  return out
}

// ---- 1. Labels ----------------------------------------------------------------------

/** The label a color ends up as under `merge`: the chain from `hex` is followed to the last color `index` has, or `label` itself if it has none of them. */
function mergedInto(hex: string, label: number, merge: Record<string, string>, index: Map<string, number>): number {
  let to = hex
  let at = label
  const seen = new Set<string>()
  while (merge[to] && !seen.has(to)) {
    seen.add(to)
    to = merge[to].toLowerCase()
    const k = index.get(to)
    if (k !== undefined) at = k
  }
  return at
}

/** Relabel merged colours as their targets, following chains, in place. */
export function mergeLabels(labels: Int32Array, colors: string[], merge: Record<string, string>) {
  const index = new Map(colors.map((c, i) => [c, i]))
  // Follow the chain to the last colour this palette still has: with fewer
  // colours a target can be missing, and then its own target (or nothing) wins.
  const remap = colors.map((c, i) => mergedInto(c, i, merge, index))
  if (remap.every((t, i) => t === i)) return
  for (let i = 0; i < labels.length; i++) labels[i] = remap[labels[i]]
}

/**
 * The colour an in-between pixel holds most of, read as an anti-aliased mix
 * of two palette colours (mixed as a renderer mixes them, in sRGB): the
 * pair whose mix comes nearest the pixel, if nearer than any one colour
 * (`solid`). Nearest-colour alone took the pale edge of a grey letter for
 * light blue, the palette's only colour that light. Only for a pixel more
 * than `MIX_FAR` from every colour: a pale blue fill lies on the line from
 * white to the blue ink too, and read as a mix a pale "+" eroded to white.
 */
const MIX_FAR = 0.05

type Pair = { i: number; j: number; a: Rgb; d: Rgb; len: number; span: number }

/** Every pair of palette colours, with what mixOf needs of each. */
function pairsOf(pal: Rgb[], labs: Rgb[]): Pair[] {
  const pairs: Pair[] = []
  for (let i = 0; i < pal.length; i++)
    for (let j = i + 1; j < pal.length; j++) {
      const a = pal[i]
      const d: Rgb = [pal[j][0] - a[0], pal[j][1] - a[1], pal[j][2] - a[2]]
      const len = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
      const span = hypot3(labs[i][0] - labs[j][0], labs[i][1] - labs[j][1], labs[i][2] - labs[j][2])
      if (len) pairs.push({ i, j, a, d, len, span })
    }
  return pairs
}

/** Scratch for the mix mixOf is weighing, in OKLab. */
const mixLab: Rgb = [0, 0, 0]

function mixOf(rgb: Rgb, lab: Rgb, pairs: Pair[], labs: Rgb[], solid: number): number | undefined {
  let best: number | undefined
  let bd = solid
  let bspan = Infinity
  for (const { i, j, a, d, len, span } of pairs) {
    const t = Math.min(1, Math.max(0, ((rgb[0] - a[0]) * d[0] + (rgb[1] - a[1]) * d[1] + (rgb[2] - a[2]) * d[2]) / len))
    oklabInto(a[0] + t * d[0], a[1] + t * d[1], a[2] + t * d[2], mixLab, 0)
    const e = hypot3(mixLab[0] - lab[0], mixLab[1] - lab[1], mixLab[2] - lab[2])
    // Equally good fits: the closer pair. A grey is a mix of black and white,
    // and of red and cyan too, but only the first is likely in an image.
    if (e < bd - 1e-3 || (best !== undefined && e < bd + 1e-3 && span < bspan)) {
      bd = Math.min(bd, e)
      bspan = span
      // Exactly halfway: the endpoint nearer in OKLab, not the later one.
      const di = hypot3(lab[0] - labs[i][0], lab[1] - labs[i][1], lab[2] - labs[i][2])
      const dj = hypot3(lab[0] - labs[j][0], lab[1] - labs[j][1], lab[2] - labs[j][2])
      best = t < 0.5 ? i : t > 0.5 ? j : di <= dj ? i : j
    }
  }
  return best
}

/** Flag, above the label bits (room for 16M palette colors), on a pixel sitting between two of them. */
const UNSURE = 0x1000000

function* labelPalette(rgba: ArrayLike<number>, w: number, h: number, palette: string[], flat: boolean) {
  const pal = palette.map(hexToRgb)
  const labs = pal.map(oklab)
  const pairs = flat ? pairsOf(pal, labs) : null
  const n = w * h
  const labels = new Int32Array(n)
  // Pixels sitting between two palette colours (anti-aliasing, JPEG ringing):
  // decided afterwards from their neighbours.
  const unsure = new Uint8Array(n)
  const cache = new Map<number, number>()
  const transparent = pal.length
  const pixelLab: Rgb = [0, 0, 0]
  yield* spans(n, (from, to) => {
    // Neighbouring pixels are often the same colour: the last answer, before the cache.
    let lastKey = -1
    let lastHit = 0
    for (let i = from; i < to; i++) {
      const r = rgba[i * 4]
      const g = rgba[i * 4 + 1]
      const b = rgba[i * 4 + 2]
      if (rgba[i * 4 + 3] < 128) {
        labels[i] = transparent
        continue
      }
      const key = (r << 16) | (g << 8) | b
      let hit = key === lastKey ? lastHit : cache.get(key)
      if (hit === undefined) {
        oklabInto(r, g, b, pixelLab, 0)
        let best = 0
        let d1 = Infinity
        let d2 = Infinity
        for (let k = 0; k < labs.length; k++) {
          const p = labs[k]
          const d = hypot3(pixelLab[0] - p[0], pixelLab[1] - p[1], pixelLab[2] - p[2])
          if (d < d1) {
            d2 = d1
            d1 = d
            best = k
          } else if (d < d2) d2 = d
        }
        // Clearly nearer one colour than any other: sure. Otherwise between two.
        const between = d2 < Infinity && d1 > 0.4 * d2
        if (between && pairs && d1 > MIX_FAR) best = mixOf([r, g, b], pixelLab, pairs, labs, d1) ?? best
        hit = best | (between ? UNSURE : 0)
        cache.set(key, hit)
      }
      lastKey = key
      lastHit = hit
      labels[i] = hit & (UNSURE - 1)
      unsure[i] = hit >= UNSURE ? 1 : 0
    }
  })
  // An unsure pixel takes the neighbouring label whose colour is nearest its own.
  const fixed = labels.slice()
  yield* rows(0, h, (y) => {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!unsure[i]) continue
      const lab = oklab([rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]])
      let best = -1
      let bd = Infinity
      let kinds = 0
      let seen = -1
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const j = ny * w + nx
          if (unsure[j]) continue
          const l = labels[j]
          if (l === transparent) continue
          if (l !== seen) (seen = l), kinds++
          if (l === best) continue
          const p = labs[l]
          const d = hypot3(lab[0] - p[0], lab[1] - p[1], lab[2] - p[2])
          if (d < bd) {
            bd = d
            best = l
          }
        }
      // Next to one colour only, it isn't an edge between two: it's a stroke
      // too thin to have sure pixels of its own (a 1.5 px grey letter on
      // white), and taking the paper's colour erased the text.
      if (flat && kinds === 1 && best !== labels[i]) continue
      if (best >= 0) fixed[i] = best
    }
  })
  const colors = [...palette.map((c) => c.toLowerCase()), '']
  const drawn = [...palette.map(() => true), false]
  return { labels: fixed, colors, drawn }
}

/** Line art's ink is label 0: close its gaps (gaps.ts), the joins becoming ink. Whether anything was joined. */
function closeInkGaps(labels: Int32Array, w: number, h: number, scale?: number): boolean {
  const ink = new Uint8Array(w * h)
  for (let i = 0; i < ink.length; i++) ink[i] = labels[i] === 0 ? 1 : 0
  if (!closeGaps(ink, w, h, { scale })) return false
  for (let i = 0; i < ink.length; i++) if (ink[i]) labels[i] = 0
  return true
}

export function labelBinary(rgba: ArrayLike<number>, w: number, h: number, threshold: number | 'auto' | null) {
  const n = w * h
  const lum = new Uint8Array(n)
  const alpha = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    lum[i] = Math.round(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2])
    alpha[i] = rgba[i * 4 + 3] >= 128 ? 1 : 0
  }
  const labels = new Int32Array(n)
  if (threshold !== null) {
    // A fixed 128 assumes black ink: a mid-blue line (luminance 122, JPEG
    // noise either side of it) came out in pieces. The image's own split
    // falls between the ink and the paper whatever their colours.
    const t = threshold === 'auto' ? autoThreshold(lum, alpha) : threshold
    for (let i = 0; i < n; i++) labels[i] = alpha[i] && lum[i] < t ? 0 : 1
  } else {
    // Ink is clearly darker than its surroundings (a window a sixteenth of the
    // image across) and on the dark side of the image's overall split, so
    // a smudge on blank paper doesn't count.
    const global = otsu(lum, alpha)
    const mean = boxMean(lum, w, h, Math.max(7, Math.round(Math.min(w, h) / 32)))
    for (let i = 0; i < n; i++) labels[i] = alpha[i] && lum[i] < mean[i] - 12 && lum[i] < global + 32 ? 0 : 1
  }
  return { labels, colors: ['#000000', ''], drawn: [true, false] }
}

/** Mean of a (2r+1)² window around each pixel, clipped at the edges, via an integral image. */
function boxMean(v: Uint8Array, w: number, h: number, r: number) {
  const W = w + 1
  const sum = new Float64Array(W * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += v[y * w + x]
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row
    }
  }
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r)
    const y1 = Math.min(h, y + r + 1)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(w, x + r + 1)
      out[y * w + x] = (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / ((x1 - x0) * (y1 - y0))
    }
  }
  return out
}

/** Below this gap between the two sides' mean luminance, Otsu has split one population. */
const MIN_INK_CONTRAST = 40

/**
 * Otsu's split, unless it falls inside a single population: a blank page
 * photographed with some noise splits down its own middle, and half of it
 * would trace as ink. Then the fixed 128 it replaced.
 */
function autoThreshold(lum: Uint8Array, alpha: Uint8Array) {
  const t = otsu(lum, alpha)
  let dark = 0
  let darkSum = 0
  let light = 0
  let lightSum = 0
  for (let i = 0; i < lum.length; i++) {
    if (!alpha[i]) continue
    if (lum[i] < t) {
      dark++
      darkSum += lum[i]
    } else {
      light++
      lightSum += lum[i]
    }
  }
  return dark && light && lightSum / light - darkSum / dark >= MIN_INK_CONTRAST ? t : 128
}

/** Otsu's threshold over opaque pixels: the split that best separates two populations. */
export function otsu(lum: Uint8Array, alpha: Uint8Array) {
  const hist = new Array<number>(256).fill(0)
  let total = 0
  for (let i = 0; i < lum.length; i++)
    if (alpha[i]) {
      hist[lum[i]]++
      total++
    }
  let sum = 0
  for (let v = 0; v < 256; v++) sum += v * hist[v]
  let sumB = 0
  let wB = 0
  let best = 128
  let bestVar = -1
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (!wB) continue
    const wF = total - wB
    if (!wF) break
    sumB += t * hist[t]
    const mB = sumB / wB
    const mF = (sum - sumB) / wF
    const between = wB * wF * (mB - mF) ** 2
    if (between > bestVar) {
      bestVar = between
      best = t + 1
    }
  }
  return best
}

// ---- 2. Spurs and specks ------------------------------------------------------------

/**
 * A pixel whose eight neighbours are at least seven of one other colour takes
 * that colour: a lone pixel jutting out of an edge, or a one-pixel nick in one.
 * Where several colours meet, JPEG noise leaves exactly these, and fitted they
 * become little bumps and notches. A pixel on a one-pixel line has two
 * neighbours of its own colour, so lines survive, though such a line loses up
 * to two pixels at each end (an end pixel looks exactly like a spur). Two passes.
 */
function despur(labels: Int32Array, w: number, h: number, marks?: Marks, labs?: (Rgb | null)[]) {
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

/** A mark that stands out (`standsOut`) and is no longer than a speck is wide is a dot, kept from this share of the speck size… */
const DOT_SHAPE = 1 / 16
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
function joinDashes(labels: Int32Array, w: number, h: number, rgba: ArrayLike<number>, rgbs: (Rgb | null)[], sizes = CLEAN_PX) {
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

/** Slivers up to this many pixels are judged by how they stand out (larger ones by DRAWN_SPAN and DRAWN_ON). */
const MARK_MOST = 64

/** A piece of one colour up to this many pixels is small enough to be judged by how it stands out (`standsOut`). */
const PIECE_MOST = 24
/**
 * A piece stands out when it is this far (OKLab) from what is around it, in an image saved without loss. A leaf's
 * thin veins, blurred by a 2× enlargement, measure 0.049 to 0.055: at 0.06 the enlarged card lost them.
 */
const STAND_OUT = 0.04
/**
 * In a JPEG, further: its chroma is stored at half size, so a dark fill's colour wanders by 2 × 2 blocks. The
 * benchmark's badge kept eleven such specks at 0.06 (24 more nodes, 0.01 points worse); at 0.15 none, and the
 * card's JPEGs keep as many features as at 0.08.
 */
const STAND_OUT_LOSSY = 0.15
/** And always this many times as far as what is around it varies (the noise of a JPEG's flat fill). */
const STAND_NOISE = 4
/** The pixels small marks are measured on (`standsOut`), and how far one must stand out (STAND_OUT or STAND_OUT_LOSSY). */
type Marks = {
  rgba: ArrayLike<number>
  least: number
  sizes: CleanSizes
  labs: (Rgb | null)[]
  /** Scratch for `standsOut`, which runs thousands of times: a pixel near the piece holds `n`, one in its ring `n + 1`. */
  at: { stamp: Int32Array | null; n: number }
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
 */
function standsOut(labels: Int32Array, { rgba, least, sizes, labs, at }: Marks, w: number, h: number, piece: number[], host: number): number {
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
        const l = labels[q]
        if (l === own) continue
        if (l !== host) return 0
        ring.push(q)
      }
  }
  const full = labs[own]
  if (ring.length < 8 || !full) return 0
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
    most = Math.max(most, hypot3(px[0] - mean[0], px[1] - mean[1], px[2] - mean[2]))
  }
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
export function joinDiagonals(labels: Int32Array, w: number, h: number, rgba: ArrayLike<number>, drawn: boolean[]) {
  const count = new Map<number, number>()
  for (let i = 0; i < labels.length; i++) count.set(labels[i], (count.get(labels[i]) ?? 0) + 1)
  let paper = -1
  for (const [l, c] of count) if (paper < 0 || c > count.get(paper)!) paper = l
  const back = (l: number) => l === paper || !drawn[l]
  const far = (i: number, a: number, b: number) =>
    Math.hypot(rgba[i * 4] - (rgba[a * 4] + rgba[b * 4]) / 2, rgba[i * 4 + 1] - (rgba[a * 4 + 1] + rgba[b * 4 + 1]) / 2, rgba[i * 4 + 2] - (rgba[a * 4 + 2] + rgba[b * 4 + 2]) / 2)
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
      else {
        // Each pair's cost: how far its best corner pixel's colour is from it.
        const costMain = Math.min(far(tr, tl, br), far(bl, tl, br))
        const costAnti = Math.min(far(tl, tr, bl), far(br, tr, bl))
        joinMain = costMain <= costAnti
      }
      if (joinMain) labels[far(tr, tl, br) <= far(bl, tl, br) ? tr : bl] = a
      else labels[far(tl, tr, bl) <= far(br, tr, bl) ? tl : br] = b
    }
}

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

// ---- 2b. Specks ------------------------------------------------------------------------

/** Two palette colours closer than this (OKLab) can split one shade between them, pixel by pixel. */
const CLOSE_PAIR = 0.07
/** Pale pairs are a fill and its paper, which meet along a clean edge: left alone. */
const CLOSE_PALE = 0.85
/** A pixel further than this share of the pair's distance from the line between the two colours is neither of them nor a shade between: it has no say in which the region takes. */
const BETWEEN = 0.5
/** Edges between the two colours, per pixel of the rarer one, past which a region is speckled with both, not two fills side by side. */
const INTERLEAVED = 0.1
/**
 * Photos (Poster): the same, between clusters this close, in regions this
 * blotched. A cluster is a mean, not a colour that is there, and 24 of them
 * put several along one shade: a drawing's black outline took five, 0.02–0.03
 * from one to the next, blotched into each other at 0.9–1.3 edges a pixel,
 * and traced as hundreds of pieces with a kink where each pair met. Its
 * shading's two tints are 0.05 apart and meet along one edge (0.01 a pixel),
 * so they stay two. The distance is what a photo allows: a wooden table's
 * grain is two tints 0.035–0.04 apart, as blotched as the ink, and at 0.04
 * it went flat; at flat art's 0.07 and 0.1 photos were 17% further from the
 * photo. At these they are 1% closer than without, in 9% fewer bytes
 * (`score:photos`). At 0.5 edges a pixel the outline stayed in pieces.
 */
const PHOTO_CLOSE_PAIR = 0.035
const PHOTO_INTERLEAVED = 0.2

/**
 * A shade between two close palette colours goes one way, for the whole
 * region it fills, not pixel by pixel. A truck's bumper (#4e5057) lay between
 * its blue-grey cab and its neutral-grey bars, 0.03 from each, and noise
 * flipped it from one to the other in blotches. Each region of the two
 * colours together, when it is blotched with both (more than INTERLEAVED
 * edges between them per pixel of the rarer), takes whichever its pixels lie
 * nearer on the whole: flat art asks only those near the line between the
 * two (BETWEEN), since strokes and soft edges of some third colour pulled a
 * pot's patch to its shadow's colour; a photo's clusters take the one nearer
 * the region's mean. Two fills that meet along a clean edge are left as they are,
 * and so are painted lines marked by keepOutlines. `close` and `interleaved`
 * are CLOSE_PAIR and INTERLEAVED, or a photo's.
 */
function* settleClosePairs(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], lines?: ArrayLike<number>, close = CLOSE_PAIR, interleaved = INTERLEAVED, fills = close === CLOSE_PAIR): Pauses<void> {
  const labs = colors.map((c) => (c ? oklab(hexToRgb(c)) : null))
  const dist = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  // Each colour's pixels, so a pair costs only as much as the two of them cover (a photo's 24 clusters make dozens of close pairs).
  const of = pixelsOf(labels, colors.length)
  // The pair a pixel was last reached for, so each is walked once per pair.
  const reached = new Int32Array(labels.length)
  let pair = 0
  for (let a = 0; a < colors.length; a++)
    for (let b = a + 1; b < colors.length; b++) {
      const la = labs[a]
      const lb = labs[b]
      if (!la || !lb || !of[a].length || !of[b].length || dist(la, lb) >= close || la[0] >= CLOSE_PALE || lb[0] >= CLOSE_PALE) continue
      pair++
      const ab = [lb[0] - la[0], lb[1] - la[1], lb[2] - la[2]]
      const apart = dist(la, lb)
      const at = new Float64Array(3)
      // A region is everything the two fill together (4-connected); marked painted lines keep their own.
      const inPair = (j: number) => (labels[j] === a || labels[j] === b) && !lines?.[j]
      const region = new Int32Array(of[a].length + of[b].length)
      let changed = false
      // Pieces that are their colour in the image, not a shade between the two, are fills of their own (flat art only: a photo's clusters are means).
      const real = fills ? yield* realPieces(labels, rgba, w, h, a, b, la, lb, of, inPair) : null
      const sum = [0, 0, 0]
      // The region being walked, kept between calls so a large one pauses part way (see pause.ts).
      const walking = { open: false, n: 0, k: 0, na: 0, edges: 0, loose: 0, along: 0, voters: 0 }
      /** Settles the regions seeded from `seeds[from]` on, for about EVERY pixels; where it stopped. A plain function (see pause.ts). */
      const settleFrom = (seeds: Int32Array, from: number) => {
        const p = pair
        let budget = EVERY + 1
        let next = from
        let { open, n, k, na, edges, loose, along, voters } = walking
        while (budget > 0) {
          if (!open) {
            if (next >= seeds.length) break
            const seed = seeds[next++]
            budget--
            if (reached[seed] === p || lines?.[seed]) continue
            n = 0
            region[n++] = seed
            reached[seed] = p
            k = na = edges = loose = along = voters = 0
            sum[0] = sum[1] = sum[2] = 0
            open = true
          }
          for (; k < n && budget > 0; k++, budget--) {
            const i = region[k]
            const x = i % w
            if (labels[i] === a) na++
            if (!real?.[i]) {
              loose++
              if (!fills) for (let c = 0; c < 3; c++) sum[c] += rgba[i * 4 + c]
              else {
                // Where it lies from one colour (0) to the other (1), when it lies near the line between them.
                oklabInto(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], at, 0)
                const p0 = at[0] - la[0]
                const p1 = at[1] - la[1]
                const p2 = at[2] - la[2]
                const t = (p0 * ab[0] + p1 * ab[1] + p2 * ab[2]) / (apart * apart)
                if (p0 * p0 + p1 * p1 + p2 * p2 - t * t * apart * apart < (BETWEEN * apart) ** 2) (along += t), voters++
              }
            }
            const right = x < w - 1 ? i + 1 : -1
            const down = i + w < w * h ? i + w : -1
            if (right >= 0 && inPair(right) && labels[right] !== labels[i] && !(real?.[i] && real[right])) edges++
            if (down >= 0 && inPair(down) && labels[down] !== labels[i] && !(real?.[i] && real[down])) edges++
            if (right >= 0 && reached[right] !== p && inPair(right)) (reached[right] = p), (region[n++] = right)
            if (down >= 0 && reached[down] !== p && inPair(down)) (reached[down] = p), (region[n++] = down)
            if (x > 0 && reached[i - 1] !== p && inPair(i - 1)) (reached[i - 1] = p), (region[n++] = i - 1)
            if (i >= w && reached[i - w] !== p && inPair(i - w)) (reached[i - w] = p), (region[n++] = i - w)
          }
          if (k < n) break
          open = false
          const nb = n - na
          if (!na || !nb || !loose || edges <= interleaved * Math.min(na, nb)) continue
          let to: number
          if (fills) to = (voters ? along <= voters / 2 : na >= nb) ? a : b
          else {
            const mean = oklab([sum[0] / loose, sum[1] / loose, sum[2] / loose])
            to = dist(mean, la) <= dist(mean, lb) ? a : b
          }
          for (let j = 0; j < n; j++) if (!real?.[region[j]]) labels[region[j]] = to
          changed = true
        }
        Object.assign(walking, { open, n, k, na, edges, loose, along, voters })
        return next
      }
      for (const seeds of [of[a], of[b]])
        for (let k = 0; k < seeds.length || walking.open; ) {
          k = settleFrom(seeds, k)
          yield
        }
      if (changed) {
        yield
        const all = new Int32Array(of[a].length + of[b].length)
        all.set(of[a])
        all.set(of[b], of[a].length)
        of[a] = labelled(all, labels, a)
        yield
        of[b] = labelled(all, labels, b)
      }
    }
}

/** A region smaller than this has no shade to measure a faint stroke against. */
const VEIN_REGION = 400
/** A region's shade is read from pixels this deep in it (chamfer units, 3 to a pixel). */
const VEIN_SHADE = 9
/** A faint stroke's pixels lie this deep in the region (chamfer units): nearer the edge, a JPEG's ringing looks the same. */
const VEIN_IN = 6
/** A pixel this far off its region's shade (OKLab) may be a faint stroke's. */
const VEIN_OFF = 0.02
/** A stroke's ridge is this far off the shade, and its pixels at least `VEIN_HALF` of the strongest within `VEIN_NEAR` pixels. */
const VEIN_SURE = 0.035
const VEIN_HALF = 0.5
const VEIN_NEAR = 3
/** A faint stroke: no wider than this, at least this long and `VEIN_SLIM` times its width. */
const VEIN_WIDEST = 5
const VEIN_LONG = 10
const VEIN_SLIM = 4
/** It reaches this deep into the region (chamfer units), is this far off the shade at its strongest, and this share of it is `VEIN_SURE` off. */
const VEIN_DEEP = 12
const VEIN_PEAK = 0.04
const VEIN_STRONG = 0.3
/** This share of the ring `VEIN_RING` pixels round it lies in its own region: a band along the region's edge is the edge's blur, not a stroke. */
const VEIN_RING = 4
const VEIN_INSIDE = 0.7
/** A stroke takes a palette color this close (OKLab) to what it measures. */
const VEIN_SAME = 0.03
/** It carries on a thin shape (one no deeper than `VEIN_THIN` chamfer units within `VEIN_REACH` pixels of it) whose color lies the way it is off the shade. */
const VEIN_THIN = 9
const VEIN_REACH = 3
/** A faint stroke's color lies off the shade toward a color found within `VEIN_AROUND` pixels of it, this closely (cosine). */
const VEIN_WAY = 0.85
const VEIN_AROUND = 10
/** Carrying on in that stronger color it is narrower: the pixels this share of the strongest beside them. */
const VEIN_RIDGE = 0.6
/** A free-standing faint stroke is no wider than `VEIN_ALONE` pixels, and stops this deep in its region (chamfer units). */
const VEIN_ALONE = 3.5
const VEIN_EDGE = 12

/**
 * A faint thin stroke inside a flat shape (a vein's far end, a stem seen through a pot) is labelled as the
 * shape: its color is nearer the shape's than any other in the palette. Each region's shade is the median of
 * its inner pixels; a thin ridge of pixels off that shade, well inside the region, becomes a shape of its own.
 * Where it carries on a thin shape whose color lies the same way off the shade (the vein it is the end of), it
 * takes that color, narrowed to its ridge; else the color it measures. Returns how many strokes it found.
 */
export function faintStrokes(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], skip?: (label: number) => boolean, faint?: Uint8Array | null): number {
  return finish(faintStrokeSteps(labels, rgba, w, h, colors, drawn, skip, faint))
}

/** `faintStrokes` as steps, pausing between its passes over the image (see pause.ts). */
function* faintStrokeSteps(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], skip?: (label: number) => boolean, faint?: Uint8Array | null): Pauses<number> {
  const n = w * h
  const { comp, compLabel, compArea } = components(labels, w, h, (l) => drawn[l])
  yield
  const nc = compLabel.length
  const depth = chamfer(comp, w, h, 1)
  yield
  const shade = shadesOf()
  if (!shade.size) return 0
  yield
  const at = new Float64Array(3)
  const off = new Float32Array(n)
  let any = false
  yield* spans(n, (from, to) => {
    if (offBetween(from, to)) any = true
  })
  if (!any) return 0
  // A ridge keeps its width at half its height, and the halo round it goes.
  const mask = new Int32Array(n)
  yield* rows(VEIN_NEAR, h - VEIN_NEAR, ridgeRow)
  const pieces = components(mask, w, h, (v) => v === 1)
  const np = pieces.compArea.length
  if (!np) return 0
  yield
  const { pixels, deep } = gather()
  if (!deep.length) return 0
  // Only the pieces deep and strong enough are thinned to measure: thinning is local to each 8-connected group of the
  // mask's pixels, so thinning just their groups measures them as thinning the whole mask did, at a fraction of the cost.
  const { width, length } = yield* regionWidthSteps(around(deep), w, h, pieces.comp, np)
  const kept = measure()
  if (!kept.length) return 0
  const labs = colors.map((c, l) => (c && drawn[l] && !skip?.(l) ? oklab(hexToRgb(c)) : null))
  const to = new Int32Array(n).fill(-1)
  const piece = new Int32Array(n).fill(-1)
  let found = 0
  for (const c of kept) {
    strokeOf(c)
    yield
  }
  trim()
  yield
  yield* rows(0, h - 1, joinCorners)
  return relabel() ? found : 0

  // The loops, in plain functions (see pause.ts).

  /** Each region's shade: the median of its deep pixels, a channel at a time (a mean would be pulled by the strokes). */
  function shadesOf() {
    const left = new Uint8Array(nc)
    for (let c = 0; c < nc; c++) if (compArea[c] < VEIN_REGION || skip?.(compLabel[c])) left[c] = 1
    if (faint) for (let i = 0; i < n; i++) if (faint[i] && comp[i] !== VOID) left[comp[i]] = 1
    const hist = new Map<number, Int32Array>()
    for (let i = 0; i < n; i++) {
      const c = comp[i]
      if (c === VOID || left[c] || depth[i] < VEIN_SHADE) continue
      let hh = hist.get(c)
      if (!hh) hist.set(c, (hh = new Int32Array(768)))
      hh[rgba[i * 4]]++
      hh[256 + rgba[i * 4 + 1]]++
      hh[512 + rgba[i * 4 + 2]]++
    }
    const shade = new Map<number, Rgb>()
    for (const [c, hh] of hist) {
      let total = 0
      for (let v = 0; v < 256; v++) total += hh[v]
      if (total < 100) continue
      const median = (from: number) => {
        let run = 0
        for (let v = 0; v < 256; v++) {
          run += hh[from + v]
          if (run * 2 >= total) return v
        }
        return 255
      }
      shade.set(c, oklab([median(0), median(256), median(512)]))
    }
    return shade
  }

  /** Each pixel's distance from its region's shade, from `from` to `to`: whether any is a sure stroke's. */
  function offBetween(from: number, to: number) {
    let strong = false
    for (let i = from; i < to; i++) {
      const sh = comp[i] === VOID || depth[i] < VEIN_IN ? undefined : shade.get(comp[i])
      if (!sh) continue
      oklabInto(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], at, 0)
      off[i] = hypot3(at[0] - sh[0], at[1] - sh[1], at[2] - sh[2])
      if (off[i] >= VEIN_SURE) strong = true
    }
    return strong
  }

  function ridgeRow(y: number) {
    for (let x = VEIN_NEAR; x < w - VEIN_NEAR; x++) {
      const i = y * w + x
      if (off[i] < VEIN_OFF) continue
      let top = 0
      for (let dy = -VEIN_NEAR; dy <= VEIN_NEAR; dy++)
        for (let dx = -VEIN_NEAR; dx <= VEIN_NEAR; dx++) {
          const j = i + dy * w + dx
          if (comp[j] === comp[i] && off[j] > top) top = off[j]
        }
      if (top >= VEIN_SURE && off[i] >= VEIN_HALF * top) mask[i] = 1
    }
  }

  /** Each piece's pixels, and the pieces that reach deep into their region and are strong enough. */
  function gather() {
    const deepest = new Int32Array(np)
    const peak = new Float32Array(np)
    const strong = new Int32Array(np)
    const pixels: number[][] = Array.from({ length: np }, () => [])
    for (let i = 0; i < n; i++) {
      const c = pieces.comp[i]
      if (c === VOID) continue
      pixels[c].push(i)
      if (depth[i] > deepest[c]) deepest[c] = depth[i]
      if (off[i] > peak[c]) peak[c] = off[i]
      if (off[i] >= VEIN_SURE) strong[c]++
    }
    const deep: number[] = []
    for (let c = 0; c < np; c++) if (deepest[c] >= VEIN_DEEP && peak[c] >= VEIN_PEAK && strong[c] >= VEIN_STRONG * pieces.compArea[c]) deep.push(c)
    return { pixels, deep }
  }

  /** The mask's pixels 8-connected to those of pieces `some`. */
  function around(some: number[]) {
    const ink = new Uint8Array(n)
    const stack: number[] = []
    for (const c of some)
      for (const i of pixels[c]) {
        ink[i] = 1
        stack.push(i)
      }
    while (stack.length) {
      const i = stack.pop()!
      const x = i % w
      for (let dy = -w; dy <= w; dy += w)
        for (let dx = x > 0 ? -1 : 0; dx <= (x < w - 1 ? 1 : 0); dx++) {
          const j = i + dy + dx
          if (j >= 0 && j < n && mask[j] && !ink[j]) {
            ink[j] = 1
            stack.push(j)
          }
        }
    }
    return ink
  }

  /** Of the pieces `deep`, those that are long, thin and inside their region. */
  function measure() {
    const stamp = new Int32Array(n)
    const kept: number[] = []
    for (const c of deep) {
      if (!(width[c] > 0 && width[c] <= VEIN_WIDEST && length[c] >= Math.max(VEIN_LONG, VEIN_SLIM * width[c]))) continue
      let ring = 0
      let inside = 0
      for (const i of pixels[c]) {
        const x = i % w
        const y = (i / w) | 0
        for (let dy = -VEIN_RING; dy <= VEIN_RING; dy++)
          for (let dx = -VEIN_RING; dx <= VEIN_RING; dx++) {
            const xx = x + dx
            const yy = y + dy
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
            const j = yy * w + xx
            if (pieces.comp[j] === c || stamp[j] === c + 1) continue
            stamp[j] = c + 1
            ring++
            if (comp[j] === comp[i] && depth[j] >= VEIN_IN) inside++
          }
      }
      if (inside >= VEIN_INSIDE * ring) kept.push(c)
    }
    return kept
  }

  /** Stroke `c`'s color, and its pixels in `to` (and in `piece`, standing alone). */
  function strokeOf(c: number) {
    const host = comp[pixels[c][0]]
    const sh = shade.get(host)!
    // Its color: the mean of its stronger half.
    let mean = 0
    for (const i of pixels[c]) mean += off[i]
    mean /= pixels[c].length
    const sum = [0, 0, 0]
    let count = 0
    for (const i of pixels[c]) {
      if (off[i] < mean) continue
      sum[0] += rgba[i * 4]
      sum[1] += rgba[i * 4 + 1]
      sum[2] += rgba[i * 4 + 2]
      count++
    }
    if (!count) return
    const rgb: Rgb = [sum[0] / count, sum[1] / count, sum[2] / count]
    const lab = oklab(rgb)
    const way = [lab[0] - sh[0], lab[1] - sh[1], lab[2] - sh[2]]
    const far = hypot3(way[0], way[1], way[2])
    // The thin shapes it reaches: how near, and how deep they are beside it.
    const beside = new Map<number, [number, number]>()
    const look = VEIN_AROUND
    for (const i of pixels[c]) {
      const x = i % w
      const y = (i / w) | 0
      for (let dy = -look; dy <= look; dy++)
        for (let dx = -look; dx <= look; dx++) {
          const xx = x + dx
          const yy = y + dy
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
          const j = yy * w + xx
          if (comp[j] === VOID || comp[j] === host) continue
          let e = beside.get(comp[j])
          if (!e) beside.set(comp[j], (e = [look + 1, 0]))
          const reach = Math.max(Math.abs(dx), Math.abs(dy))
          e[0] = Math.min(e[0], reach)
          if (reach <= 2 * VEIN_REACH) e[1] = Math.max(e[1], depth[j])
        }
    }
    let label = -1
    let carries = false
    let blend = false
    let best = VEIN_WAY
    for (const [other, [reach, deep]] of beside) {
      const q = labs[compLabel[other]]
      if (!q) continue
      const u = [q[0] - sh[0], q[1] - sh[1], q[2] - sh[2]]
      const size = hypot3(u[0], u[1], u[2])
      const cos = (u[0] * way[0] + u[1] * way[1] + u[2] * way[2]) / (size * far || 1)
      if (cos < VEIN_WAY || size <= far) continue
      blend = true
      if (reach <= VEIN_REACH && deep <= VEIN_THIN && cos >= best) (best = cos), (label = compLabel[other]), (carries = true)
    }
    // A faint stroke is a color of the picture's, thinned by the shape it crosses. Off the shade toward no color near it, it is a JPEG's ringing.
    if (!blend) return
    // Standing alone, a broad faint band is a soft smear (a stem seen through a pot), and a flat patch of it reads as a blotch.
    if (!carries && width[c] > VEIN_ALONE) return
    found++
    if (label < 0) {
      let nearest = VEIN_SAME
      for (let l = 0; l < labs.length; l++) {
        const q = labs[l]
        if (!q) continue
        const d = hypot3(lab[0] - q[0], lab[1] - q[1], lab[2] - q[2])
        if (d < nearest) (nearest = d), (label = l)
      }
    }
    if (label < 0) {
      label = colors.push(toHex(rgb)) - 1
      drawn.push(true)
      labs.push(lab)
    }
    for (const i of pixels[c]) {
      if (carries) {
        const x = i % w
        const y = (i / w) | 0
        let top = 0
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const xx = x + dx
            const yy = y + dy
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
            const j = yy * w + xx
            if (pieces.comp[j] === c && off[j] > top) top = off[j]
          }
        if (off[i] < VEIN_RIDGE * top) continue
      } else {
        if (depth[i] < VEIN_EDGE) continue
        piece[i] = c
      }
      to[i] = label
    }
  }

  /** What the trimming cut off a free-standing stroke goes: only its largest part stays. */
  function trim() {
    const parts = components(piece, w, h, (v) => v >= 0)
    const largest = new Int32Array(np).fill(-1)
    for (let q = 0; q < parts.compArea.length; q++) {
      const c = parts.compLabel[q]
      if (largest[c] < 0 || parts.compArea[q] > parts.compArea[largest[c]]) largest[c] = q
    }
    for (let i = 0; i < n; i++) if (piece[i] >= 0 && parts.comp[i] !== largest[piece[i]]) to[i] = -1
  }

  /**
   * A stroke's pixels that touch only at a corner are joined through the stronger of the two pixels between
   * them, or a diagonal stroke would be a row of single pixels.
   */
  function joinCorners(y: number) {
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x
      for (const [a, b, c, d] of [
        [i, i + w + 1, i + 1, i + w],
        [i + 1, i + w, i, i + w + 1],
      ]) {
        if (to[a] < 0 || to[b] !== to[a] || to[c] >= 0 || to[d] >= 0) continue
        const [first, second] = off[c] >= off[d] ? [c, d] : [d, c]
        to[comp[first] === comp[a] || comp[first] === comp[b] ? first : second] = to[a]
      }
    }
  }

  /** The strokes' pixels relabelled: how many changed. */
  function relabel() {
    let changed = 0
    for (let i = 0; i < n; i++)
      if (to[i] >= 0 && to[i] !== labels[i]) {
        labels[i] = to[i]
        changed++
      }
    return changed
  }
}

/** Two palette colours closer than this (OKLab) can split one thin stroke between them, a length of each. */
const STEM_PAIR = 0.1
/** A stroke is no wider than this, in pixels. */
const STEM_WIDEST = 8
/** It holds at least this many pixels of each colour: fewer is an edge's fringe, which `splitFringes` and the specks pass see to. */
const STEM_MIN = 8
/**
 * And no more than this share of the two colors' pixels in it lies against a broad shape of either: a strip along a
 * broad shape's rim is thin and long too, but it is that shape's shading, not a stroke. (A broad shape of some other
 * color beside it says nothing: a stem crossing a pot lies against the pot all along.)
 */
const STEM_TOUCH = 0.15
/** A stroke whose pixels lie on the whole within this of halfway between the two (0–1) takes the one more of them were labelled. */
const STEM_EVEN = 0.1

/**
 * A thin stroke in a shade between two palette colours takes one of them, end to end. A vine's stems (#506827 fading
 * to #5f7628) lay between a still life's dark green and its mid green, 0.093 apart: too far for `settleClosePairs`,
 * and each stretch took whichever it was nearer, so a stem came out in lengths of both with a slanted seam between
 * them, and a branch outside the window as a patchwork. Colours chained by pairs under STEM_PAIR count as one ink
 * here; of what they cover together, each thin, long part (`thinParts`, STEM_WIDEST) that holds two close colours
 * (STEM_MIN of each) gives both to the one their pixels lie nearer on the whole, asked as `settleClosePairs` asks
 * (BETWEEN). Broad shapes keep their colours, so a leaf and its stem still part where they meet, and a vein inside
 * a leaf is part of the leaf here, not a stroke. Flat art only; a photo's lines are `settleLines`'.
 */
function* settleStems(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], lines?: ArrayLike<number>): Pauses<void> {
  const labs = colors.map((c) => (c ? oklab(hexToRgb(c)) : null))
  const dist = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const nc = colors.length
  const close = (a: number, b: number) => {
    const la = labs[a]
    const lb = labs[b]
    return !!la && !!lb && la[0] < CLOSE_PALE && lb[0] < CLOSE_PALE && dist(la, lb) < STEM_PAIR
  }
  // Inks: colours chained by close pairs. A colour with no close one has no stroke to share.
  const ink = Array.from({ length: nc }, (_, l) => l)
  const root = (l: number) => {
    while (ink[l] !== l) l = ink[l]
    return l
  }
  const paired = new Uint8Array(nc)
  for (let a = 0; a < nc; a++)
    for (let b = a + 1; b < nc; b++)
      if (close(a, b)) {
        paired[a] = paired[b] = 1
        ink[root(b)] = root(a)
      }
  if (!paired.includes(1)) return
  const n = w * h
  const inks = new Int32Array(n)
  inksOf()
  yield
  const { thin, thick } = yield* thinPartSteps(inks, w, h, (l) => l >= 0, STEM_WIDEST)
  yield
  thinOnly()
  const parts = components(inks, w, h, (l) => l >= 0)
  yield
  const np = parts.compArea.length
  const { held, shared, ns, total } = measure()
  if (!ns) return
  const { start, pixels } = lists()
  const at = new Float64Array(3)
  for (let c = 0; c < np; c++) {
    if (shared[c] < 0) continue
    settle(c)
    yield
  }

  // The loops, in plain functions (see pause.ts).

  function inksOf() {
    for (let i = 0; i < n; i++) inks[i] = paired[labels[i]] && !lines?.[i] ? root(labels[i]) : VOID
  }

  function thinOnly() {
    for (let i = 0; i < n; i++) if (!thin[i]) inks[i] = VOID
  }

  /** Each part's pixels of each colour, and the parts that hold two close colours. */
  function measure() {
    // Each part's pixels of each colour.
    const held = new Int32Array(np * nc)
    for (let i = 0; i < n; i++) if (parts.comp[i] !== VOID) held[parts.comp[i] * nc + labels[i]]++
    // The parts that hold two close colours, with their pixels.
    const shared = new Int32Array(np).fill(-1)
    let ns = 0
    let total = 0
    for (let c = 0; c < np; c++) {
      let two = false
      for (let a = 0; a < nc && !two; a++) if (held[c * nc + a] >= STEM_MIN) for (let b = a + 1; b < nc && !two; b++) if (held[c * nc + b] >= STEM_MIN && close(a, b)) two = true
      if (!two) continue
      shared[c] = ns++
      total += parts.compArea[c]
    }
    return { held, shared, ns, total }
  }

  /** Those parts' pixels, part by part. */
  function lists() {
    const start = new Int32Array(ns + 1)
    for (let c = 0; c < np; c++) if (shared[c] >= 0) start[shared[c] + 1] = parts.compArea[c]
    for (let k = 0; k < ns; k++) start[k + 1] += start[k]
    const pixels = new Int32Array(total)
    const fill = start.slice(0, ns)
    for (let i = 0; i < n; i++) {
      const c = parts.comp[i]
      if (c !== VOID && shared[c] >= 0) pixels[fill[shared[c]]++] = i
    }
    return { start, pixels }
  }

  /** Part `c`'s close colours each given to the one their pixels lie nearer. */
  function settle(c: number) {
    const k = shared[c]
    for (let a = 0; a < nc; a++)
      for (let b = a + 1; b < nc; b++) {
        if (held[c * nc + a] < STEM_MIN || held[c * nc + b] < STEM_MIN || !close(a, b)) continue
        const la = labs[a]!
        const lb = labs[b]!
        const ab = [lb[0] - la[0], lb[1] - la[1], lb[2] - la[2]]
        const apart = dist(la, lb)
        // Lying against a broad shape of either color along too much of their length: that shape's rim, not a stroke.
        let both = 0
        let against = 0
        const broad = (i: number) => thick[i] && (labels[i] === a || labels[i] === b)
        for (let j = start[k]; j < start[k + 1]; j++) {
          const i = pixels[j]
          if (labels[i] !== a && labels[i] !== b) continue
          both++
          const x = i % w
          if ((x > 0 && broad(i - 1)) || (x < w - 1 && broad(i + 1)) || (i >= w && broad(i - w)) || (i + w < n && broad(i + w))) against++
        }
        if (against > STEM_TOUCH * both) continue
        let along = 0
        let voters = 0
        for (let j = start[k]; j < start[k + 1]; j++) {
          const i = pixels[j]
          if (labels[i] !== a && labels[i] !== b) continue
          oklabInto(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2], at, 0)
          const p0 = at[0] - la[0]
          const p1 = at[1] - la[1]
          const p2 = at[2] - la[2]
          const t = (p0 * ab[0] + p1 * ab[1] + p2 * ab[2]) / (apart * apart)
          if (p0 * p0 + p1 * p1 + p2 * p2 - t * t * apart * apart < (BETWEEN * apart) ** 2) (along += t), voters++
        }
        // A shade near the middle is a toss-up: then the color more of its pixels were given.
        const even = !voters || Math.abs(along / voters - 0.5) < STEM_EVEN
        const to = (even ? held[c * nc + a] >= held[c * nc + b] : along <= voters / 2) ? a : b
        const from = to === a ? b : a
        for (let j = start[k]; j < start[k + 1]; j++) if (labels[pixels[j]] === from) labels[pixels[j]] = to
        held[c * nc + to] += held[c * nc + from]
        held[c * nc + from] = 0
      }
  }
}

/** A region's own shade is read from this many pixels or more. */
const SHADE_AREA = 16
/** A region is mislabelled when its shade lies this far (OKLab) from the palette color it was given. */
const SHADE_OFF = 0.025
/** Two regions are the same shade within this: under the closest two palette colors can be (`CLOSER` in palette.ts), so a ramp's bands stay apart. */
const SHADE_SAME = 0.02
/** Or within this, where both are mislabelled and each lies nearer the other's shade than its own color. */
const SHADE_BOTH = 0.03
/** And they share an edge at least this many pixels long. */
const SHADE_EDGE = 4

/**
 * A region drawn in a shade the palette lacks is labelled with the nearest colors, and noise decides which: one
 * length of it one color, the next another. A saucer's orange rim (#f08238, a strip 4 px wide and too small to be
 * picked) lay 0.045 from both a tan and a pink, and came out tan with a pink end; a thin branch between two greens
 * came out in pieces of both. The pixels say they are one thing: a region whose own shade (the mean of its inner
 * pixels) is SHADE_OFF or more from its color, and within SHADE_SAME of a larger region's beside it, joins that
 * region. Two pieces of it that are both mislabelled (the same rim's far end, 0.033 from a red and 0.025 from the
 * tan length beside it) agree less closely, each being a small sample: they join within SHADE_BOTH when each is
 * nearer the other's shade than its own color. Joined regions take the one of their colors that their shades lie
 * nearest, each weighed by its area (the red end was the larger piece, and tan the nearer color to both). A ramp's
 * bands each lie near their own color, so they stay. Flat art only.
 */
function joinSameShade(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[]) {
  const n = w * h
  const { comp, compLabel, compArea } = components(labels, w, h, (l) => drawn[l])
  const nc = compLabel.length
  if (nc < 2) return
  // Each region's shade: the mean of its pixels with no other region beside them, or of all of them where it is too thin to have enough.
  const inner = new Float64Array(nc * 3)
  const inners = new Int32Array(nc)
  const whole = new Float64Array(nc * 3)
  for (let i = 0; i < n; i++) {
    const c = comp[i]
    if (c === VOID || compArea[c] < SHADE_AREA) continue
    const r = rgba[i * 4]
    const g = rgba[i * 4 + 1]
    const b = rgba[i * 4 + 2]
    whole[c * 3] += r
    whole[c * 3 + 1] += g
    whole[c * 3 + 2] += b
    const x = i % w
    if (x === 0 || x === w - 1 || i < w || i >= n - w || comp[i - 1] !== c || comp[i + 1] !== c || comp[i - w] !== c || comp[i + w] !== c) continue
    inner[c * 3] += r
    inner[c * 3 + 1] += g
    inner[c * 3 + 2] += b
    inners[c]++
  }
  const shade: (Rgb | null)[] = []
  for (let c = 0; c < nc; c++) {
    if (compArea[c] < SHADE_AREA) shade.push(null)
    else if (inners[c] >= SHADE_AREA / 2) shade.push(oklab([inner[c * 3] / inners[c], inner[c * 3 + 1] / inners[c], inner[c * 3 + 2] / inners[c]]))
    else shade.push(oklab([whole[c * 3] / compArea[c], whole[c * 3 + 1] / compArea[c], whole[c * 3 + 2] / compArea[c]]))
  }
  const labs = colors.map((c) => (c ? oklab(hexToRgb(c)) : null))
  const dist = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  // The mislabelled ones: only their edges need counting.
  const off = new Uint8Array(nc)
  let any = false
  for (let c = 0; c < nc; c++) {
    const own = labs[compLabel[c]]
    const s = shade[c]
    if (own && s && dist(s, own) >= SHADE_OFF) off[c] = 1, (any = true)
  }
  if (!any) return
  const edges = new Map<number, number>()
  const meet = (a: number, b: number) => {
    if (a === VOID || b === VOID || a === b || (!off[a] && !off[b])) return
    const key = a < b ? a * nc + b : b * nc + a
    edges.set(key, (edges.get(key) ?? 0) + 1)
  }
  for (let i = 0; i < n; i++) {
    if (i % w < w - 1) meet(comp[i], comp[i + 1])
    if (i + w < n) meet(comp[i], comp[i + w])
  }
  // Each mislabelled region to the larger one beside it that is nearest its shade.
  const into = new Int32Array(nc).fill(-1)
  const nearest = new Float64Array(nc).fill(Infinity)
  for (const [key, length] of edges) {
    if (length < SHADE_EDGE) continue
    const a = Math.floor(key / nc)
    const b = key % nc
    const small = compArea[a] <= compArea[b] ? a : b
    const large = small === a ? b : a
    const s = shade[small]
    const l = shade[large]
    if (!off[small] || !s || !l || compLabel[small] === compLabel[large]) continue
    const d = dist(s, l)
    const both = off[large] && d < SHADE_BOTH && d < dist(s, labs[compLabel[small]]!) && d < dist(l, labs[compLabel[large]]!)
    if ((d < SHADE_SAME || both) && d < nearest[small]) {
      nearest[small] = d
      into[small] = large
    }
  }
  // Joined regions are one group, in the one of its colors that its regions' shades lie nearest.
  const group = Array.from({ length: nc }, (_, c) => c)
  const root = (c: number) => {
    while (group[c] !== c) c = group[c]
    return c
  }
  for (let c = 0; c < nc; c++)
    if (into[c] >= 0) {
      const a = root(c)
      const b = root(into[c])
      if (a !== b) group[a] = b
    }
  const members = new Map<number, number[]>()
  for (let c = 0; c < nc; c++) {
    const r = root(c)
    if (r === c && into[c] < 0) continue
    const list = members.get(r)
    if (list) list.push(c)
    else members.set(r, [c])
  }
  const takes = new Map<number, number>()
  for (const [r, list] of members) {
    if (!list.includes(r)) list.push(r)
    let best = Infinity
    for (const m of list) {
      const lab = labs[compLabel[m]]
      if (!lab) continue
      let cost = 0
      for (const k of list) if (shade[k]) cost += compArea[k] * dist(shade[k]!, lab)
      if (cost < best) (best = cost), takes.set(r, compLabel[m])
    }
  }
  if (!takes.size) return
  for (let i = 0; i < n; i++) {
    if (comp[i] === VOID) continue
    const to = takes.get(root(comp[i]))
    if (to !== undefined) labels[i] = to
  }
}

/** A region is measured where it is this deep: pixels with nothing but the region for 2 pixels around, clear of the blend at its edge. */
const OWN_DEEP = 2
/** And from this many such pixels: fewer, and their mean says little. */
const OWN_INNER = 24
/** A region whose measured shade lies this far (OKLab) from the color it was given is drawn in the wrong color. */
const OWN_OFF = 0.015
/** Regions whose measured shades lie within this of each other share one new color. */
const OWN_SAME = 0.02
/** A new color covers at least this share of the image: smaller, and it is a patch, not a shape's color. */
const OWN_SHARE = 0.001
/** A measured region is flat: its inner pixels stray no more than this (RGB, standard deviation over the three channels) from their mean. */
const OWN_SPREAD = 10
/** A region too thin to measure that deep is measured one pixel deep, from this many pixels, and only chooses between the colors there are. */
const OWN_THIN = 8

/**
 * Each shape in its own measured color. The palette is the histogram's peaks, and a shape whose shade has no peak of
 * its own is drawn in the nearest one: a still life's dark book cover (#204931) in its leaves' green (#2d4d29), the
 * leaves outside its window (#628155) in a bush's (#5b7d59), a tulip's shaded petal in the pot's orange, all near
 * enough to pass and all visibly off beside the original. Every region (4-connected, one label) that is flat
 * (OWN_SPREAD) is measured deep inside, clear of its edges' blends; those OWN_OFF or more from their color are grouped by
 * shade (OWN_SAME, largest first), and each group that covers OWN_SHARE of the image becomes a color, at most `most`
 * of them, largest first. Then every region of a color that some group left takes whichever is nearest its own shade,
 * the old color or one of those that came from it, so a leaf 0.014 off goes with its fellows 0.016 off, and a
 * piece too thin to measure deep goes by its pixels one deep. Regions of the labels `skip` names (gradients) and of
 * the pixels in `faint` are left alone. `mergedFrom` holds, for a pixel whose color you merged into another, the label it
 * had (-1 for the rest): regions are found and measured as they were before the merge, so a merged ink stays merged and
 * the shapes that had a color of their own keep it. Adds the new colors to `colors` and `drawn`, relabels in place and returns how
 * many it added.
 */
export function ownShades(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], most: number, skip?: (label: number) => boolean, faint?: Uint8Array | null, mergedFrom?: Int32Array | null): number {
  return finish(ownShadeSteps(labels, rgba, w, h, colors, drawn, most, skip, faint, mergedFrom))
}

/** `ownShades` as steps, pausing every row while it measures (see pause.ts). */
function* ownShadeSteps(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], most: number, skip?: (label: number) => boolean, faint?: Uint8Array | null, mergedFrom?: Int32Array | null): Pauses<number> {
  const n = w * h
  // Regions as they were before any merge of yours: a merged color's pixels are measured as the shapes they were, against the color they had.
  const { comp, compLabel: home, compArea } = components(mergedFrom ? labels.map((l, i) => (mergedFrom[i] >= 0 && !skip?.(l) ? mergedFrom[i] : l)) : labels, w, h, (l) => drawn[l])
  const nc = home.length
  const left = new Uint8Array(nc)
  for (let c = 0; c < nc; c++) if (skip?.(home[c])) left[c] = 1
  if (faint) faintLeft(faint)
  const sum = new Float64Array(nc * 3)
  const sq = new Float64Array(nc)
  const inners = new Int32Array(nc)
  // One deep, for the regions too thin to have pixels OWN_DEEP deep.
  const thin = new Float64Array(nc * 3)
  const thins = new Int32Array(nc)
  yield* rows(1, h - 1, measureRow)
  return pick()

  // The loops, in plain functions (see pause.ts).

  function faintLeft(faint: Uint8Array) {
    for (let i = 0; i < n; i++) if (faint[i] && comp[i] !== VOID) left[comp[i]] = 1
  }

  function measureRow(y: number) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const c = comp[i]
      if (c === VOID || left[c] || compArea[c] < OWN_THIN || comp[i - 1] !== c || comp[i + 1] !== c || comp[i - w] !== c || comp[i + w] !== c) continue
      const r = rgba[i * 4]
      const g = rgba[i * 4 + 1]
      const b = rgba[i * 4 + 2]
      thin[c * 3] += r
      thin[c * 3 + 1] += g
      thin[c * 3 + 2] += b
      thins[c]++
      let deep = x >= OWN_DEEP && y >= OWN_DEEP && x < w - OWN_DEEP && y < h - OWN_DEEP
      for (let dy = -OWN_DEEP; deep && dy <= OWN_DEEP; dy++) for (let dx = -OWN_DEEP; dx <= OWN_DEEP; dx++) if (comp[i + dy * w + dx] !== c) deep = false
      if (!deep) continue
      sum[c * 3] += r
      sum[c * 3 + 1] += g
      sum[c * 3 + 2] += b
      sq[c] += r * r + g * g + b * b
      inners[c]++
    }
  }

  /** The shades to add, and the regions that take them: how many colors it added. */
  function pick() {
    const labs = colors.map((c) => (c ? oklab(hexToRgb(c)) : null))
    const dist = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    const shade = (c: number): Rgb => [sum[c * 3] / inners[c], sum[c * 3 + 1] / inners[c], sum[c * 3 + 2] / inners[c]]
    type Group = { rgb: [number, number, number]; weight: number; area: number; members: number[] }
    const groups: Group[] = []
    const order: number[] = []
    for (let c = 0; c < nc; c++) if (inners[c] >= OWN_INNER) order.push(c)
    order.sort((a, b) => inners[b] - inners[a] || a - b)
    for (const c of order) {
      const rgb = shade(c)
      const lab = oklab(rgb)
      const own = labs[home[c]]
      if (!own || dist(lab, own) < OWN_OFF) continue
      if (Math.sqrt(Math.max(0, sq[c] / inners[c] - (rgb[0] * rgb[0] + rgb[1] * rgb[1] + rgb[2] * rgb[2]))) > OWN_SPREAD) continue
      let best: Group | null = null
      let near = OWN_SAME
      for (const g of groups) {
        const d = dist(lab, oklab([g.rgb[0] / g.weight, g.rgb[1] / g.weight, g.rgb[2] / g.weight]))
        if (d < near) (near = d), (best = g)
      }
      if (!best) groups.push((best = { rgb: [0, 0, 0], weight: 0, area: 0, members: [] }))
      for (let k = 0; k < 3; k++) best.rgb[k] += rgb[k] * inners[c]
      best.weight += inners[c]
      best.area += compArea[c]
      best.members.push(c)
    }
    const kept = groups
      .filter((g) => g.area >= OWN_SHARE * n)
      .sort((a, b) => b.area - a.area)
      .slice(0, Math.max(0, most))
    if (!kept.length) return 0
    const to = new Int32Array(nc).fill(-1)
    // The new colors that came from each old one.
    const children = new Map<number, Set<number>>()
    const before = colors.length
    for (const g of kept) {
      const hex = toHex([g.rgb[0] / g.weight, g.rgb[1] / g.weight, g.rgb[2] / g.weight])
      let l = colors.findIndex((c, k) => c === hex && drawn[k] && !skip?.(k))
      if (l < 0) {
        l = colors.push(hex) - 1
        drawn.push(true)
      }
      for (const c of g.members) {
        to[c] = l
        const set = children.get(home[c]) ?? new Set<number>()
        children.set(home[c], set)
        set.add(l)
      }
    }
    const newLabs = colors.map((c) => (c ? oklab(hexToRgb(c)) : null))
    for (let c = 0; c < nc; c++) {
      const from = children.get(home[c])
      if (left[c] || to[c] >= 0 || !from) continue
      const deep = inners[c] >= OWN_INNER
      if (!deep && thins[c] < OWN_THIN) continue
      const lab = oklab(deep ? shade(c) : [thin[c * 3] / thins[c], thin[c * 3 + 1] / thins[c], thin[c * 3 + 2] / thins[c]])
      let best = dist(lab, newLabs[home[c]]!)
      for (const t of from) {
        const d = dist(lab, newLabs[t]!)
        if (d < best) (best = d), (to[c] = t)
      }
    }
    for (let i = 0; i < n; i++) if (comp[i] !== VOID && to[comp[i]] >= 0) labels[i] = to[comp[i]]
    return colors.length - before
  }
}

/** A piece of one of a close pair's colours counts as a fill of its own from this many pixels: smaller, its mean says little. */
const REAL_AREA = 32
/** Such a piece's mean lies no further than this share of the way from its own colour to the other's; a shade between the two lies near the middle. */
const REAL_SHARE = 0.25
/** And across its edge with the other colour the image steps by at least this share of the way between them, measured two pixels in on each side. */
const REAL_STEP = 0.6
/**
 * A piece that lies beside the other color along no more than this share of its outline is no band of a fade, which runs along the next band
 * for most of its length (0.39 to 0.71 of the outline in a soft shadow's bands): for it a softer step will do, REAL_SOFT of the way, what a
 * JPEG leaves of a hard edge between colors this close. A pot's soil (0.066 from the leaves that hang over one end of it, 0.18 of its
 * outline, a step of 0.57) was not a fill by REAL_STEP, and neither were the leaves (0.54 to 0.59): the soil turned the leaves' green.
 */
const REAL_BESIDE = 0.25
const REAL_SOFT = 0.5

/**
 * The pixels of a close pair's colours that `settleClosePairs` leaves alone: pieces (4-connected, one colour) that are
 * that colour in the image and meet the other at a step. A terracotta pot's shadow under its rim (#ae4615, 8 px wide,
 * on #d15c26) is 0.06 from the pot, and one blotched patch elsewhere on the pot took the whole pot, shadow and all, to
 * one colour. The shadow's mean lies at its own colour and the image steps across its edge, so it is a fill; a shade
 * between the two that noise splits lies near the middle, and a fade's bands run into each other without a step (a
 * soft shadow's bands stayed four fills where they had been two).
 */
function* realPieces(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, a: number, b: number, la: Rgb, lb: Rgb, of: Int32Array[], inPair: (j: number) => boolean): Pauses<Uint8Array> {
  const real = new Uint8Array(labels.length)
  const seen = new Uint8Array(labels.length)
  const d = [lb[0] - la[0], lb[1] - la[1], lb[2] - la[2]]
  const dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
  const stack: number[] = []
  const sum = [0, 0, 0]
  // The piece being measured, kept between calls so a large one pauses part way (see pause.ts):
  // walking it (1), going round its outline (2), or neither (0); how far through it, and what its outline holds so far.
  const piece = { phase: 0, k: 0, o: 0, step: 0, edges: 0, around: 0 }
  for (const l of [a, b])
    for (let k = 0; k < of[l].length || piece.phase; ) {
      k = piecesFrom(l, k)
      yield
    }
  return real

  /** How far along the way from colour `l` to the other the pixel `i` lies. */
  function along(i: number, l: number) {
    const q = oklab([rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]])
    const v = ((q[0] - la[0]) * d[0] + (q[1] - la[1]) * d[1] + (q[2] - la[2]) * d[2]) / dd
    return l === b ? 1 - v : v
  }

  /** Measures the pieces of `l` seeded from `of[l][from]` on, for about EVERY pixels; where it stopped. A plain function (see pause.ts). */
  function piecesFrom(l: number, from: number) {
    let budget = EVERY + 1
    let next = from
    let { phase, k, o, step, edges, around } = piece
    while (budget > 0) {
      if (!phase) {
        if (next >= of[l].length) break
        const seed = of[l][next++]
        budget--
        if (seen[seed] || !inPair(seed)) continue
        stack.length = 0
        stack.push(seed)
        seen[seed] = 1
        sum[0] = sum[1] = sum[2] = 0
        phase = 1
        k = 0
      }
      if (phase === 1) {
        for (; k < stack.length && budget > 0; k++, budget--) {
          const i = stack[k]
          const x = i % w
          for (let c = 0; c < 3; c++) sum[c] += rgba[i * 4 + c]
          for (let q = 0; q < 4; q++) {
            const j = q === 0 ? (x < w - 1 ? i + 1 : -1) : q === 1 ? (i + w < w * h ? i + w : -1) : q === 2 ? (x > 0 ? i - 1 : -1) : i - w
            if (j >= 0 && !seen[j] && labels[j] === l && inPair(j)) (seen[j] = 1), stack.push(j)
          }
        }
        if (k < stack.length) break
        phase = 0
        const n = stack.length
        if (n < REAL_AREA) continue
        const m = oklab([sum[0] / n, sum[1] / n, sum[2] / n])
        // How far along the way from its own colour to the other the piece's mean lies.
        let t = ((m[0] - la[0]) * d[0] + (m[1] - la[1]) * d[1] + (m[2] - la[2]) * d[2]) / dd
        if (l === b) t = 1 - t
        if (t > REAL_SHARE) continue
        // And it meets the other colour at a step, where a fade's bands run into each other.
        o = l === a ? b : a
        phase = 2
        k = step = edges = around = 0
      }
      for (; k < stack.length && budget > 0; k++, budget--) {
        const i = stack[k]
        const x = i % w
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx
          const j = i + dx + dy * w
          // Its whole outline, to see how much of it lies beside the other color.
          if (nx < 0 || nx >= w || j < 0 || j >= w * h || labels[j] !== l) around++
          if (nx < 0 || nx >= w || j < 0 || j >= w * h || labels[j] !== o || !inPair(j)) continue
          // Two pixels in on each side where there are two, past the soft pixel at the edge.
          const x2 = x - dx
          const i2 = i - dx - dy * w
          const inner = x2 >= 0 && x2 < w && i2 >= 0 && i2 < w * h && labels[i2] === l ? i2 : i
          const x3 = nx + dx
          const j2 = j + dx + dy * w
          const outer = x3 >= 0 && x3 < w && j2 >= 0 && j2 < w * h && labels[j2] === o ? j2 : j
          step += along(outer, l) - along(inner, l)
          edges++
        }
      }
      if (k < stack.length) break
      phase = 0
      if (edges && step / edges < (edges <= REAL_BESIDE * around ? REAL_SOFT : REAL_STEP)) continue
      for (const i of stack) real[i] = 1
    }
    Object.assign(piece, { phase, k, o, step, edges, around })
    return next
  }
}

/**
 * The two fills either side of a fringe differ by at least this much in brightness, or in one chroma channel (0–255). At 48, what an edge read
 * between pixels needs, a dark olive leaf on a terracotta pot (39 apart) was left out and kept a notch in its edge.
 */
const FRINGE_CONTRAST = 32
/** A fringe pixel's brightness and its two chroma channels lie between the two fills', give or take this (0–255): a mix of them, not a third colour. */
const FRINGE_MARGIN = 12
/** The fills are found within this many pixels either way: a JPEG spreads an edge's colour over two or three. */
const FRINGE_REACH = 2
/** And each goes on for this many pixels more: an edge has a fill each side, where a ramp's thin bands follow one another. */
const FRINGE_DEEP = 2
/** A pixel within this much (per channel) of its own palette colour is that colour, not a blend: a thin line in a colour between its neighbours stays. */
const FRINGE_OWN = 16
const FRINGE_DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]] as const

/**
 * JPEGs: the blend between two fills, labelled as a third colour, goes to the two fills pixel by pixel. A JPEG keeps
 * colour at half resolution and brightness at full, so where dark green meets orange the pixels beside the edge come
 * out brown: nearest the palette's brown, in a fringe none to two pixels wide. `mergeSpecks` and `mergeSlivers`
 * folded each piece of it whole into whichever fill its colour was nearer, so the edge stepped in and out by the
 * fringe's width (a leaf's edge on a terracotta pot was ragged, its stem knotted). Brightness says where the edge
 * is: a pixel with a fill each side (FRINGE_REACH, FRINGE_DEEP), the two FRINGE_CONTRAST apart, whose own colour
 * lies between theirs in brightness and in both chroma channels (FRINGE_MARGIN) and is not solidly its label's
 * (FRINGE_OWN), takes the fill it is nearer in brightness. Two fills as bright as each other but FRINGE_CONTRAST
 * apart in a chroma channel (a mid-green leaf on the same pot, 14 apart in brightness and 67 in red-difference) are
 * told by all three channels together: coarser, since the colour is at half resolution, but the leaf's edge no
 * longer steps by the fringe's width. Of several such pairs around it, the one with most contrast.
 * Not painted lines marked in `lines`, and not images saved without loss, whose blends `labelPalette` reads exactly.
 */
function* splitFringes(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], lines?: ArrayLike<number>): Pauses<void> {
  // Each colour as brightness and the two chroma channels a JPEG stores.
  const ycc = (r: number, g: number, b: number): Rgb => [0.299 * r + 0.587 * g + 0.114 * b, -0.169 * r - 0.331 * g + 0.5 * b, 0.5 * r - 0.419 * g - 0.081 * b]
  const of = colors.map((c, l) => (c && drawn[l] ? ycc(...hexToRgb(c)) : null))
  const rgbs = colors.map((c, l) => (c && drawn[l] ? hexToRgb(c) : null))
  const from = labels.slice()
  // Row by row, in a plain function (see pause.ts).
  yield* rows(0, h, (y) => {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const c = from[i]
      if (!of[c] || lines?.[i]) continue
      const own = rgbs[c]!
      if (Math.abs(rgba[i * 4] - own[0]) <= FRINGE_OWN && Math.abs(rgba[i * 4 + 1] - own[1]) <= FRINGE_OWN && Math.abs(rgba[i * 4 + 2] - own[2]) <= FRINGE_OWN) continue
      const p = ycc(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])
      let best = -1
      let bestContrast = 0
      for (const [dx, dy] of FRINGE_DIRS) {
        // The first other colour each way, within reach.
        const side = (sx: number, sy: number) => {
          for (let k = 1; k <= FRINGE_REACH; k++) {
            const nx = x + sx * k
            const ny = y + sy * k
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) return -1
            const l = from[ny * w + nx]
            if (l === c) continue
            // And it goes on being that colour: an edge has a fill each side, a ramp's bands follow one another.
            for (let m = 1; m <= FRINGE_DEEP; m++) {
              const fx = nx + sx * m
              const fy = ny + sy * m
              if (fx < 0 || fy < 0 || fx >= w || fy >= h || from[fy * w + fx] !== l) return -1
            }
            return l
          }
          return -1
        }
        const a = side(dx, dy)
        const b = a < 0 ? -1 : side(-dx, -dy)
        if (a < 0 || b < 0 || a === b) continue
        const A = of[a]
        const B = of[b]
        if (!A || !B) continue
        // Brightness, or where the two are as bright (a green leaf on terracotta), the chroma channel they differ most in.
        const light = Math.abs(A[0] - B[0])
        const contrast = Math.max(light, Math.abs(A[1] - B[1]), Math.abs(A[2] - B[2]))
        if (contrast < FRINGE_CONTRAST || contrast <= bestContrast) continue
        let blend = true
        for (let k = 0; k < 3; k++) if (p[k] < Math.min(A[k], B[k]) - FRINGE_MARGIN || p[k] > Math.max(A[k], B[k]) + FRINGE_MARGIN) blend = false
        if (!blend) continue
        bestContrast = contrast
        if (light >= FRINGE_CONTRAST) best = Math.abs(p[0] - A[0]) <= Math.abs(p[0] - B[0]) ? a : b
        else {
          // By all three channels together: which fill it lies nearer along the line between them.
          let dot = 0
          let len = 0
          for (let k = 0; k < 3; k++) (dot += (p[k] - A[k]) * (B[k] - A[k])), (len += (B[k] - A[k]) ** 2)
          best = dot <= len / 2 ? a : b
        }
      }
      if (best >= 0) labels[i] = best
    }
  })
}

/** An edge pixel moves across when it lies no further than this (0–1) of the way in brightness from the fill beside it to its own. */
const EDGE_NEAR = 0.4
/** The fill it moves to goes on this many pixels from it, and its own this many past it: an edge between two fills, not a thin line's side. */
const EDGE_INTO = 3
const EDGE_OWN = 2
/** And five of the eight around it are its own: a straight stretch of edge, not a corner, a line's end or the step of a slanted line two pixels wide. */
const EDGE_AROUND = 5

/**
 * JPEGs: the last pixel of an edge goes to the fill it is as bright as. `splitFringes` shares out a blend that got a
 * third color; a blend labelled as one of the two fills themselves, or a piece of fringe that the specks pass folded
 * whole into the fill of nearer color, stays where it fell. A saucer's rim (4 px, orange) ended against a dark
 * leaf: an 8 px block's edge left one column inside the leaf brownish, labelled like the rim, and the rim cut a
 * notch one to two pixels deep into the leaf's edge. After the clean-up, where a pixel has another fill beside it
 * that goes on EDGE_INTO pixels and its own goes on EDGE_OWN past it, the two FRINGE_CONTRAST apart in brightness,
 * and the pixel lies within EDGE_NEAR of the way from the other fill to its own, it is the other's. One pixel, once:
 * the fitted edge is then read between pixels as before.
 * Not painted lines marked in `lines`, and not images saved without loss.
 */
export function settleEdges(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], drawn: boolean[], lines?: ArrayLike<number>) {
  const light = colors.map((c, l) => {
    if (!c || !drawn[l]) return -1
    const [r, g, b] = hexToRgb(c)
    return 0.299 * r + 0.587 * g + 0.114 * b
  })
  const from = labels.slice()
  // The eight around a pixel, in a ring: each beside the next.
  const AROUND = [-w - 1, -w, -w + 1, 1, w + 1, w, w - 1, -1]
  for (let y = EDGE_INTO; y < h - EDGE_INTO; y++)
    for (let x = EDGE_INTO; x < w - EDGE_INTO; x++) {
      const i = y * w + x
      const own = from[i]
      if (light[own] < 0 || lines?.[i]) continue
      for (const d of [1, -1, w, -w]) {
        const other = from[i - d]
        if (other === own || light[other] < 0 || Math.abs(light[other] - light[own]) < FRINGE_CONTRAST) continue
        let goesOn = true
        for (let k = 2; k <= EDGE_INTO && goesOn; k++) if (from[i - k * d] !== other) goesOn = false
        for (let k = 1; k <= EDGE_OWN && goesOn; k++) if (from[i + k * d] !== own) goesOn = false
        if (!goesOn) continue
        // Where a third fill meets the two, the pixel is at their junction, and moving it puts a jog there: only a spur's
        // tip goes. Elsewhere, only a pixel on a straight stretch of the edge.
        let third = false
        let around = 0
        for (const q of AROUND) {
          if (from[i + q] === own) around++
          else if (from[i + q] !== other) third = true
        }
        if (third ? +(from[i - 1] === own) + +(from[i + 1] === own) + +(from[i - w] === own) + +(from[i + w] === own) > 1 : around < EDGE_AROUND) continue
        // Its own fill stays in one piece without it: a thin line's pixel, which holds the line together, does not go.
        let runs = 0
        for (let k = 0; k < 8; k++) {
          if (from[i + AROUND[k]] !== own || from[i + AROUND[(k + 7) % 8]] === own) continue
          // A run of its own starts here; one that is a lone corner touches the pixel at a point only.
          if (k % 2 === 1 || from[i + AROUND[(k + 1) % 8]] === own) runs++
        }
        if (runs > 1) continue
        const p = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
        if ((p - light[other]) / (light[own] - light[other]) < EDGE_NEAR) {
          labels[i] = other
          break
        }
      }
    }
}

/** A line of ink in a photo is no wider than this, in pixels (a 2048 px drawing's outline was 9–11); more in a larger image, in step with its long edge. */
const SHADE_LINE_WIDEST = 16
const SHADE_LINE_AT = 2048
/**
 * This share of a line's region is thin, long parts: an outline's were
 * 0.66–1, a drawing's fills 0–0.1, a cat's fur 0.33. (Its own number, not
 * Outline art's LINE_SHARE, which the fur passes.)
 */
const SHADE_LINE_SHARE = 0.5
/**
 * The colours a line's region holds are no further apart than this (OKLab):
 * an outline's five near-blacks were 0.078 end to end. Past it the chain is a
 * ramp, shading along a thin feature (a bar from #1e1e1e to #3c3c3c is 0.12),
 * however evenly its pixels sit around their mean.
 */
const SHADE_EXTENT = 0.1
/** Pixels further than this (OKLab) from their region's mean are another shade: a drawing's two tints of shading were 0.05 apart. */
const SHADE_SPREAD = 0.05
/** One shade has at most this share of such pixels: ink's anti-aliased rims gave 0.03–0.05, a cat's fur 0.3–0.5. */
const SHADE_STRAYS = 0.2

/**
 * Photos (Poster): a line drawn in one ink takes one colour, end to end.
 * `settleClosePairs` settles two clusters at a time, so of the five an outline
 * was blotched with, each stretch went to whichever of its two was nearer: the
 * line came out in two or three near-blacks, lengths of each side by side,
 * with a kink where each seam met the line's edge and a step in its width
 * (each claims the soft rim differently). Here the blotched regions of every
 * close pair are joined where they overlap, so a chain of clusters along one
 * line is one region, and the region takes the colour, of those it holds,
 * nearest its mean. A chain can also drift a long way (a cat's fur ran through
 * 17 clusters, a pot's two tints through the one between them), so only a
 * region that is a line settles: SHADE_LINE_SHARE of it in thin, long parts,
 * its colours within SHADE_EXTENT of each other, and its pixels one shade
 * (SHADE_STRAYS). The rest is left to `settleClosePairs`.
 */
function* settleLines(labels: Int32Array, rgba: ArrayLike<number>, w: number, h: number, colors: string[], lines?: ArrayLike<number>): Pauses<void> {
  const labs = colors.map((c) => (c ? oklab(hexToRgb(c)) : null))
  const dist = (a: Rgb, b: Rgb) => hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
  const of = pixelsOf(labels, colors.length)
  const reached = new Int32Array(labels.length)
  // The region each pixel is joined into (union-find); -1 while it is in none.
  const parent = new Int32Array(labels.length).fill(-1)
  const find = (i: number) => {
    let r = i
    while (parent[r] !== r) r = parent[r]
    while (parent[i] !== r) {
      const next = parent[i]
      parent[i] = r
      i = next
    }
    return r
  }
  let pair = 0
  let any = false
  for (let a = 0; a < colors.length; a++)
    for (let b = a + 1; b < colors.length; b++) {
      const la = labs[a]
      const lb = labs[b]
      if (!la || !lb || !of[a].length || !of[b].length || dist(la, lb) >= PHOTO_CLOSE_PAIR || la[0] >= CLOSE_PALE || lb[0] >= CLOSE_PALE) continue
      pair++
      const inPair = (j: number) => (labels[j] === a || labels[j] === b) && !lines?.[j]
      const region = new Int32Array(of[a].length + of[b].length)
      // The region being walked, kept between calls so a large one pauses part way (see pause.ts).
      const walking = { open: false, n: 0, k: 0, na: 0, edges: 0 }
      /** Joins the regions seeded from `seeds[from]` on, for about EVERY pixels; where it stopped. A plain function (see pause.ts). */
      const joinFrom = (seeds: Int32Array, from: number) => {
        const p = pair
        let budget = EVERY + 1
        let next = from
        let { open, n, k, na, edges } = walking
        while (budget > 0) {
          if (!open) {
            if (next >= seeds.length) break
            const seed = seeds[next++]
            budget--
            if (reached[seed] === p || lines?.[seed]) continue
            n = 0
            region[n++] = seed
            reached[seed] = p
            k = na = edges = 0
            open = true
          }
          for (; k < n && budget > 0; k++, budget--) {
            const i = region[k]
            const x = i % w
            if (labels[i] === a) na++
            const right = x < w - 1 ? i + 1 : -1
            const down = i + w < w * h ? i + w : -1
            if (right >= 0 && inPair(right) && labels[right] !== labels[i]) edges++
            if (down >= 0 && inPair(down) && labels[down] !== labels[i]) edges++
            if (right >= 0 && reached[right] !== p && inPair(right)) (reached[right] = p), (region[n++] = right)
            if (down >= 0 && reached[down] !== p && inPair(down)) (reached[down] = p), (region[n++] = down)
            if (x > 0 && reached[i - 1] !== p && inPair(i - 1)) (reached[i - 1] = p), (region[n++] = i - 1)
            if (i >= w && reached[i - w] !== p && inPair(i - w)) (reached[i - w] = p), (region[n++] = i - w)
          }
          if (k < n) break
          open = false
          const nb = n - na
          if (!na || !nb || edges <= PHOTO_INTERLEAVED * Math.min(na, nb)) continue
          any = true
          let root = -1
          for (let j = 0; j < n; j++) {
            const i = region[j]
            if (parent[i] < 0) parent[i] = root < 0 ? (root = i) : root
            else {
              const r = find(i)
              if (root < 0) root = r
              else if (r !== root) parent[r] = root
            }
          }
        }
        Object.assign(walking, { open, n, k, na, edges })
        return next
      }
      for (const seeds of [of[a], of[b]])
        for (let k = 0; k < seeds.length || walking.open; ) {
          k = joinFrom(seeds, k)
          yield
        }
    }
  if (!any) return
  yield
  // Number the joined regions, with the colours each holds. Two colours are one pair's region, which `settleClosePairs` settles the same way.
  const { part, has } = numbered()
  // Measure each: its area, how much of it is thin and long, its mean colour, the pixels far from that.
  const np = has.length
  yield
  const { thin } = yield* thinPartSteps(part, w, h, (l) => l >= 0, Math.max(SHADE_LINE_WIDEST, Math.round((SHADE_LINE_WIDEST * Math.max(w, h)) / SHADE_LINE_AT)))
  yield
  settle()

  // The loops, in plain functions (see pause.ts).

  function numbered() {
    const ids = new Map<number, number>()
    const has: Set<number>[] = []
    const part = new Int32Array(labels.length).fill(VOID)
    for (let i = 0; i < labels.length; i++) {
      if (parent[i] < 0) continue
      const r = find(i)
      let id = ids.get(r)
      if (id === undefined) ids.set(r, (id = has.push(new Set()) - 1))
      part[i] = id
      has[id].add(labels[i])
    }
    for (let i = 0; i < labels.length; i++) if (part[i] !== VOID && has[part[i]].size < 3) part[i] = VOID
    return { part, has }
  }

  /** Each line, measured, to the colour of its own it is nearest. */
  function settle() {
    const area = new Int32Array(np)
    const inLines = new Int32Array(np)
    const sum = new Float64Array(np * 3)
    for (let i = 0; i < labels.length; i++) {
      const c = part[i]
      if (c < 0) continue
      area[c]++
      if (thin[i]) inLines[c]++
      for (let k = 0; k < 3; k++) sum[c * 3 + k] += rgba[i * 4 + k]
    }
    const extent = (held: Set<number>) => {
      let most = 0
      for (const p of held) for (const q of held) if (p < q) most = Math.max(most, dist(labs[p]!, labs[q]!))
      return most
    }
    const line = Array.from(area, (n, c) => n > 0 && inLines[c] >= SHADE_LINE_SHARE * n && extent(has[c]) <= SHADE_EXTENT)
    const means = Array.from(area, (n, c) => oklab([sum[c * 3] / n, sum[c * 3 + 1] / n, sum[c * 3 + 2] / n]))
    const strays = new Int32Array(np)
    for (let i = 0; i < labels.length; i++) {
      const c = part[i]
      if (c >= 0 && line[c] && dist(oklab([rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]]), means[c]) > SHADE_SPREAD) strays[c]++
    }
    const to = new Int32Array(np).fill(-1)
    for (let c = 0; c < np; c++) {
      if (!line[c] || strays[c] > SHADE_STRAYS * area[c]) continue
      let nearest = Infinity
      for (const l of [...has[c]].sort((p, q) => p - q)) {
        const d = dist(means[c], labs[l]!)
        if (d < nearest) (nearest = d), (to[c] = l)
      }
    }
    for (let i = 0; i < labels.length; i++) {
      const c = part[i]
      if (c >= 0 && to[c] >= 0) labels[i] = to[c]
    }
  }
}

/** The pixels among `all` labelled `l`, in order. */
function labelled(all: Int32Array, labels: Int32Array, l: number) {
  let n = 0
  for (let k = 0; k < all.length; k++) if (labels[all[k]] === l) n++
  const out = new Int32Array(n)
  for (let k = 0, m = 0; k < all.length; k++) if (labels[all[k]] === l) out[m++] = all[k]
  return out
}

/** Each label's pixels, in order. */
function pixelsOf(labels: Int32Array, nl: number) {
  const count = new Int32Array(nl)
  for (let i = 0; i < labels.length; i++) count[labels[i]]++
  const of = Array.from(count, (n) => new Int32Array(n))
  count.fill(0)
  for (let i = 0; i < labels.length; i++) of[labels[i]][count[labels[i]]++] = i
  return of
}

/**
 * 4-connected components of equal labels (two-pass union-find, linear time).
 * `keep` decides which labels count as regions; the rest are VOID.
 */
function components(labels: Int32Array, w: number, h: number, keep: (label: number) => boolean) {
  const n = w * h
  const parent = new Int32Array(n)
  const kept = new Uint8Array(n)
  const find = (i: number) => {
    let r = i
    while (parent[r] !== r) r = parent[r]
    while (parent[i] !== r) {
      const next = parent[i]
      parent[i] = r
      i = next
    }
    return r
  }
  // Labels are small integers (palette indices), so `keep` is tabulated once.
  let maxLabel = 0
  for (let i = 0; i < n; i++) if (labels[i] > maxLabel) maxLabel = labels[i]
  const keepLabel = new Uint8Array(maxLabel + 1)
  for (let l = 0; l <= maxLabel; l++) keepLabel[l] = keep(l) ? 1 : 0
  // The pixel before's root, as its step left it: nothing is joined in between, so it's still a root.
  let leftRoot = -1
  for (let i = 0, x = 0; i < n; i++, x = x === w - 1 ? 0 : x + 1) {
    const l = labels[i]
    if (!keepLabel[l]) continue
    kept[i] = 1
    parent[i] = i
    const left = x > 0 && kept[i - 1] && labels[i - 1] === l ? leftRoot : -1
    const up = i >= w && kept[i - w] && labels[i - w] === l ? find(i - w) : -1
    if (left >= 0 && up >= 0) {
      const r = Math.min(left, up)
      parent[left] = r
      parent[up] = r
      parent[i] = r
    } else if (left >= 0) parent[i] = left
    else if (up >= 0) parent[i] = up
    leftRoot = parent[i]
  }
  // Every parent is at or before its child (unions keep the smaller root), so a
  // root is its component's first pixel, and in scan order a pixel's parent
  // already has its id: no second round of finds.
  const comp = new Int32Array(n)
  const compLabel: number[] = []
  const compArea: number[] = []
  for (let i = 0; i < n; i++) {
    if (!kept[i]) {
      comp[i] = VOID
      continue
    }
    const r = parent[i]
    let id: number
    if (r === i) {
      id = compLabel.length
      compLabel.push(labels[i])
      compArea.push(0)
    } else id = comp[r]
    comp[i] = id
    compArea[id]++
  }
  return { comp, compLabel, compArea }
}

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

/** `mergeSpecks` as steps, pausing after each pass (see pause.ts). */
function* mergeSpeckSteps(labels: Int32Array, w: number, h: number, minArea: number, labs?: (Rgb | null)[], photo = false, marks?: Marks, sizes = CLEAN_PX): Pauses<void> {
  if (minArea <= 1) return
  for (let pass = 0; pass < 8; pass++, yield) if (!mergeSpecksOnce(labels, w, h, minArea, labs, photo, marks, sizes)) return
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
/** A photo's spot stands out from this (OKLab): a jay's eye glint, grey on slate, is 0.25 from the eye. */
const GLINT_CONTRAST = 0.2
/**
 * Photos: a small spot that stands out from what's around it, kept whole.
 *
 * Quantized to a couple of dozen clusters, a small spot is a core in its own
 * colour inside a ring of blends with its surroundings, each a speck. Speck
 * by speck the core joined the ring (the nearest colour) and the ring joined
 * what's around, so a bird's eye lost its glint (7 × 9 px in a 1024 px
 * trace) and looked dead. Here a group of touching specks that is itself
 * speck-sized takes the colour of its core, the piece furthest from every
 * larger region beside the group, when that is past GLINT_CONTRAST: one
 * region, which mergeSpecks then keeps as it keeps a letter on paper.
 */
function* keepGlints(labels: Int32Array, w: number, h: number, minArea: number, labs: (Rgb | null)[], sizes = CLEAN_PX): Pauses<void> {
  if (minArea <= 1) return
  const { comp, compLabel, compArea } = components(labels, w, h, () => true)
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
  settle()

  // The loops, in plain functions (see pause.ts).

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
      if (parts.length < 2 || !around || parts.some((c) => open.has(c)) || area[g] >= minArea || area[g] < Math.max(sizes.speckMin, minArea * SPECK_SHAPE)) continue
      let core = -1
      let most = GLINT_CONTRAST
      for (const c of parts) {
        const mine = labs[compLabel[c]]
        if (!mine || compArea[c] < sizes.speckMin) continue
        let near = Infinity
        for (const l of around) {
          const lab = labs[l]
          if (lab) near = Math.min(near, hypot3(lab[0] - mine[0], lab[1] - mine[1], lab[2] - mine[2]))
        }
        if (near < Infinity && near > most && !between(mine, [...around], labs)) (most = near), (core = c)
      }
      if (core >= 0) for (const c of parts) to[c] = compLabel[core]
    }
    for (let i = 0; i < w * h; i++) if (comp[i] !== VOID && to[comp[i]] >= 0) labels[i] = to[comp[i]]
  }
}

/** One pass of mergeSpecks; false when there was nothing left to merge. */
function mergeSpecksOnce(labels: Int32Array, w: number, h: number, minArea: number, labs?: (Rgb | null)[], photo = false, marks?: Marks, sizes = CLEAN_PX) {
  const { comp, compArea } = components(labels, w, h, () => true)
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
    let joined = 0
    for (let k = begin; k < end; k++) {
      const i = pixels[k]
      const x = i % w
      const y = (i - x) / w
      const vote = (j: number) => {
        const l = labels[j]
        if (l !== own) votes.set(l, (votes.get(l) ?? 0) + 1)
        else if (comp[j] !== id) joined++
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
    if (joined && labs && !photo) continue
    // A mark on one colour that stands out from it: a dot, an eye, a faint line. Kept when it is as long as a speck
    // is wide, or (a dot) from a share of the speck size, so raising Speckle still clears dust and small text.
    if (marks && votes.size === 1 && labs?.[own] && labs[votes.keys().next().value!]) {
      const piece = Array.from(pixels.subarray(begin, end))
      const area = standsOut(labels, marks, w, h, piece, votes.keys().next().value!)
      // Measured at the size it is traced at, not grown with the enlargement: enlarging must never lose a mark.
      const traced = minArea / sizes.k ** 2
      if (area > 0 && (extent(piece, w) >= Math.sqrt(traced) || area >= Math.max(DOT_MIN, traced * DOT_SHAPE))) continue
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
      for (const [l, v] of votes) {
        const d = far(l)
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
type CleanSizes = typeof CLEAN_PX

/**
 * The clean-up's sizes grow with an enlargement up to this, Fine detail's 2×. Further is a small image (under 512 px)
 * the app enlarged to 1024 px, up to 8×, and blurred by half the factor: its marks come out faint and soft, and sizes
 * grown with it lost them. Traced from 400 px (2.56×) the card kept 41 / 32 / 31 features with Logo where it kept
 * 46 / 32 / 33 before (49 / 34 / 33 with the sizes as traced), a 96 px icon lost a 3 × 2 mark across an edge, and 225
 * letters from 128 px took 5.1 s against 2.5 (2.1 s as traced). Grown at most 2× still lost features (the card from
 * 256 px: 5 / 6 / 7 against 10 / 8 / 6), so past 2× the sizes stay as traced.
 */
const GROWN_MOST = 2

/** The clean-up's sizes in the pixels of a drawing enlarged `scale` times. */
function sizesAt(scale = 1): CleanSizes {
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
function* mergeSlivers(labels: Int32Array, w: number, h: number, labs: (Rgb | null)[], lines?: ArrayLike<number>, marks?: Marks, sizes = CLEAN_PX): Pauses<void> {
  for (let pass = 0; pass < 4; pass++) {
    yield
    const { comp, compArea } = components(labels, w, h, () => true)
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
    if (!merge()) return
  }
}

/** A part of a region is thin enough to be a line up to this wide (px), times `scale`. */
const LINE_WIDEST = 8
/** And long enough: at least this many times as long as it is wide, so a dot stays a shape. */
const LINE_LENGTH = 3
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
 * The thin, long parts of the `keep` labels' 4-connected regions, as a mask,
 * and their thick parts. A pixel is thick when it lies within a disc wider
 * than `widest` that fits inside its region (a solid area, a dot, a heading's
 * strokes); what remains of each region falls into parts, and a part is thin
 * when no wider than `widest` and at least LINE_LENGTH times as long as wide.
 * So an outline that runs into a solid area of the same ink is still a line.
 * Depths are in thirds of a pixel, by a 3-4 chamfer distance from the edge.
 */
function thinParts(labels: Int32Array, w: number, h: number, keep: (label: number) => boolean, widest: number) {
  return finish(thinPartSteps(labels, w, h, keep, widest))
}

/** `thinParts` as steps, pausing between its passes (see pause.ts). */
function* thinPartSteps(labels: Int32Array, w: number, h: number, keep: (label: number) => boolean, widest: number) {
  const n = w * h
  // Regions by label: the distances step diagonally too, so pixels of one
  // colour touching only at a corner count as one region here, which is close enough.
  const comp = new Int32Array(n)
  kept()
  yield
  const depth = chamfer(comp, w, h, 1)
  yield
  // A width of 2·depth/3 − 1: an edge pixel is 1 deep, a 3 px line's middle 2.
  const core = 1.5 * (widest + 1)
  const reach = new Int32Array(n)
  deep()
  chamfer(comp, w, h, -1, reach)
  yield
  return split()

  // The loops, in plain functions (see pause.ts).

  function kept() {
    for (let i = 0; i < n; i++) comp[i] = keep(labels[i]) ? labels[i] : VOID
  }

  function deep() {
    for (let i = 0; i < n; i++) if (comp[i] !== VOID && depth[i] > core) reach[i] = depth[i]
  }

  function split() {
    const thick = new Uint8Array(n)
    const rest = new Int32Array(n).fill(-1)
    for (let i = 0; i < n; i++) {
      if (comp[i] === VOID) continue
      if (reach[i] > 0) thick[i] = 1
      else rest[i] = labels[i]
    }
    const parts = components(rest, w, h, (l) => l >= 0)
    const deepest = new Int32Array(parts.compArea.length)
    for (let i = 0; i < n; i++) if (parts.comp[i] !== VOID && depth[i] > deepest[parts.comp[i]]) deepest[parts.comp[i]] = depth[i]
    const thinPart = deepest.map((d, id) => {
      const wide = (2 * d) / 3 - 1
      return wide <= widest && parts.compArea[id] >= LINE_LENGTH * wide ** 2 ? 1 : 0
    })
    const thin = new Uint8Array(n)
    for (let i = 0; i < n; i++) if (parts.comp[i] !== VOID && thinPart[parts.comp[i]]) thin[i] = 1
    return { thin, thick }
  }
}

/**
 * A 3-4 chamfer pass over `comp`'s regions, two sweeps. With `sign` 1 it is
 * each pixel's distance in from its region's edge; with −1 it spreads `into`
 * outwards, falling by the distance, so each pixel gets the most any pixel
 * reaches it with (a disc of that radius round each start).
 */
function chamfer(comp: Int32Array, w: number, h: number, sign: 1 | -1, into?: Int32Array) {
  const n = w * h
  const d = into ?? new Int32Array(n)
  if (!into)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x
        const c = comp[i]
        const edge = c === VOID || x === 0 || y === 0 || x === w - 1 || y === h - 1 || comp[i - 1] !== c || comp[i + 1] !== c || comp[i - w] !== c || comp[i + w] !== c
        d[i] = edge ? 3 : 1 << 30
      }
  // In from the edge: the least of each neighbour plus the step. Out from the
  // starts: the most of each neighbour less it, which is the same negated.
  const s = sign
  for (let i = 0; i < n; i++) d[i] *= s
  const sweep = (i: number, j: number, step: number) => {
    const c = comp[i]
    if (c !== VOID && comp[j] === c) {
      const v = d[j] + step
      if (v < d[i]) d[i] = v
    }
  }
  for (let y = 1; y < h - 1; y++)
    for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
      sweep(i, i - 1, 3)
      sweep(i, i - w, 3)
      sweep(i, i - w - 1, 4)
      sweep(i, i - w + 1, 4)
    }
  for (let y = h - 2; y > 0; y--)
    for (let x = w - 2, i = y * w + x; x > 0; x--, i--) {
      sweep(i, i + 1, 3)
      sweep(i, i + w, 3)
      sweep(i, i + w + 1, 4)
      sweep(i, i + w - 1, 4)
    }
  for (let i = 0; i < n; i++) d[i] *= s
  return d
}

/**
 * Outline art's lines. Finds the colours that are mostly thin, long parts (an
 * outline 3 px wide), traces those parts down their middle as strokes (one
 * path a colour, at the width measured from its ink), and hands their pixels
 * to the shapes either side, which meet under the line's middle. The paper is
 * never a line, however thin its gaps.
 */
function strokesOf(rgba: ArrayLike<number>, labels: Int32Array, w: number, h: number, colors: string[], labs: (Rgb | null)[], drawn: boolean[], o: FitOptions & { scale?: number; closeGaps?: boolean }): InlayPath[] {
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

// ---- 3. Chains -------------------------------------------------------------------------

type Chain = {
  pts: Pt[]
  closed: boolean
  /** Region on the left / right walking from pts[0] (screen coordinates, y down). */
  left: number
  right: number
  /** Grid vertex ids of the two ends (equal for a closed chain). */
  from: number
  to: number
  /** Direction of the first and last crack, as unit steps. */
  first: Pt
  last: Pt
}

/**
 * Whether a chain runs along the image's edge, outside on one side: written as it is, straight through the image's
 * corners (#381). Fitted, a corner with a side of a pixel or three (shorter than the fitter measures a corner on)
 * was cut or rounded off, and the corner of the image was left in no shape.
 */
const alongFrame = (c: Chain, w: number, h: number) => (c.left === VOID || c.right === VOID) && c.pts.every((p) => p.x === 0 || p.y === 0 || p.x === w || p.y === h)

/** How long a chain is, in pixel edges: its points are where it turns, and every step is along the grid. */
const crackLength = (pts: Pt[]) => pts.reduce((n, p, k) => (k ? n + Math.abs(p.x - pts[k - 1].x) + Math.abs(p.y - pts[k - 1].y) : 0), 0)

function* findChains(comp: Int32Array, w: number, h: number): Pauses<Chain[]> {
  const C = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? VOID : comp[y * w + x])
  // Cracks: horizontal at (x, y) runs (x,y)→(x+1,y), between the pixels above and below;
  // vertical at (x, y) runs (x,y)→(x,y+1), between the pixels left and right.
  const W1 = w + 1
  const hEdge = new Uint8Array(W1 * (h + 1))
  const vEdge = new Uint8Array(W1 * (h + 1))
  // Row by row, in plain functions (see pause.ts).
  yield* rows(0, h + 1, (y) => {
    for (let x = 0; x < w; x++) if (C(x, y - 1) !== C(x, y)) hEdge[y * W1 + x] = 1
  })
  yield* rows(0, h, (y) => {
    for (let x = 0; x <= w; x++) if (C(x - 1, y) !== C(x, y)) vEdge[y * W1 + x] = 1
  })

  const degree = (x: number, y: number) =>
    (x > 0 && hEdge[y * W1 + x - 1] ? 1 : 0) + (x < w && hEdge[y * W1 + x] ? 1 : 0) + (y > 0 && vEdge[(y - 1) * W1 + x] ? 1 : 0) + (y < h && vEdge[y * W1 + x] ? 1 : 0)

  // Each step leaves vertex (x, y) in one of four directions.
  const DIRS: Pt[] = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 0, y: -1 },
  ]
  const has = (x: number, y: number, d: number) =>
    d === 0 ? x < w && hEdge[y * W1 + x] : d === 1 ? y < h && vEdge[y * W1 + x] : d === 2 ? x > 0 && hEdge[y * W1 + x - 1] : y > 0 && vEdge[(y - 1) * W1 + x]
  const take = (x: number, y: number, d: number) => {
    if (d === 0) hEdge[y * W1 + x] = 0
    else if (d === 1) vEdge[y * W1 + x] = 0
    else if (d === 2) hEdge[y * W1 + x - 1] = 0
    else vEdge[(y - 1) * W1 + x] = 0
  }
  // The regions either side of a step from (x, y) in direction d.
  const sides = (x: number, y: number, d: number): [number, number] =>
    d === 0 ? [C(x, y - 1), C(x, y)] : d === 1 ? [C(x, y), C(x - 1, y)] : d === 2 ? [C(x - 1, y), C(x - 1, y - 1)] : [C(x - 1, y - 1), C(x, y - 1)]

  const junction = new Uint8Array(W1 * (h + 1))
  yield* rows(0, h + 1, (y) => {
    for (let x = 0; x <= w; x++) if (degree(x, y) >= 3) junction[y * W1 + x] = 1
  })

  const chains: Chain[] = []
  const walk = (sx: number, sy: number, d0: number) => {
    const [left, right] = sides(sx, sy, d0)
    const pts: Pt[] = [{ x: sx, y: sy }]
    let x = sx
    let y = sy
    let d = d0
    let last = d0
    for (;;) {
      take(x, y, d)
      x += DIRS[d].x
      y += DIRS[d].y
      last = d
      if (junction[y * W1 + x] || (x === sx && y === sy)) break
      // A plain boundary vertex has exactly one other crack; prefer going straight, then either turn.
      const next = [d, (d + 1) % 4, (d + 3) % 4].find((k) => has(x, y, k))
      if (next === undefined) break
      // Keep only the corners of the staircase: straight runs need no inner points.
      if (next !== d) pts.push({ x, y })
      d = next
    }
    const closed = x === sx && y === sy && !junction[sy * W1 + sx]
    if (!closed) pts.push({ x, y })
    chains.push({ pts, closed, left, right, from: sy * W1 + sx, to: y * W1 + x, first: DIRS[d0], last: DIRS[last] })
  }

  yield* rows(0, h + 1, (y) => {
    for (let x = 0; x <= w; x++) {
      if (!junction[y * W1 + x]) continue
      for (let d = 0; d < 4; d++) while (has(x, y, d)) walk(x, y, d)
    }
  })
  // What is left are closed loops with no junction on them.
  yield* rows(0, h + 1, (y) => {
    for (let x = 0; x < w; x++) if (hEdge[y * W1 + x]) walk(x, y, 0)
  })
  yield* rows(0, h, (y) => {
    for (let x = 0; x <= w; x++) if (vEdge[y * W1 + x]) walk(x, y, 1)
  })
  return chains
}

// ---- 5. Outlines ----------------------------------------------------------------------

type Oriented = Chain & { cubics: Cubic[]; reversed: boolean; /** Index in the fitted chains. */ i: number }

const reverse = (cubics: Cubic[]): Cubic[] => cubics.map(([a, b, c, d]) => [d, c, b, a] as Cubic).reverse()

/** A region's closed loop: its fitted subpath, signed area, whether VOID is across any of it, and its exact pixel-crack outline. */
type Loop = { sub: Subpath; area: number; touchesVoid: boolean; pts: Pt[]; across: Set<number>; chains: Oriented[] }
/** The region on the far side of a chain, as this region walks it. */
const across = (c: Oriented) => (c.reversed ? c.left : c.right)

/**
 * Join a region's chains into closed loops, each walked with the region on its
 * left, with each loop's signed area and whether anything across it is VOID.
 */
function assemble(chains: Oriented[]): Loop[] {
  const subs: Loop[] = []
  const open: Oriented[] = []
  for (const c of chains) {
    if (c.closed) subs.push(loopOf(c.cubics, across(c) === VOID, c.pts, new Set([across(c)]), [c]))
    else open.push(c)
  }
  const start = (c: Oriented) => (c.reversed ? c.to : c.from)
  const end = (c: Oriented) => (c.reversed ? c.from : c.to)
  const firstDir = (c: Oriented) => (c.reversed ? neg(c.last) : c.first)
  const lastDir = (c: Oriented) => (c.reversed ? neg(c.first) : c.last)
  const byStart = new Map<number, Oriented[]>()
  for (const c of open) {
    const k = start(c)
    const list = byStart.get(k)
    if (list) list.push(c)
    else byStart.set(k, [c])
  }
  const used = new Set<Oriented>()
  for (const first of open) {
    if (used.has(first)) continue
    const loop: Cubic[] = []
    const pts: Pt[] = []
    let touchesVoid = false
    const acrossIds = new Set<number>()
    const seq: Oriented[] = []
    let c: Oriented | undefined = first
    while (c && !used.has(c)) {
      used.add(c)
      seq.push(c)
      pushAll(loop, c.cubics)
      if (c.reversed) for (let k = c.pts.length - 1; k >= 0; k--) pts.push(c.pts[k])
      else pushAll(pts, c.pts)
      if (across(c) === VOID) touchesVoid = true
      acrossIds.add(across(c))
      if (end(c) === start(first)) break
      const into = lastDir(c)
      // Where the region touches itself at a corner, turn left: regions are
      // 4-connected, so the loop goes round this side of the touching point.
      c = (byStart.get(end(c)) ?? [])
        .filter((n) => !used.has(n))
        .sort((a, b) => cross(into, firstDir(a)) - cross(into, firstDir(b)))[0]
    }
    if (loop.length) subs.push(loopOf(loop, touchesVoid, pts, acrossIds, seq))
  }
  return subs
}

/** A loop and its signed area (shoelace over its cubics' end points: enough to rank and orient). */
function loopOf(cubics: Cubic[], touchesVoid: boolean, pts: Pt[], acrossIds: Set<number>, chains: Oriented[]): Loop {
  let area = 0
  for (const [a, , , d] of cubics) area += a.x * d.y - d.x * a.y
  return { sub: toSubpath(cubics), area: area / 2, touchesVoid, pts, across: acrossIds, chains }
}

/** One pixel centre from each 4-connected area of VOID (transparent pixels) in the image. */
function voidSeeds(comp: Int32Array, w: number, h: number): Pt[] {
  const seen = new Uint8Array(w * h)
  const seeds: Pt[] = []
  const stack: number[] = []
  for (let start = 0; start < w * h; start++) {
    if (comp[start] !== VOID || seen[start]) continue
    seeds.push({ x: (start % w) + 0.5, y: Math.floor(start / w) + 0.5 })
    seen[start] = 1
    stack.push(start)
    while (stack.length) {
      const i = stack.pop()!
      const x = i % w
      for (let k = 0; k < 4; k++) {
        const j = k === 0 ? (x > 0 ? i - 1 : -1) : k === 1 ? (x < w - 1 ? i + 1 : -1) : k === 2 ? i - w : i + w
        if (j >= 0 && j < w * h && comp[j] === VOID && !seen[j]) {
          seen[j] = 1
          stack.push(j)
        }
      }
    }
  }
  return seeds
}

/**
 * Whether a point is inside a loop's pixel-crack outline (even-odd ray cast).
 * The outline runs along pixel edges and the point is a pixel centre, so it is
 * never on the line.
 */
function encloses(pts: Pt[], p: Pt): boolean {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]
    const b = pts[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

const neg = (p: Pt): Pt => ({ x: -p.x, y: -p.y })
/** y-down screen coordinates: negative is a left turn. */
const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x

/** Cubics end to end → a closed subpath; straight ones carry no handles. Two decimals. */
function toSubpath(cubics: Cubic[]): Subpath {
  const r = (p: Pt) => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 })
  const nodes: PathNode[] = []
  for (const c of cubics) {
    if (!nodes.length) nodes.push({ ...r(c[0]), in: null, out: null })
    const flat = isFlat(c)
    if (!flat) nodes[nodes.length - 1].out = r(c[1])
    nodes.push({ ...r(c[3]), in: flat ? null : r(c[2]), out: null })
  }
  // The last node is the first again: fold it in so the subpath closes on itself.
  if (nodes.length > 1) {
    const last = nodes.pop()!
    nodes[0].in = last.in
  }
  return { closed: true, nodes }
}
