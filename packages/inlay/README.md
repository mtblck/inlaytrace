# Inlay

A raster-to-vector tracer whose shapes **share their edges exactly**, like
inlaid wood: every boundary between two colors is traced and fitted once and
used by both neighbors, so shapes never gap. Two shapes either meet along one
shared edge or one is painted on the other, which runs on whole underneath, so
no seam shows through (`shapes: 'tiled'` cuts every piece out to tile
instead). Straight edges come out
as single lines, corners as single sharp points, and round things as smooth
curves. Pixel art keeps its exact staircase.

Pure TypeScript with no DOM and no WebAssembly: it runs in browsers, Web
Workers and Node. MIT licensed.

It is the tracer behind every preset of the [Inlay app](https://inlaytrace.com/app/),
from logos and pixel art to photos.

## Install

```bash
npm install inlaytrace
```

ESM only, with type declarations. Node 22 or newer, any current browser, and
Web Workers. No dependencies and no install scripts. Each release is published
from this repo's release workflow with
[provenance](https://docs.npmjs.com/generating-provenance-statements), so npm
shows which commit built it.

The [changelog](https://github.com/mtblck/inlaytrace/blob/main/packages/inlay/CHANGELOG.md)
lists every release.
Since 1.0, a minor version can add options, presets or exports and change the
traced output (different paths or colors), but never renames or removes
anything in the main entry's API or makes the measured quality worse
(`inlaytrace/experimental` may change). Renaming or removing an export, option
or preset, or changing a result type or what an option means, is a major
version. Pin an exact
version if you need byte-identical SVGs. The [full policy](https://github.com/mtblck/inlaytrace/blob/main/docs/package.md#versions)
says what counts as what.

## Use

```ts
import { trace, toSvg } from 'inlaytrace'

// A canvas's ImageData as it is, or anything shaped like it: { data: RGBA bytes, width, height }
const result = trace(image, { preset: 'logo' })

result.paths // [{ d: 'M…Z', fill: '#rrggbb' }, …] largest first, nonzero fill;
             // lines (Outline art, Centerline) are { d, fill, stroke: width }, stroked in `fill`, unfilled
toSvg(result) // '<svg …>…</svg>'
```

### Command line

```bash
npx inlaytrace logo.png -o logo.svg
npx inlaytrace photo.jpg -o photo.svg --preset poster --colors 16
npx inlaytrace images/ -o svgs/ --recursive --preset auto --report report.json
```

PNGs and JPEGs need nothing else. For WebP, GIF, TIFF or AVIF, install
[sharp](https://sharp.pixelplumbing.com/) beside it (`npm install sharp`). Without
`-o` the SVG goes to stdout. Several images, a folder or a glob trace on every
core into the `-o` folder, skipping SVGs already there; `--preset auto` picks a
preset per image, and likely-bad traces are flagged. `npx inlaytrace --help`
lists the flags, one for every option; [Command line](https://inlaytrace.com/docs/package/command-line/)
has the rest.

### Presets

| Preset | For |
| --- | --- |
| `logo` (default) | Few flat colors (8), crisp corners, shapes cut out along shared edges, exact circles and rectangles. |
| `illustration` | More colors (24), smooth curves, shapes cut out along shared edges, soft shading as gradients. |
| `outline` | Illustration, with thin drawn outlines (2.5–8 px; give `scale` if the image was enlarged) traced down their middle as round-capped strokes, and the shapes either side meeting beneath them. |
| `lineart` | Ink drawings and scans: ink darker than the image's own ink/paper split (Otsu; colored ink works too), small breaks in lines closed. Only the ink is drawn. |
| `centerline` | Single strokes down the middle of the ink, at the width measured from it, for pen plotters and engraving. |
| `poster` | Photos as flat color bands: colors clustered (k-means in OKLab, deterministic), each shape whole, larger first. |
| `pixel` | Pixel art: exact colors, no clean-up of lone pixels, no curve fitting; every boundary is its pixel staircase. |
| `lowpoly` | Low-poly: about `triangles` flat triangles (2000), smaller where the image has detail, in colors clustered as Poster picks them (32). |

Any option overrides the preset: `colors`, `palette` (your own colors, as
`#rrggbb`, or `#rgb`; anything else throws), `merge` (`{ '#from': '#into' }`), `speckle`, `tolerance`,
`cornerAngle`, `shapes` (`'cutout'`, `'tiled'` or `'layers'`), `exactShapes`, `strokes`, `gradients`, `closeGaps`,
`threshold`, `invert`, `linesOnly`, `strokeWidth`, `deblur`, `smoothShading`, `keepOutlines`, `grayscale` and
`scale`. [Options](https://github.com/mtblck/inlaytrace/blob/main/docs/package/options.md)
says what each does.

### Also exported

- `centerline(rgba, width, height, options)`: single
  strokes down the middle of the ink, for pen plotters and engraving, with the
  stroke width measured from the ink (or set).
- `oklab(rgb)`: the perceptual color space the palette and labeling use.
- `sticker(result, options)` / `stickerSvg(…)`: a solid backing behind a trace,
  so it prints and cuts as one sticker: the art's outline grown by a margin,
  or a circle, oval, square or rectangle around it, with an optional cut line
  and bleed.

### Experimental

The building blocks under the tracer are in a second entry,
`inlaytrace/experimental`, which may change in a minor release (pin the
version if you use them):

```ts
import { fitChain, parsePath, detectSymmetry } from 'inlaytrace/experimental'
```

- `fitChain(points, closed, options)`: the curve fitter on its own, for any
  chain of points about a pixel apart (corners, straight runs, Schneider
  Béziers between them).
- `parsePath(d)` / `serializePath(subpaths)`: path data as editable nodes with
  absolute handles, and back. Round trips are idempotent after the first pass.
- `detectSymmetry(rgba, width, height)`: the likeliest mirror axes and
  rotational orders in an image, each scored by how much of the drawing
  matches (the app offers to enforce one at 95% or more).
- The image filters `trace` runs through its options (`smoothShading`,
  `deblur`, `boostLines`, with `noiseLevel`, `shadeLevel` and `edgeBlur`
  measuring), and `backgroundsOf`, which finds a trace's background shapes.

## How it works

1. **Label** every pixel with a palette color in OKLab. A pixel between two
   colors (anti-aliasing) takes the nearest color *among its neighbors*, so
   a red/blue edge never grows a purple sliver.
2. **Clean up**: a pixel whose neighbors nearly all disagree joins them;
   regions smaller than `speckle`² merge into their surroundings, unless they
   stand out clearly from the one color around them (a dot, a hairline).
   In Logo and Illustration, lines thinner than a pixel are then found from
   how much they change the pixels they cross and drawn at their measured width.
3. **Walk the cracks** between differently labeled pixels. Where three regions
   meet is a junction; each boundary between junctions is one chain, with one
   region on either side.
4. **Fit each chain once**: corners are two straight sides meeting near the
   outline; straight runs become single lines; the rest become least-squares
   cubic Béziers with matching tangents, smoothed only as much as the local
   curvature allows.
5. **Assemble** each region from its chains (reversed where it sees them from
   the other side). Neighbors share the same fitted edge exactly.

The full write-up, with measurements, is in the
[docs](https://github.com/mtblck/inlaytrace/blob/main/docs/how-it-works/inlay.md);
[getting started](https://github.com/mtblck/inlaytrace/blob/main/docs/package/getting-started.md)
covers reading pixels in the browser and in Node, and the
[API reference](https://github.com/mtblck/inlaytrace/blob/main/docs/package/api.md)
every export.

## Measured

On a 640 px JPEG of a five-color badge, scored by rendering at 4× against the
clean source art: 0.47% wrong pixels with 135 nodes, against 0.94% with 269 for
VTracer 1.0 with its curves simplified, and 0.58% with 2,415 at the closest of
80 settings tried. On a 16 px pixel-art sprite Inlay draws every pixel exactly (VTracer
gets 4 wrong) and uses about 14% fewer nodes.

On three photos (quantized palette, stacked), rendered back and compared with
each photo: a mean error of 9.0 against VTracer's 14.7, with 52% fewer shapes
and a 10% smaller file.

## License

MIT. Source, issues and the app: [mtblck/inlaytrace](https://github.com/mtblck/inlaytrace).
