---
order: 3
---

# API reference

Everything `inlaytrace` exports. Types are TypeScript.

The main entry, `inlaytrace`, is the API that [versions](../package.md#versions)
cover: tracing, the presets, `toSvg`, the palettes, centerline, stickers, and
checking an image and a trace (`guessPreset`, `traceWarnings`).
The building blocks under it (image filters, curve fitting, path data, symmetry
and `backgroundsOf`) are in a second entry, `inlaytrace/experimental`, listed
[at the end](#experimental-inlaytraceexperimental); they may change in a minor
release.

## Tracing

### `trace(image, options?)`

```ts
function trace(image: ImageLike, options?: TraceOptions): InlayResult
type ImageLike = { readonly data: ArrayLike<number>; readonly width: number; readonly height: number }
```

`image` is a browser's or a Worker's `ImageData` as it is (from a canvas's
`getImageData`), or any `{ data, width, height }` whose `data` is the RGBA
bytes: a `Uint8ClampedArray`, `Uint8Array`, Node `Buffer` or a plain array.
With sharp, that is `{ data, width: info.width, height: info.height }` from
`.ensureAlpha().raw()`. The package has no DOM types: `ImageData` fits by its
shape.

Traces RGBA pixels (4 bytes a pixel, row by row) into filled shapes that share
their edges exactly, or with the `centerline` preset into strokes. The preset
(default `logo`) picks the palette, any steps before tracing and every
default; any option given overrides it. See [Options](options.md). Throws on
an `image` that isn't an object with array-like `data`, on an unknown preset,
on a `shapes` that isn't `'cutout'`, `'tiled'` or `'layers'`, on an option
removed in 0.18 (see below), on a `width` or `height` that isn't a whole number of at
least 1, on a `scale` that isn't a number above 0, when
`data` is shorter than `width × height × 4`, and on a `palette`
or `merge` color that isn't hex (`'#rrggbb'` or `'#rgb'`, any case; `'red'` is
an error, not a guess), and on a number option outside its range or not a
finite number: `colors` a whole number from 1, `speckle` and `smoothing` from
0, `tolerance` and `strokeWidth` above 0, `cornerAngle` 0 to 180, `threshold`
0 to 255 or `'auto'` (null counts as not given). The image's pixels are never
changed.

Removed in 0.18, each of these throws an error that names its replacement:

| Removed | Use instead |
| --- | --- |
| `trace(rgba, width, height, options)`, the 0.3 form | `trace({ data: rgba, width, height }, { preset, … })`; for your own palette, `palette` |
| `layers: true` / `false` | `shapes: 'layers'` / `'cutout'` |
| `wholeBackground: false` / `true` | `shapes: 'tiled'` / `'cutout'` |
| `shapes: true` / `false` | `exactShapes: true` / `false` |
| `presets.poster.layers` and the like | `presets.poster.shapes === 'layers'` |
| `traceCenterline(rgba, width, height, options)` | `traceInlay(image, { preset: 'centerline' })` |
| `centerlineToSvg(result)` | `toSvg(result)`, which draws the same stroked `<path>` |

### `toSvg(result)`

```ts
function toSvg(result: InlayResult): string
```

The result as an SVG document, with `width`, `height` and a `viewBox`.

### `traceInlay(image, options?)`

```ts
function traceInlay(image: ImageLike, options?: TraceOptions): string
```

`toSvg(trace(…))` in one call.

### `traceAsync(image, options?)`

```ts
function traceAsync(image: ImageLike, options?: TraceAsyncOptions): Promise<InlayResult>
type TraceAsyncOptions = TraceOptions & {
  signal?: AbortSignalLike // an AbortController's signal: stops the trace, rejecting with the signal's reason
  onProgress?: (step: TraceStep) => void // called at each pause
}
type AbortSignalLike = { readonly aborted: boolean; readonly reason?: unknown }
type TraceStep = { stage: TraceStage; done: number } // done: how far through the stage, 0 to 1
type TraceStage = 'deblur' | 'palette' | 'label' | 'clean' | 'regions' | 'fit' | 'shapes'
```

`trace` that can be stopped and reports progress: it gives the same result,
but pauses between its stages, and inside them every row or so of each pass
over the image (and every few dozen edges while fitting), calling `onProgress`.
On a 3200 px photo no stretch between pauses takes more than a few tenths of a
second, so an abort lands within a few tens of milliseconds as a rule. With
`deblur` on there is a `'deblur'` stage first, which pauses after each sweep of its search: about a tenth of a second apart
on a megapixel image, and `done` there is an estimate. The last deblurred
image is remembered, so the same pixels traced again report the stage once,
already done. About every 12 ms it lets the thread get on with other
work (by `setImmediate` where there is one, else a message to itself, not
`setTimeout`, which browsers slow down), so a page that traces on its main
thread can keep responding, and a Cancel button, or a newer request posted to
a worker, can abort it. When `signal` aborts, it rejects at the next pause
with the signal's `reason` (an `Error` named `AbortError` when there is none),
and it doesn't start at all on a signal that has already aborted. Bad input
rejects with the error `trace` would throw. The centerline preset reports only
its start. In a Web Worker, terminating the worker stops a trace too, without
this.

```ts
const controller = new AbortController()
cancelButton.onclick = () => controller.abort()
const result = await traceAsync(imageData, {
  preset: 'poster',
  signal: controller.signal,
  onProgress: ({ stage, done }) => (status.textContent = `${stage} ${Math.round(done * 100)}%`),
})
```

### `clearCaches()`

```ts
function clearCaches(): void
```

Tracing keeps a few things between calls, module-wide: the last smoothed
images, the last shade measure and the last deblurred image, each a full copy of
the pixels (about 41 MB at 3200 × 3200). They save the app a second or two when
it traces the same image again on each slider change, and they're let go as soon
as a trace of another image needs the room, so a script that traces one image
after another holds at most the last one. A long-running server that wants the
memory back between requests calls `clearCaches()`. It never changes what a
trace returns, and nothing else in the package keeps state.

### `presets`

```ts
const presets: Record<PresetName, PresetDefaults>
type PresetName = 'logo' | 'illustration' | 'outline' | 'lineart' | 'centerline' | 'poster' | 'pixel'
```

Each preset's defaults (`colors`, `speckle`, `tolerance`, `cornerAngle`,
`exactShapes`, `shapes`, `strokes`, `gradients`, `closeGaps`, `threshold`) and its
`kind`: `'color'`, `'ink'` or `'centerline'`. `shapes` is `'cutout'` or
`'layers'` (Poster), and left out where it does nothing (Pixel art, the ink
presets). Read-only; to change one, pass the option to `trace`. Before 0.17
`shapes` here was what `exactShapes` is; `layers`, its other name, went in 0.18.

### Types

```ts
// The result types 1.0 keeps (#163). Text found in an image stays in the app: it adds nothing here.
type InlayResult = { width: number; height: number; paths: InlayPath[]; measuredWidth?: number; smoothed?: boolean; shaded?: boolean } // measuredWidth: centerline only, the stroke width measured from the ink; smoothed: true when the image was smoothed first
type InlayPath = { d: string; fill: string; stroke?: number; gradient?: Gradient } // absolute M/L/C/Z, nonzero fill; largest first. With `strokes`, lines come last: `stroke` is their width, `fill` their color, unfilled. With `gradients`, a shaded shape has `gradient`, and `fill` is its average color

// In the trace's pixels (userSpaceOnUse); offsets 0–1, colors #rrggbb, interpolated in sRGB
type Gradient =
  | { type: 'linear'; x1: number; y1: number; x2: number; y2: number; stops: GradientStop[]; transform?: GradientTransform }
  | { type: 'radial'; cx: number; cy: number; r: number; stops: GradientStop[]; transform?: GradientTransform } // an oval (a shadow under something) is a circle with `transform`
type GradientTransform = [number, number, number, number, number, number] // SVG's gradientTransform="matrix(a b c d e f)"
type GradientStop = { offset: number; color: string }

type TraceOptions = {
  preset?: PresetName
  colors?: number
  palette?: string[] // your own colors: traced with only these
  merge?: Record<string, string>
  speckle?: number // in Logo, Illustration and Outline art, in the image's own pixels: times `scale` (up to 2) when it was enlarged
  tolerance?: number
  cornerAngle?: number
  smoothing?: number
  shapes?: ShapeMode // color presets: how shapes lie on one another; 'cutout' but in Poster ('layers'). See Options
  exactShapes?: boolean // circles, ellipses, rectangles and regular polygons drawn exactly
  strokes?: boolean
  gradients?: boolean // left out: illustration and outline always; logo and poster when the image has soft shading
  closeGaps?: boolean
  scale?: number // how many times the image was enlarged: line widths and gap sizes grow with it, and (Logo, Illustration, Outline art; up to 2×) `speckle` and the clean-up's sizes
  threshold?: number | 'auto' | null // lineart, centerline
  invert?: boolean // lineart, centerline
  linesOnly?: boolean // lineart, centerline
  strokeWidth?: number // centerline
  deblur?: boolean
  smoothShading?: boolean // left out: on by itself for a noisy image (logo, illustration, outline)
  keepOutlines?: boolean
  grayscale?: boolean // grays only, `colors` of them
}
type ShapeMode = 'cutout' | 'tiled' | 'layers'
```

## Palettes

### `peakPalette(rgba, maxColors, options?)`

```ts
function peakPalette(
  rgba: ArrayLike<number>,
  maxColors: number,
  options?: { minDistance?: number; minShare?: number; minDetail?: number; width?: number; minTint?: number; minFlat?: number; scale?: number },
): string[]
```

Up to `maxColors` colors from the peaks of the histogram, heaviest first (a
color's weight is the pixels within `minDistance / 2` of it). `minDistance`
(OKLab, default 0.07) is how far apart two colors must be to count
separately; `minShare` (default 0.002) is the share of the image a color
needs, and `minDetail` (default 0.0005) the smaller share enough for one that
isn't a blend of two colors already picked. Given the image's `width`, it
also looks at which pixels are flat (their four neighbors within 8 per
channel): a blend that is never flat is an edge and is left out at any share
under 2%, and spare slots go to pale flat tints at least `minTint` (default 0.02)
from every color picked and flat over at least `minFlat` (default 0.001) of
the image, such as a pale fill on white. A color with a solid inside (at
least 15% of its pixels have their four neighbors, `scale` pixels away,
within 0.04 of them in OKLab) is a fill, not an edge, however small or grainy:
thin shading that lies between its neighbors' colors. `scale` (default 1) is
how many times the image was enlarged before tracing.

### `exactPalette(rgba, maxColors)`

```ts
function exactPalette(rgba: ArrayLike<number>, maxColors: number): string[]
```

The image's exact colors, most-used first, up to `maxColors`.

### `quantizePalette(rgba, maxColors, options?)`

```ts
function quantizePalette(rgba: ArrayLike<number>, maxColors: number, options?: { iterations?: number }): string[]
```

Up to `maxColors` colors that best summarize the image, for photos: k-means
in OKLab over a color histogram, seeded deterministically (the most common
color, then the farthest from those chosen), at most `iterations` rounds
(default 16). Each color is the mean of its cluster's pixels, most common
first. Fewer colors come back when the image has fewer.

### `oklab(rgb)`

```ts
function oklab(rgb: [number, number, number]): [number, number, number]
```

sRGB (0–255) to OKLab, the perceptual color space the palettes and labeling
use.

## Centerline

### `centerline(rgba, width, height, options)`

```ts
function centerline(rgba: ArrayLike<number>, width: number, height: number, options: CenterlineOptions): CenterlineResult

type CenterlineOptions = {
  threshold: number | 'auto' | null // ink is darker than this (0–255); 'auto' is the image's own split (Otsu); null adapts to the neighbourhood
  speckle: number // ink and paper specks smaller than speckle × speckle px are folded away
  tolerance: number // px between the skeleton and the fitted stroke
  cornerAngle: number // degrees
  strokeWidth?: number // px; measured from the ink when left out
  color?: string // default '#000000'
  closeGaps?: boolean // join lines' ends across small breaks before tracing
}
type CenterlineResult = InlayResult & { measuredWidth: number } // the ink's width, px
```

Since 0.4 each path is `{ d, fill, stroke }` like Outline art's lines: `fill`
is the color and `stroke` the width. `trace(image, { preset: 'centerline' })`
is the same trace with the preset's defaults.

Single strokes down the middle of the ink, for pen plotters and engraving,
instead of outlines around it. The ink is thinned to a one-pixel skeleton
(Zhang–Suen, then any pixel its neighbors don't need), spurs shorter than the
stroke is wide are pruned, and the skeleton is walked into strokes between ends
and junctions. Strokes that carry straight on through a crossing (within 30°)
are joined, so a pen lifts less. Each stroke is fitted with the same curve
fitter as outlines. The width is the ink's area over the skeleton's length.

## Stickers

### `sticker(result, options?)`, `stickerSvg(result, options?)`

```ts
type StickerShape = 'contour' | 'circle' | 'oval' | 'square' | 'rectangle'
type StickerOptions = {
  shape?: StickerShape   // default 'contour'
  margin?: number        // px from the art to the cut; default 4% of the art's longer side
  roundOff?: number      // contour: smallest inside-corner radius, px; default margin / 2
  corners?: number       // square and rectangle: 0 sharp … 1 fully round; default 0
  color?: string         // the backing's color; default '#ffffff'
  cutLine?: boolean      // also return the cut line
  bleed?: number         // px the backing reaches past the cut line; default 0
  cutAlong?: 'edge' | 'art' // the cut on the backing's edge (default) or round the art itself
  cutOffset?: number     // with cutAlong 'art': px from the art to the cut, at most `margin`; default 1% of its longer side
  background?: boolean   // leave out a background shape; default true
}
type StickerResult = {
  backing: InlayPath     // the filled backing, drawn behind the art
  cutLine?: string       // path data, with `cutLine`
  box: { x: number; y: number; width: number; height: number }
  art: InlayPath[]       // the shapes the backing was made for
}

function sticker(result: InlayResult, options?: StickerOptions): StickerResult
function stickerSvg(result: InlayResult, options?: StickerOptions): string
```

A solid backing behind a trace, so it prints and cuts as one sticker. Throws when `margin`, `roundOff`, `corners`, `bleed` or `cutOffset` is given but isn't a finite number. For a
contour, the art's shapes (lines at their width) are drawn into a mask, their
holes filled, the mask grown by `margin` and its tight inside corners rounded
to `roundOff`, and the result traced, so the backing is one smooth path, one
per object (objects closer than twice the margin share one). The other shapes
are the smallest circle around the art, the smallest upright ellipse with its
proportions, or its square or bounding rectangle, each `margin` out.
With `cutAlong: 'art'` the cut line goes around the art itself, `cutOffset`
out (never past the margin) and its inside corners rounded by half that: a kiss cut inside the
backing, a loop for each separate piece of the art.

A background (a filled shape that shows across at least 95% of the drawing's
width and height; see [`backgroundsOf`](#backgroundsofpaths-width-height)) isn't art, so it is left out of both the
backing and `art`. The backing can
reach past the drawing's edges: `box` is its bounds, and `stickerSvg` uses it
as the page, with the backing (`id="sticker-backing"`) first, the art, and the
cut line (`id="cut-line"`, an unfilled hairline) on top.

## Checking an image and a trace

### `guessPreset(image)`

```ts
function guessPreset(image: ImageLike): PresetName
```

The preset to start an image on. An image with many colors (more than 30,
at 4 bits a channel, cover 90% of it at 96 px) is `'poster'` when it is also
grainy and softly shaded, as a photo is (`noiseLevel` 0.05 or more and
`shadeLevel` 0.01 or more), and `'illustration'` when it isn't: a detailed
painting or gradient art. Otherwise it is `'lineart'` for ink on paper
(almost no pixel in color, and some dark: either few, or nearly all of them
black), and `'logo'` for the rest. It reads two small copies of the image (96
and 256 px, shrunk by averaging), and the full size only for an image with
many colors. Transparent pixels are left out.

```ts
const preset = guessPreset(image)
const svg = toSvg(trace(image, { preset }))
```

It reads colors, not content: a detailed painting or a soft gradient can
come out as `'poster'`. The command line's `--preset auto` is this.

### `traceWarnings(result, image, preset?)`

```ts
type TraceWarningCode = 'many-shapes' | 'large-svg' | 'photo-flat-preset'
type TraceWarning = { code: TraceWarningCode; message: string }

function traceWarnings(result: InlayResult, image: ImageLike, preset?: PresetName): TraceWarning[]
```

Reasons to look at a trace before using it, or an empty list. `image` is the
one traced, and `preset` the preset it was traced with (`'logo'`, as for
`trace`, when left out).

| Code | When |
| --- | --- |
| `'many-shapes'` | 2,000 shapes or more, at 5,000 or more a megapixel (an average shape under 200 px): the trace is following grain or texture. |
| `'large-svg'` | `toSvg` gives 100 KB or more, at 2 bytes a pixel or more: half the image's raw RGBA. |
| `'photo-flat-preset'` | `preset` is `'logo'`, `'illustration'`, `'outline'` or `'pixel'`, `guessPreset` says `'poster'`, and the image is both grainy (`noiseLevel` 0.05 or more) and softly shaded (`shadeLevel` 0.01 or more), as photos are. |

`message` is a sentence for people, and may be reworded in any version;
`code` is for programs, and stays. The limits come from tracing every image
the quality scores use with every preset: each sits well clear of every image
traced with the preset that suits it. One painting in the app's samples that
is soft and grainy enough to pass for a photo (the night window) is flagged
with Illustration.

It doesn't measure how closely the trace matches the image: that takes
drawing the SVG back into pixels, which the package has no renderer for.

## Experimental: `inlaytrace/experimental`

```ts
import { fitChain, parsePath, smoothShading } from 'inlaytrace/experimental'
```

The building blocks under the tracer, which the app uses too. They are a
second entry so the main one can keep its promise: unlike everything above,
these **may change in a minor release** (see
[Versions](../package.md#versions)), so pin an exact version if you depend on
one. `trace` already runs the image filters for you through its options
(`smoothShading`, `deblur`, `keepOutlines`, `gradients`).

### Image filters

#### `smoothShading(rgba, width, height, keep?, strength?)`

```ts
function smoothShading(rgba: ArrayLike<number>, width: number, height: number, keep?: ArrayLike<number>, strength?: number): Uint8ClampedArray
```

A smoothed copy of the image for tracing painted art: a bilateral filter
(radius 4 px, three passes) that averages each pixel only with neighbors of
a similar color. Brush and JPEG noise inside a shadow evens out, so the shadow
labels as one color instead of flecks of two; edges between colors stay put.
Thin lines up to about 2 px wide that are lighter or darker than both their
sides, but too faint for the filter to keep (a leaf's veins in a JPEG), are
found first and averaged only along themselves, so they survive.
Transparent pixels, and any non-zero in `keep` (one entry per pixel), are left
alone and never averaged in. `strength` is how far apart two colors may be
(RGB distance) and still be averaged: 30 unless given, and lower keeps paler
edges. Run it before picking the palette.

`trace` does this for you: always with `smoothShading: true`, and with the
option left out, at a strength of 15 when `noiseLevel` finds the image noisy
(Logo, Illustration and Outline art only). `smoothShading: false` never
smooths. The result's `smoothed` says whether it did.

#### `noiseLevel(rgba, width, height)`

```ts
function noiseLevel(rgba: ArrayLike<number>, width: number, height: number): number
```

The share (0 to 1) of the image's flat areas that is noisy: JPEG artifacts, or
the grain an image generator leaves. It looks only where a 5 × 5 px window is
nearly flat, and counts the pixels there that stand off from their neighbors
in every direction, so smooth gradients and the edges of pale fills don't
count. Art rendered from vectors measures 0.0014 at most; the same art as a
JPEG 0.002 to 0.013; generated images saved as JPEG 0.01 to 0.04; photos 0.04
and up. `trace` smooths at 0.005 or more.

#### `shadeLevel(rgba, width, height)`

```ts
function shadeLevel(rgba: ArrayLike<number>, width: number, height: number): number
```

The share (0 to 1) of the image that is softly shaded: color that climbs by a
fraction of a level per pixel, evenly and in one direction, as a gradient, a
highlight or a glow does. Flat art measures 0.0003 at most, saved as a JPEG or
not; drawings with gradients 0.1 to 0.5; photos 0.03 and up. With `gradients`
left out, `trace` draws gradients in Logo and Poster at 0.01 or more, and the
result's `shaded` says that it did. Illustration and Outline art always look
for shades.

#### `deblur(rgba, width, height, blur?, scale?)` and `edgeBlur(rgba, width, height)`

```ts
function deblur(rgba: ArrayLike<number>, width: number, height: number, blur?: number, scale?: number): Uint8ClampedArray
function edgeBlur(rgba: ArrayLike<number>, width: number, height: number): number
```

`edgeBlur` measures how soft the image's edges are, in px: the Gaussian blur a
hard edge would need to look like the image's bold edges (the median over
them; 0 with none). Crisp art reads under 1 px, JPEG or not; the same art
blurred by 2 px reads about 2.

`deblur` returns a copy with the blur taken out, for tracing a soft photo,
screenshot or enlargement of flat art. It measures the blur place by place,
finds the flat colors the image is made of, and searches for the map of those
colors that, blurred the same way, best matches the image with the least
boundary. That map's boundaries are then smoothed along their length, as far
as the blur leaves their place open, a stretch that a line fits is drawn as
that line, and corners stay corners; then it is drawn with clean anti-aliased edges. It works out
whether the blur was a lens's (of light) or a resize's (of the stored values),
which decides where each edge sits, and undoes a color fringe first. `blur`
is `edgeBlur`'s reading, measured when left out; under 1.5 px the image is
only copied. For an image enlarged `scale` times first, that threshold grows
with it. Alpha is kept, and the color under transparent pixels isn't blurred
in. An image with fewer than two flat colors (a line drawing, a photo) is
only copied. Shading comes out flat. About 4 s for a megapixel image.

#### `boostLines(rgba, width, height, radius?, lines?)`

```ts
function boostLines(rgba: ArrayLike<number>, width: number, height: number, radius?: number, lines?: Uint8Array): Uint8ClampedArray
```

A copy of the image with faint painted outlines darkened, so they label apart
from the colors on either side: a black-hat filter over `radius` px (default
2; 3 for an image enlarged 2×) finds lines up to about twice that wide that are
darker than both sides, and each is darkened by twice its depth, at most 30
levels, keeping its color. Lines shorter than four times the radius are left
alone as texture. Each pixel darkened is set to 1 in `lines` when it's given
(one entry per pixel): pass that to `smoothShading` as `keep`, or smoothing
blurs a dark line back into its sides. Run it before `smoothShading`. `trace`
takes no such map: `trace` with `keepOutlines` does all of this, and also keeps
the clean-up after labeling from folding a line into a near-black neighbor.

#### `looksLikePhoto(image)`, `looksInky(rgba)`, `inColor(rgba)`

```ts
function looksLikePhoto(image: ImageLike): boolean
function looksInky(rgba: ArrayLike<number>): boolean
function inColor(rgba: ArrayLike<number>): boolean
```

The checks under [`guessPreset`](#guesspresetimage). `looksLikePhoto` shrinks
the image to 96 px (by averaging; a smaller one is read as it is) and counts
the colors covering 90% of it. `looksInky` and `inColor` read the pixels as
given, transparent ones left out, so give them a small copy: `inColor` is true
when 3% of the pixels or more have color (channels more than 40 apart), and
`looksInky` when none of that holds and some pixels are dark (luma under 96),
either under 35% of them or with 80% of those black.

### Symmetry

#### `detectSymmetry(rgba, width, height, options?)`

```ts
function detectSymmetry(rgba: ArrayLike<number>, width: number, height: number, options?: SymmetryOptions): Symmetry[]

type Symmetry =
  | { kind: 'mirror'; orientation: 'vertical' | 'horizontal'; position: number; score: number }
  | { kind: 'rotation'; order: number; cx: number; cy: number; score: number }

type SymmetryOptions = {
  tolerance?: number // RGB distance counted as the same color; default 60
  orders?: number[] // rotational orders to try; default 2–8
}
```

Scores the best vertical and horizontal mirror axis and the best center for
each rotational order, highest score first. `score` is the share of the drawing
(every pixel that isn't background, on either side) whose reflection or turn
has the same color, 0–1. A clean symmetric drawing scores close to 1; about
0.95 is a sensible bar for "likely". Positions are in pixels: a vertical axis at
`position` 50 lies between pixels 49 and 50. A round drawing scores well for
every order. Returns `[]` when there's almost nothing but background.

The background is the most common color around the border (or transparency).
Only candidates near the foreground's centroid are scored, since that's where
any axis or center of a symmetric drawing lies.

#### `detectSymmetryAsync(rgba, width, height, options?)`

```ts
function detectSymmetryAsync(rgba: ArrayLike<number>, width: number, height: number, options?: SymmetryOptions & { signal?: AbortSignalLike }): Promise<Symmetry[]>
```

`detectSymmetry`, the same answer, but it lets the thread get on with other
work about every 12 ms, as `traceAsync` does, and stops when `signal` aborts,
rejecting with the signal's `reason` (an `Error` named `AbortError` when there
is none). It takes seconds on a large image (about 6 s at 3200 × 3200), so a
worker that may be asked for something newer meanwhile uses this one.

### Curves

#### `fitChain(points, closed, options)`

```ts
function fitChain(points: Pt[], closed: boolean, options: FitOptions): Cubic[]
type FitOptions = { tolerance: number; cornerAngle: number; smoothing?: number }
type Cubic = [Pt, Pt, Pt, Pt]
```

The fitter on its own: a chain of points about a pixel apart (an open run
whose ends stay fixed, or a closed loop) to the fewest lines and cubic
Béziers that follow it within `tolerance`, with corners kept sharp. Each
`Cubic` is `[start, handle1, handle2, end]`; straight ones have their handles
on the line. See [Curve fitting](../how-it-works/curve-fitting.md).

#### `isFlat(cubic)`, `pointAt(cubic, t)`

Whether a cubic is a straight line (its handles within 0.15 px of the chord),
and the point at parameter `t` (0–1).

### Background

#### `backgroundsOf(paths, width, height)`

```ts
type BackgroundShape = { d: string; stroke?: number; opacity?: number }
function backgroundsOf(paths: readonly BackgroundShape[], width: number, height: number): Set<number>
```

The indices of the shapes (given in paint order, bottom first) that are the
drawing's background: filled, and showing across at least 95% of its width and
height. What shows is what a shape paints that no opaque filled shape painted
after it covers, not its written outline. Cut out, a shape is written whole under
the shapes painted on it, so a sky with the ground painted on it is written
across the whole drawing though only its top half shows; it isn't a background.
Strokes and shapes with `opacity` under 1 don't cover. Coverage is sampled on
256 rows, and pieces narrower than half a pixel don't count. Works on edited
paths too: `InlayPath`s, or any `{ d }` in the same coordinates.

### Path data

#### `parsePath(d)`, `serializePath(subpaths)`

```ts
type Pt = { x: number; y: number }
type PathNode = { x: number; y: number; in: Pt | null; out: Pt | null }
type Subpath = { nodes: PathNode[]; closed: boolean }

function parsePath(d: string): Subpath[]
function serializePath(subpaths: Subpath[]): string
```

SVG path data as nodes with absolute handles (the model vector editors use),
and back as `M`/`L`/`C`/`Z`. Relative commands, `H`, `V`, `S`, `Q` and `T` are
read; arcs become straight lines. Writing rounds to three decimals and is
idempotent after the first pass, so editing one node never nudges the rest.

#### `mapPoints(subpaths, f)`

Applies `f` to every node and handle, for transforms.

### Making things

Building blocks for engraving photos, wrapping tumblers and previewing a
material. They change no trace. Each one is plain arithmetic, so the same
input always gives the same output.

#### `engraveGray(image, options?)`

```ts
type GrayOptions = { brightness?: number; contrast?: number; gamma?: number; invert?: boolean }
function engraveGray(image: ImageLike, options?: GrayOptions): Float32Array
```

Each pixel's darkness, from 0 (no burn) to 1 (full burn). It is the Rec. 709
luminance after `brightness` (-1 to 1, added), `contrast` (-1 to 1,
stretched around middle gray) and `gamma` (above 1 darkens the midtones).
Transparent pixels never burn, with or without `invert`, which is for
materials where the laser leaves the light mark, such as slate, black acrylic
or black anodized aluminum. Options that aren't finite numbers fall back to
their defaults. `dither` and `halftone` both start from it and take the same
options.

#### `dither(image, options?)` and `bitmapToRgba(bitmap, ink?, paper?)`

```ts
type Bitmap = { width: number; height: number; bits: Uint8Array }
function dither(image: ImageLike, options?: GrayOptions & { method?: 'floyd-steinberg' | 'atkinson' | 'ordered' }): Bitmap
function bitmapToRgba(bitmap: Bitmap, ink?: string, paper?: string): Uint8ClampedArray
```

A 1-bit image at the photo's own size: `bits[y * width + x]` is 1 where the
laser burns. Floyd–Steinberg (the default) keeps the most tone. Atkinson
passes on only 6/8 of the error, so highlights and shadows stay clean, which
suits wood. Ordered uses an 8 × 8 Bayer matrix, a regular pattern that
engraves evenly at speed. Dither at the engraving's real resolution (for
example 254 px per inch at 0.1 mm lines), because scaling a dithered image
afterward ruins it. `bitmapToRgba` paints burned pixels in `ink` (default
black) and leaves the rest transparent, or in `paper` when given.

#### `halftone(image, options?)`

```ts
type HalftoneOptions = GrayOptions & { cell?: number; angle?: number; shape?: 'dot' | 'square' | 'line'; ink?: string; floor?: number }
function halftone(image: ImageLike, options?: HalftoneOptions): InlayResult
```

The photo as vector shapes on a grid `cell` px apart (default 8), turned to
`angle` degrees (default 45 for dots and squares, 0 for lines). Each shape
covers as much of its cell as the photo is dark there. Dots grow to fill solid
at full black, and lines thicken until they meet. Darkness under `floor`
(default 0.04) draws nothing, so pale areas stay clean. The result is one
compound path in `ink`, as an `InlayResult`, so `toSvg` writes it. The grid
never has more than about 400,000 cells: on a large photo, a `cell` smaller
than that allows is raised to fit.

#### `plot(image, options?)`

```ts
type PlotOptions = GrayOptions & { style?: 'hatch' | 'spiral' | 'line'; spacing?: number; angle?: number; layers?: number; pen?: number; ink?: string; floor?: number }
function plot(image: ImageLike, options?: PlotOptions): InlayResult
```

The photo as pen strokes, for a pen plotter, as one stroked path (`stroke` is
`pen`, default a third of `spacing`). `hatch` (the default) draws rows of
straight lines `spacing` px apart (default 6), a new layer at another angle
for each step darker: `angle` (default 45), then across it, then the two
diagonals between, up to `layers` (1 to 4, default 4). `spiral` draws one
spiral from the middle, `spacing` between turns, that wiggles wider where the
photo is darker and lifts where it is white. `line` draws one unbroken line
through points spread by the photo's darkness (its tones stretched and
squared, so the shadows crowd), in nearest-neighbor order untangled by 2-opt;
`MAX_LINE_POINTS` (12,000) caps the points. Darkness under `floor` (default
0.04) draws nothing. A spiral has at most 120 turns and hatching 250 rows from
the middle out: a `spacing` smaller than that allows is raised to fit.

#### `lowPoly(rgba, width, height, options?)`

```ts
type LowPolyOptions = { triangles?: number; colors?: number; palette?: string[] }
function lowPoly(rgba: ArrayLike<number>, width: number, height: number, options?: LowPolyOptions): InlayResult
```

What `trace(image, { preset: 'lowpoly' })` draws: about `triangles` flat
triangles (default 2000), each the average of the pixels it covers, snapped to
`colors` colors clustered as Poster picks them (default 32) or to your own
`palette`. One path per color.

#### `tumblerWrap({ top, bottom, height })`

```ts
type Wrap = { tapered: boolean; width: number; depth: number; outline: string; place(p: Pt): Pt; warp(d: string): string }
function tumblerWrap(t: { top: number; bottom: number; height: number }): Wrap
```

A flat template for a tumbler, in the unit of the sizes you give (mm or
inches). `top` and `bottom` are the rims' outside diameters, and `height` is
measured straight up. A straight tumbler unrolls to a rectangle as wide as its
circumference. A tapered one unrolls to an arc-shaped band. `outline` is that
shape, for cutting the wrap paper or vinyl. Art is measured on the cup: `x`
runs along the circumference at its own height, from the wrap's center line,
and `y` runs down from the top rim. `warp` lays that art flat so every length
on the cup's surface is kept, and it splits curves so no piece turns more
than 2°. A cup wider at the bottom gives the band flipped.

#### `MATERIALS` and `materialTexture(name, width, height, options?)`

```ts
type MaterialName = 'birch' | 'walnut' | 'slate' | 'leather' | 'acrylic-black' | 'acrylic-clear' | 'anodized-black' | 'cork'
function materialTexture(name: MaterialName, width: number, height: number, options?: { scale?: number; seed?: number }): Uint8ClampedArray
```

Each material in `MATERIALS` has a label, its surface `base` color, the
color a full `burn` leaves, and `lightBurn` (true where the burn is lighter
than the surface, so engrave with `invert`). `materialTexture` draws the
surface as RGBA pixels from seeded noise: wood grain, speckle or smooth.
`scale` is pixels per millimeter, and `seed` picks one surface among many.
These are for previews. Real results depend on the material, the laser and
its settings.
