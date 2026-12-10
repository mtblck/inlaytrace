---
order: 2
---

# Options

`trace(image, options)` starts from a preset and takes any of these to
override it. Left out, each comes from the preset (`presets` lists them).

## Preset and colors

| Option | Type | What it does |
| --- | --- | --- |
| `preset` | `'logo'` (default), `'illustration'`, `'outline'`, `'lineart'`, `'centerline'`, `'poster'`, `'pixel'` | What the image is. Color presets pick their palette from the image: `logo`, `illustration` and `outline` from the histogram's peaks (`peakPalette`), `poster` by clustering (`quantizePalette`), `pixel` from its exact colors (`exactPalette`, or clustering when they cover under 90% of it, as a JPEG's do). `lineart` and `centerline` trace one ink. |
| `colors` | number | Color presets: at most this many colors. Logo 8, Illustration, Outline and Poster 24, Pixel art 32. With `keepOutlines`, the outlines' ink can be one more on top. In Logo, Illustration and Outline, when the image has fewer colors than this to pick, shapes whose own shade is clearly off the nearest picked color add theirs, up to 16 more. |
| `palette` | `string[]` | Color presets: your own colors (`#rrggbb`), traced with only these instead of picking from the image. Gradients go off with it, since their stops would bring back the image's colors. |
| `merge` | `Record<string, string>` | See [`merge`](#mode-palette-colour-art) below. |
| `shapes` | `'cutout'`, `'tiled'` or `'layers'` | Color presets: how the shapes lie on one another. `'cutout'` (every preset but Poster): each edge is traced once and shared by the shapes either side, and in Logo, Illustration and Outline art each shape is also written whole under the shapes painted on it (see [Cut out](#cut-out-tiled-or-in-layers) below). `'tiled'`: every shape cut out, none overlapping another, for a cutter that cuts each piece on its own. `'layers'` (Poster's default): each shape whole, larger first, reaching under the shapes painted after it. Poster and Pixel art tile when cut out anyway. Before 0.17, `shapes: true` or `false` meant `exactShapes`; it still does, deprecated. |
| `threshold` | number, `'auto'` or `null` | `lineart` and `centerline`: see [binary mode](#mode-binary-line-art). Default `'auto'`. |
| `invert` | boolean | `lineart` and `centerline`: light ink on a dark background. A copy of the pixels is flipped; yours are left alone. |
| `linesOnly` | boolean | `lineart` and `centerline`: only the lines, for a drawing in color. A line is darker than both of its sides; a shadow or a dark fill is darker than only one, so it's left out. The line width is measured from the image. `threshold` then sets how much darker a line must be (`'auto'` or `null`: 40 levels; a darker threshold asks for more). Falls back to the plain split when no lines are found. |
| `strokeWidth` | number, px | `centerline`: the stroke width; measured from the ink when left out. |
| `deblur` | boolean | Color presets but `pixel`: [`deblur`](api.md) first, so a blurry image's soft edges don't trace as a band of an in-between color around every shape. For flat-color art; does nothing to an image whose edges measure crisp. |
| `smoothShading` | boolean | Color presets: [`smoothShading`](api.md) first, so noise and painted shading don't break into flecks and extra points. Left out, Logo, Illustration and Outline art smooth a noisy image by themselves, more gently (see [`noiseLevel`](api.md)); `false` never smooths. |
| `keepOutlines` | boolean | Color presets: [`boostLines`](api.md) first, so faint painted outlines stay apart from the shapes they part. Looks for wider lines on an enlarged image (`scale`). The outlines' ink doesn't take one of the `colors`: when it would, the palette gets one more. |
| `grayscale` | boolean | Color presets but `pixel`: trace in grays only, `colors` of them. Each pixel becomes the gray of its own OKLab lightness before the palette is picked. Ignored with your own `palette`. |

## Fitting

| Option | Type | What it does |
| --- | --- | --- |
| `tolerance` | number, px | How far the fitted outline may stray from the pixels. Higher means fewer nodes and a smaller file. 1 suits most logos. |
| `cornerAngle` | number, degrees | Turns sharper than this stay sharp corners; gentler ones become curves. |
| `speckle` | number, px | Regions smaller than `speckle` × `speckle` pixels merge into whatever surrounds them. 0 keeps everything. A region at least 0.25 (OKLab) from every color around it, such as a letter, stays from an eighth of that area up (at least 6 px). With `photo` the bar is 0.2, for a spot that touches no transparency and isn't a blend of two of its neighbors (the glint in an eye, not the mix along an edge). In flat art (not `photo`, not `pixels`), a small mark that stands out from the one color around it (everything 2 px out is that color, a shade of it, or the mark's own kind of ink, such as the outline or hair a pixel or two from an eye, as long as that touches the mark nowhere, the color around it is most of the ring, and the mark isn't an in-between color of that ink with no darker core, a smudge beside a line; and its most different pixel is 0.04 in OKLab from them, 0.15 in an image not saved without loss, and four times as far as they vary) is a mark, not a speck: a dot, an eye in a small face, a leaf's vein. A mark blurred into a ring of in-between colors, as a small face's eye is in a JPEG or once enlarged, is judged whole, and a mark labeled with an in-between color of the palette (a dark eye on skin that came out orange or green) is drawn in the darker or lighter color it is a blend of. It stays when it is as long as `speckle`, or, a dot, from an area of `speckle`^2.5 / 90 px (1.5 px at least: 2 px at 8, as a thirty-second of the speck, 35 px at 25, so a raised `speckle` still clears faint small text); in an image saved without loss, a hairline thinner than a pixel, which labels as dashes, is joined up first. In Logo and Illustration a line thinner than a pixel is also found from how much it changes the pixels it crosses and drawn at its measured width, as one more shape on the shape it crosses (not with your own `palette`, in Outline art, with gradients, or with `scale` over 4). With `scale`, in flat art and up to 2, `speckle` is in the image's own pixels: it is multiplied by `scale`, as are the clean-up's other sizes, while a mark that stands out is still judged at the size traced. |
| `smoothing` | number, px (optional) | Half-window of the smoothing over the pixel staircase. Default 12; it narrows by itself on tight curves. |
| `exactShapes` | boolean (optional) | Exact shapes: an outline that has one neighbor all the way round and is a circle, an ellipse, a rectangle, a rounded rectangle or a regular polygon (3–12 sides) is drawn as that shape exactly, rather than as fitted curves. Only outlines that fit within 0.3 px RMS (0.85 px at worst) qualify, so a shape that's nearly round stays as traced. Both sides of the edge get the same shape, so shapes still tile. On in Logo, Illustration, Outline art and Line art; in the 0.3 form, where it is called `shapes`, off unless set. |
| `strokes` | boolean (optional) | Lines as strokes, for flat outline art (palette mode, not with `photo` or `pixels`). A color that stands out from the paper (0.25 in OKLab) and is at least 30% thin, long parts (up to 8 px wide and eight times as long; wider areas of it are left out first, so an outline running into a solid area still counts) becomes a line. Its anti-aliased edges and darker shades join it; each connected piece is then measured, and only pieces at least 2.5 px wide, eight times as long as wide and within 20% of the color's usual width are traced, down their middle, as one stroked path `{ d, fill, stroke }` (`stroke` is the measured width), drawn after the shapes with round caps and joins. The rest (small lettering, short marks, a heading in the same ink) stays shapes. The shapes either side grow under the line to its middle. Default false. |
| `scale` | number (optional) | How many times the image was enlarged before tracing (an upscaled small image, a full-size trace). With `strokes`, the widths above are multiplied by it. Logo, Illustration and Outline art also use it to tell a solid color from an edge's blend when picking the palette. In flat art (not `photo`), up to 2, `speckle` and the clean-up's other sizes are multiplied by it; past 2 (in the app, an image under 512 px, enlarged to 1024 px and blurred) and with `photo` or in binary mode (line art) they stay in the pixels traced. Whether the image was saved without loss is judged as before it was enlarged: a pixel counts as inside a fill when it is the same color 1 + 1.5 × (`scale` − 1) pixels each way (rounded up), since enlarging spreads each edge's blend. Default 1. |
| `gradients` | boolean (optional) | Soft shading as gradients (palette mode, not with `pixels`). Neighboring regions whose boundary is soft (across it the image changes by under 0.4 of their two colors' difference, or under 10 levels) are one shade; if a linear or a radial gradient, fitted by least squares on their pixels, at least halves the error of one flat color and comes within 10% of the bands' own, they become one shape filled with it. A neighbor the gradient draws at least as well as its own color joins it. The path gets `gradient` (`{ type: 'linear', x1, y1, x2, y2, stops }` or `{ type: 'radial', cx, cy, r, stops }`, in the trace's pixels, stops `{ offset: 0–1, color }`), and its `fill` is the shade's average color; `toSvg` writes the gradients in `<defs>` with `gradientUnits="userSpaceOnUse"`, and fills the path with `url(#…) #rrggbb`, its average color as the fallback. Default false in `traceInlay`: a cutter or a plotter can only draw flat color. With `trace` and the option left out, Illustration and Outline art have it on, and Logo and Poster turn it on when [`shadeLevel`](api.md) finds soft shading in the image (0.01 or more), so flat art still traces flat; `false` never draws a gradient. |
| `pixels` | boolean (optional) | The 0.3 form only; the `pixel` preset sets it. Pixel art: no clean-up and no curve fitting; every boundary is its exact pixel staircase. |
| `photo` | boolean (optional) | The 0.3 form only; the `poster` preset sets it. Photos: a speck joins the color it shares the most edge with, among the neighbors about as near its own color as the nearest (within 0.1 in OKLab), and slivers are left alone. A speck-sized group of touching specks takes the color of its core when that stands out from every larger region beside it (0.2), so a small spot in a ring of blend stays whole. Clusters under 0.035 apart that are blotched into each other settle into one, and a thin line blotched with a chain of them (an outline that the palette split into several near-blacks) takes one, end to end; two tints that meet along a clean edge stay two. Not with `faint: false` (your own palette). Without it (flat art) a speck joins the nearest color, and slivers under 2 px wide fold into a neighbor of nearly the same color, so a thin stroke that lossy compression split into two shades of its ink stays whole. |
| `wholeBackground` | boolean (optional) | The 0.3 form's switch between cut out (`true`) and tiled (off unless set). In the preset form it is deprecated since 0.17: `false` is `shapes: 'tiled'`. |
| `stacked` | boolean (optional) | The 0.3 form's name for `shapes: 'layers'` (and the preset form's deprecated `layers: true`). Stacked shapes, for photos: each shape is drawn whole, without the holes other shapes sit in, larger shapes first, and reaching under the neighbors drawn after it. The picture is the same as cut-out shapes, without the hairline seams where anti-aliased edges meet, for more path data. Holes onto transparency are kept. Default: cut out, which is what vinyl cutters and screen printers want. |

## Cut out, tiled or in layers

`shapes` picks one of three ways for a color trace's shapes to lie:

- **`'cutout'`**, the default in every color preset but Poster: every edge between two colors is traced once
  and both shapes use it. In Logo, Illustration and Outline art each shape is
  also written whole under the shapes painted on it, without the holes they sit
  in: each is painted on the neighbor it shares the most edge with among those
  painted before it (larger outlines first), so the background is one shape
  under everything and a leaf runs on under its veins. Shapes are nested or
  side by side along one shared edge, never partly overlapping, and no seam
  shows the color beneath a thin shape.
- **`'tiled'`**: every shape cut out, so the shapes tile with no overlaps, for
  a cutter that cuts each piece on its own.
- **`'layers'`**, Poster's default: each shape is drawn whole, without the
  holes other shapes sit in, larger shapes first, reaching under the neighbors
  drawn after it. For photos the picture is the same as cut out, without the
  hairline seams where anti-aliased edges meet, for more path data. In flat art
  shapes are in front-to-back order, and a shape behind another is completed
  under it (a disc behind a bar is one disc).

Holes onto transparency always stay. Before 0.17 these were `layers: true`
and `wholeBackground: false`; both still work, deprecated, and a `shapes`
mode wins over them.

## Modes (the 0.3 form)

The deprecated `trace(rgba, width, height, options)` takes one of these two
modes, with a palette you pick yourself. The presets choose them for you.

### `mode: 'palette'`: color art

```ts
{ mode: 'palette', palette: string[], merge?: Record<string, string> }
```

Each pixel takes the nearest `palette` color (`#rrggbb`), judged in OKLab so
"nearest" matches what you see. A pixel between two colors (anti-aliasing)
takes the nearest color among its neighbors, so an edge never grows a sliver
of an in-between color.

Three helpers pick a palette from the pixels:

- `peakPalette(rgba, maxColors, { width })`: the sharp peaks of the color histogram,
  which are flat art's real colors. Close colors (under 0.07 apart in OKLab)
  count as one. A color needs 0.2% of the image, or 0.05% if it isn't a blend
  of two colors already picked (so a small decal counts, an anti-aliased edge
  doesn't); all three can be changed with a third argument,
  `{ minDistance, minShare, minDetail }`. Pass the image's `width` too: then
  pale tints are found by their flatness (a light fill on white, too close to
  white to count as a peak), and a blend that is never flat is left out at any
  share under 2%. `minTint` (0.02) and `minFlat` (0.001) tune the tints, which are only ever pale (OKLab lightness 0.85 or more).
  On flat art (80% of pixels flat or more), the `width` also lets spare slots
  take flat colors under 0.07 from a picked one but more than 0.035 from it,
  over at least 0.2% of the image (never under 0.1%), that aren't a gradient's
  shades: neutral-gray grille bars beside a blue-gray cab.
- `exactPalette(rgba, maxColors)`: the exact colors, most-used first. For
  pixel art, where a one-pixel eye matters and two close shades are on
  purpose.
- `quantizePalette(rgba, maxColors)`: the colors that best summarize the
  image, by k-means in OKLab. For photos, which have no histogram peaks.
  Deterministic: the same image gives the same palette every time.

`merge` folds colors together before any shape is built, so the edge between
them disappears: `{ '#e9a13b': '#d9542b' }` traces the yellow as red.

### `mode: 'binary'`: line art

```ts
{ mode: 'binary', threshold: number | 'auto' | null }
```

Ink is anything darker than `threshold` (0–255), and only ink is drawn. With
`'auto'`, the threshold is the image's own split between ink and paper
(Otsu's), so a mid-blue line traces as well as a black one; on a blank page
with nothing to split it falls back to 128. With `null`, each pixel is compared with its neighborhood instead, for photos of
paper under uneven light. For light ink on a dark background, invert the
pixels first.

### `closeGaps`

With `closeGaps: true`, a line broken by a small gap is joined before it's
traced: in line art's ink (`mode: 'binary'`), in Outline art's lines
(`strokes: true`), and in `centerline`'s ink. Two line ends that point at each
other across a gap join, and so does a line that stops just short of another
(a T). A join crosses one gap only, at most 1.6 times the line's width and
5.5 px, so dashes and gaps left on purpose stay open. Off by default.

## The presets

These are the Inlay app's presets, and what each sets.

| Preset | Sets |
| --- | --- |
| `logo` | palette from peaks, `colors: 8`, `speckle: 8`, `tolerance: 1`, `cornerAngle: 45`, `exactShapes: true`, `shapes: 'cutout'` |
| `illustration` | palette from peaks, `colors: 24`, `speckle: 4`, `tolerance: 0.75`, `cornerAngle: 60`, `exactShapes: true`, `shapes: 'cutout'`, `gradients: true` |
| `outline` | Illustration's, plus `strokes: true`, `closeGaps: true` |
| `lineart` | one ink, `threshold: 'auto'`, `speckle: 6`, `tolerance: 1`, `cornerAngle: 45`, `exactShapes: true`, `closeGaps: true` |
| `centerline` | one ink as strokes, `threshold: 'auto'`, `speckle: 4`, `tolerance: 1`, `cornerAngle: 45`, `closeGaps: true` |
| `poster` | palette by clustering, photo clean-up, `colors: 24`, `speckle: 8`, `tolerance: 0.75`, `cornerAngle: 90`, `shapes: 'layers'` |
| `pixel` | exact colors, pixel staircases, `colors: 32`, `speckle: 0`, `tolerance: 0.25`, `cornerAngle: 0` |

Small images trace better upscaled first: the app scales anything under 512 px
up to about 1024 px, with smoothing, before tracing (except pixel art).
