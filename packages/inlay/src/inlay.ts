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
 *
 * This file holds the options and `traceSteps`, which runs the steps in order;
 * each step lives in its own module: labels.ts (1); settle.ts, specks.ts,
 * recolor.ts and veins.ts, the clean-up passes (2), on regions.ts; chains.ts
 * (3); subpixel.ts, junctions.ts and fitting.ts (4); assembly.ts (5); and
 * svg.ts, the SVG document. strokes.ts draws Outline art's lines. Everything
 * the package and its tests import from here is still exported here.
 */
import { type FitOptions } from './fit'
import { hexToRgb, oklab } from './palette'
import { faintShadeSteps, shadingSteps, type Gradient } from './gradient'
import { stage } from './stages'
import { within } from './pause'
import { thinLineSteps, type ThinLine } from './ridges'
import { VOID, components } from './regions'
import { toSvg } from './svg'
import { lossless, mergedInto, mergeLabels, labelPalette, closeInkGaps, labelBinary } from './labels'
import { despur, joinDashes, STAND_OUT, STAND_OUT_LOSSY, type Marks, joinDiagonals, mergeSpeckSteps, keepGlints, GROWN_MOST, sizesAt, mergeSlivers } from './specks'
import { PHOTO_CLOSE_PAIR, PHOTO_INTERLEAVED, settleClosePairs, settleStems, splitFringes, settleEdges, settleLines } from './settle'
import { faintStrokeSteps } from './veins'
import { joinSameShade, ownShadeSteps } from './recolor'
import { strokesOf } from './strokes'
import { fitSteps } from './fitting'
import { shapeSteps } from './assembly'
export { attr, toSvg } from './svg'
export { bridgeFeet } from './junctions'
export { staircase } from './subpixel'
export { mergeLabels, labelBinary, otsu } from './labels'
export { joinDiagonals, mergeSpecks } from './specks'
export { faintStrokes } from './veins'
export { ownShades } from './recolor'
export { settleEdges } from './settle'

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
  const { chains, fits } = yield* fitSteps({ rgba, w, h, o, labels, colors, comp, compLabel, compArea, gradientOf, faintPx, thin, clean, exact })
  const shapes = yield* shapeSteps(chains, fits, comp, compLabel, compArea, colors, gradientOf, w, h, o)
  // Lines on top, over the seams of the shapes that meet under them.
  return { width: w, height: h, paths: [...shapes, ...lines] }
}

/**
 * Thin lines are looked for in an image enlarged up to this many times. The app enlarges a small image up to 8×, with
 * a blur of half the factor: from 256 px (4×) the pass still finds the hairlines the blur left (the card's Logo
 * 10 / 8 / 6 to 14 / 25 / 20), but from 128 px (8×) a line there is under a sixth of a source pixel, the blur's
 * tails between two marks read as one, and it joined separate marks with hairs for 3 features.
 */
const THIN_MOST = 4
