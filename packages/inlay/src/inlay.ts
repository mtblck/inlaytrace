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
 *  4. Fit each chain once (fit.ts and the fit*.ts files beside it): corners first, then straight lines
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
 * recolor.ts and veins.ts, the clean-up passes (2), run in the order
 * passes.ts declares, on regions.ts; chains.ts
 * (3); subpixel.ts, junctions.ts, fitting.ts and, for small marks, drawn.ts (4);
 * assembly.ts (5); and svg.ts, the SVG document. strokes.ts draws Outline art's lines. Everything
 * the package and its tests import from here is still exported here.
 */
import { type FitOptions } from './fit'
import { type Gradient } from './gradient'
import { stage } from './stages'
import { within } from './pause'
import { RegionMap } from './regions'
import { toSvg } from './svg'
import { lossless, mergeLabels, labelPalette, labelBinary } from './labels'
import { cleanSteps } from './passes'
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
  /** Regions smaller than speckle × speckle pixels (times `scale`, up to 2, in flat art) are merged into their surroundings; in flat art, not one that stands out from them and is as long as that, or a dot from speckle^2.5 / 90 px (2 px at speckle 8). */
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
 * color. With `stroke` (a width in px), a line drawn in that color instead,
 * with round caps and joins. With `gradient`, the shape is filled with it, and
 * `fill` is its average color, for anything that can only draw flat color.
 */
export type InlayPath = { d: string; fill: string; stroke?: number; gradient?: Gradient }
/** A trace: the drawing's size in pixels and its shapes, largest first (paint order). */
export type InlayResult = {
  width: number
  height: number
  paths: InlayPath[]
  /** Centerline only: the stroke width measured from the ink, in px (whatever `strokeWidth` asked for). */
  measuredWidth?: number
  /** Color presets: true when the image was smoothed before tracing (`smoothShading`, asked for or because it measured noisy). */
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
  const { labels, colors, drawn } = o.mode === 'palette' ? yield* within('label', 0, labelPalette(rgba, w, h, o.palette, !o.photo, { local: !o.photo && !o.pixels, scale: o.scale })) : labelBinary(rgba, w, h, o.threshold)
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
  // The passes over the labels, in order (passes.ts), to the final regions.
  const regions = new RegionMap(labels, w, h, (l) => drawn[l])
  const pieces = new RegionMap(labels, w, h, () => true)
  const { lines, gradientOf, faintPx, thin, tracks, tips, brushed } = yield* cleanSteps({ rgba, w, h, o, labels, colors, drawn, clean, exact, mergedFrom, regions, pieces })
  yield { stage: 'regions', done: 0.7 }
  const { comp, compLabel, compArea } = regions.get()
  const { chains, fits } = yield* fitSteps({ rgba, w, h, o, labels, colors, comp, compLabel, compArea, gradientOf, faintPx, thin, tracks, tips, brushed, clean, exact })
  const shapes = yield* shapeSteps(chains, fits, comp, compLabel, compArea, colors, gradientOf, w, h, o)
  // Lines on top, over the seams of the shapes that meet under them.
  return { width: w, height: h, paths: [...shapes, ...lines] }
}
