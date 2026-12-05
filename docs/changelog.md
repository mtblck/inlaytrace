---
order: 41
---

# Changelog

What changed in each release of [`inlaytrace`](https://www.npmjs.com/package/inlaytrace),
the tracing package (see [The package](package.md)). The [app](https://inlaytrace.com/app/)
and this site update as changes land and aren't versioned. Changes waiting for
the next release are in [`.changeset/`](../.changeset/); the
[GitHub releases](https://github.com/mtblck/inlaytrace/releases) carry the same notes.

<!-- Written by scripts/changelog.mjs from packages/inlay/CHANGELOG.md: edit that (or the changesets), not this. -->

## 0.9.0

### Minor Changes

- `illustration` and `outline` now cut their shapes out by default (`layers: false`), as `logo` already did, so each edge is traced once and shared by the shapes either side; pass `layers: true` for the old output. `poster` still stacks. Gradients no longer need `layers`: `illustration` and `outline` draw soft shading as gradients cut out too (pass `gradients: false` for flat color, as a cutter wants).

## 0.8.0

### Minor Changes

- `sticker()` can cut around the art itself: `cutAlong: 'art'` puts the cut line `cutOffset` px out from the drawing (at most the margin), inside the backing (a kiss cut), with a loop for each separate piece. The default, `'edge'`, cuts along the backing's edge as before.

## 0.7.0

### Minor Changes

- Two fixes found on a flat illustration of a blue jay. `poster` keeps a small spot that stands out from what's around it, such as the glint in an eye: at 1024 px and under, a 7 × 9 px glint dissolved speck by speck into the eye. And `logo`, `illustration` and `outline` give a large pale fill beside the page its own color at any `colors`: an off-white belly, the image's third color, traced as the page at 8 colors and as a pale blue at 10.
- New `linesOnly` option for `lineart` and `centerline`: only the lines of a drawing in color, not its dark areas. Line art splits by lightness, so a painted drawing's shadows and dark fills came out as solid ink. With `linesOnly`, ink is what's darker than both of its sides (a black-hat filter), at a radius measured from the image's own line width, and each line is cut at half its depth so it keeps its drawn width. On a painted pot and two mugs, Line art went from three black silhouettes to the outlines alone. The width is one for the whole image, so a line much bolder than the rest can drop out. Off by default; it adds about 0.4 s at 1024 px and 0.8 s at 2048.

## 0.6.2

### Patch Changes

- Logo and Illustration keep small flat shading on grainy or lossy art, such as a thin darker band in hair or the inside of a mouth, which used to be dropped as the anti-aliased edge between its neighbors. A soft edge's blend no longer crowds out a real fill close to it (a face traced pale gray at 2×). Stacked shapes keep a hole when a shape painted before them is anywhere inside it, not only along its edge, so a white eye inside a dark rim is no longer painted over.

  `keepOutlines` no longer takes a print's grain or stipple for lines: a line must also be deeper than the light specks around it. Fills stay clean, small shading keeps its color, and traces of grainy art with it on are much smaller.

  `peakPalette` takes a `scale` option (how many times the image was enlarged), and `trace` passes its own `scale` on to it.
- Logo, Illustration and Outline art palettes keep small solid fills on busy art. A solid fill (a red dress on a poster) now takes the place of a soft blend waiting under the color cap, if it weighs at least half as much. With `keepOutlines`, the painted outlines' ink comes on top of `colors` instead of taking one of them.

## 0.6.1

### Patch Changes

- Poster draws each outline in one ink, end to end. A drawing's dark outline that the clusters split into several near-blacks came out as lengths of two or three of them, with a kink and a step in the line's width at each seam. Now a thin line blotched with a chain of close clusters takes the one nearest its mean color, along its whole length. Fills and shading are untouched, and photos trace as they did (within 0.3% of the same error, in 1% fewer bytes); tracing takes about 15% longer.
- Poster draws a drawing's dark outlines smoothly, as one ink. Its clusters split one ink into several near-identical shades, blotched into each other: small pieces at the outline's edge were folded into the paper beside them, which left notches, and the rest traced as hundreds of pieces with a kink where two met. Now a small region joins a neighbor close to its own color when there is one, rather than whichever color it touches most; and where two clusters under 0.035 apart (OKLab) are blotched together, the region takes one of them. Tints that meet along a clean edge, as bands of shading do, stay apart. Photos trace about 11% closer to the source, in about 5% fewer bytes.

## 0.6.0

### Minor Changes

- New `sticker(result, options)` and `stickerSvg(result, options)`: a solid backing behind a trace, so it prints and cuts as one sticker. The backing follows the art's outline grown by a margin (holes filled, tight inside corners rounded off so a blade can follow them, then traced into one smooth path), or is the smallest circle, upright oval, square or rectangle round it, with rounded corners if asked. Options give the margin, colour and corners, and a cut line with bleed: the backing reaches past the cut so a cut that lands a little off never shows a sliver of the background. A background shape is left out, and a sheet of objects gets a backing each.

## 0.5.0

### Minor Changes

- New `deblur` option (and `--deblur` on the command line) for soft photos, screenshots and enlarged copies of flat-colour art. A blurred edge is a ramp, and its middle traced as a band of an in-between colour round every shape. `deblur` measures the blur place by place, finds the flat colours the image is made of, and works out the flat shapes that, blurred the same way, look like the image; those are traced instead, their straight edges drawn as true lines and their corners kept. It tells a lens's blur from a resize's, which decides where each edge sits, and takes out a colour fringe on the way. Images whose edges measure crisp are left as they are. `traceAsync` reports it as a `'deblur'` stage, pausing after each sweep of its search, so it can be cancelled. On a soft photo of a dump-truck logo the Logo SVG went from 411 KB with a halo round every shape to 71 KB without. Also exported: `deblur(rgba, width, height)` and `edgeBlur(rgba, width, height)`, which measures how soft an image's edges are, in px.
- Exact shapes are chosen by drawing them: a shape near the fit limits is kept only if it covers the region as well as the free fit, and a small regular polygon (a hexagon a few pixels across) is no longer drawn as a circle.
- New `traceAsync(image, { signal, onProgress, …options })`: the same trace as `trace`, but it pauses between stages to report progress, gives the thread time to do other work, and stops when its `AbortSignal` aborts.

### Patch Changes

- Logo and Illustration keep a flat colour that sits close to another one, when there's room under the colour cap: a truck logo's neutral-grey grille bars and tyre treads, 0.057 from its blue-grey cab in OKLab, used to trace as the cab, smeared with navy. Only flat art gets this (four in five pixels flat), and gradients' in-between shades are left out, so photos and soft shading trace as before. A shade between two close colours (the truck's bumper) now takes one of them for its whole region, instead of blotches of both.
- A barely-there gradient in a background (a near-white vignette) no longer traces as ragged bands of close tints: Logo, Illustration and Outline art join them into one flat shape in their commonest colour. Only close colours the image passes between without an edge are joined, so a pale fill on white stays a shape, and your own palette keeps every colour. On a dump-truck logo the Logo SVG went from 107 to 63 KB.

## 0.4.0

### Minor Changes

- A command line: `npx inlaytrace logo.png -o logo.svg --preset logo`. PNGs are read with Node's own zlib, so the package still has no dependencies; JPEG, WebP, GIF and TIFF use sharp when it's installed beside it. `--help` lists the flags, which follow the trace options.
- New `grayscale` option for the colour presets (not `pixel`): trace in greys only, `colors` of them, each pixel taken as the grey of its own OKLab lightness.
- Presets in the package, and a simpler call: `trace(image, { preset: 'logo' })`. `image` is anything shaped like ImageData (`{ data, width, height }`). The seven presets the app uses (`logo`, `illustration`, `outline`, `lineart`, `centerline`, `poster`, `pixel`) each pick their own palette and carry their own defaults, and any option overrides them. `palette` traces in your own colours, `layers` replaces `stacked`, `invert` traces light ink, and `presets` lists every default. Centerline paths are now `{ d, fill, stroke }` like Outline art's lines (`fill` the colour, `stroke` the width). `trace(rgba, width, height, options)`, `traceCenterline` and `centerlineToSvg` still work but are deprecated, and go in 1.0.
- The package entry no longer exports `mergeLabels`, `otsu`, `staircase` or `colorAt`. They were internals, exported for the app's tests and never documented. Everything left is in the API reference and stays through 1.0.

## 0.3.1

### Patch Changes

- New `closeGaps` option: a line broken by a small gap (up to 1.6 times its width, and 5.5 px) is joined before tracing, in line art's ink (`mode: 'binary'`), Outline art's lines (`strokes`) and `centerline`. Dashes and gaps drawn on purpose stay open. Off by default.

## 0.3.0

### Minor Changes

- Painted lines stay through smoothing and clean-up: `boostLines` can mark the pixels it darkens (a `lines` array), `smoothShading` takes a `keep` mask it leaves alone, and the tracer's new `lines` option stops a marked line from being folded into a neighbour as a sliver. A dark outline between two dark areas (trousers against a night background) now keeps them apart.
- New `boostLines(rgba, width, height, radius?)`: darkens faint painted outlines (thin lines darker than both their sides, found with a black-hat filter) before the palette is picked, so a mouth on a shadowed face or a line between two near-equal colours labels apart from them instead of being lost. Short dark marks are left alone as texture.
- New `smoothShading(rgba, width, height)`: an edge-preserving (bilateral) filter for painted art, run before picking the palette. Brush and JPEG noise inside a shadow evens out, so the shadow traces as one shape instead of flecks of its two nearest colours, while the edges between colours stay sharp.

### Patch Changes

- `centerlineToSvg` escapes the drawing's width and height like every other value it writes.
- Faster colour labelling: converting colours to OKLab reads linear light from a table instead of a power per channel, which cut a 24-colour trace of an 820 × 1162 painted poster from 20 s to 11 s with the same output.
- Gradient fills no longer smear one shape into its neighbour on painted art (a face into the hair or shadow beside it): a gradient must stay within 20 RGB levels of the image, and must draw each of the bands it replaces no worse than that band's own colour did.
- Smaller files with Keep painted outlines: with the tracer's `lines` option, the pieces one painted line labels as (a few dark shades along its length) now join each other instead of each staying a shape, and a marked piece too short to part anything folds into its neighbour like any sliver. 9–15% smaller on a painted film poster, with its outlines kept.
- Strokes keep sharp corners sharp (a flag's swallowtail no longer comes out rounded), and in outline art a dot drawn on a line's end (a flagpole's knob) stays a shape instead of being lost under the stroke.

## 0.2.0

### Minor Changes

- `stacked: true` now works for flat art too: shapes come back to front, each whole, with the parts hidden behind other shapes completed (a disc behind a bar traces as a whole disc). Which shape is in front is read from the junctions where two shapes' shared edge ends. Photos (`photo: true`) stack as before.
- Flat outline illustrations (thin coloured outlines on white, pale tinted fills) now trace. Speck clean-up folds a speck into its nearest colour, and no longer dissolves a thin stroke that lossy compression split into two shades of its ink. `peakPalette` takes a new `width` option: given it, pale tints are found by their flatness (new options `minTint`, `minFlat`), and a colour that is only ever an anti-aliased edge is left out. Slivers under 2 px wide fold into a neighbour of nearly the same colour. New option `photo` keeps the old clean-up for photos (specks join the colour they share the most edge with, no sliver pass), which is what a stacked `quantizePalette` trace wants. Binary and centerline modes take `threshold: 'auto'` (Otsu, falling back to 128 on a page with nothing to split). A thin closed shape (a 3 px letter stem) no longer collapses to a line, and the fitter no longer grows spikes on thin letters. On a new outline fixture, Logo went from 13.0% to 2.1% of pixels wrong; the badge, emblems and photos (with `photo`) score the same.
- New `strokes` option for flat outline art: in palette mode, the colours drawn mostly as thin, long lines are traced down their middle as one stroked path each (`InlayPath.stroke` is the width measured from the ink), with their anti-aliased edges and darker shades joined in, and the shapes either side meet beneath them. Small lettering, short marks and solid shapes stay shapes. `scale` says how far the image was enlarged, so the line widths scale with it. Off by default; output without it is unchanged.

  `toSvg` and `centerlineToSvg` now escape the attribute values they write, so a palette colour given with a quote in it can't end its attribute.
- `peakPalette` finds colours spread over several histogram bins (a photo's red lettering, a small decal) instead of stopping at the greys; flat art's palettes are unchanged. New option `minDetail`. Stacked shapes now reach under the neighbours painted after them, so no hairline seam shows where two shapes meet (12% closer on photos, about a third more path data).
- Lines within a degree of horizontal, vertical or 45° are now exactly that, so a square stays square after JPEG and lines either side of a junction line up. `fitChain` takes `snap: false` to keep lines as fitted.

### Patch Changes

- `centerline(rgba, width, height, options)` (and `traceCenterline`, `centerlineToSvg`): single strokes down the middle of the ink, for pen plotters and engraving, with the stroke width measured from the ink or set.
- Add a funding link (Ko-fi) to the package metadata.
- New `gradients` option: soft shading that a palette splits into bands of tints is traced as one shape with a linear or radial gradient (`path.gradient`, written by `toSvg` as `<linearGradient>` / `<radialGradient>`), when the gradient fits much better than a flat colour. Off by default.
- Lines about a pixel wide stay in one piece at a slant, instead of breaking into dashes or vanishing.
- Centerline and outline-art strokes run straight through junctions. Thinning bends the skeleton toward each junction, so an X of thick strokes came out pinched at its crossing and a T's stem bent to meet the bar; within a stroke width of a junction the arms are now cut back and drawn straight on to where their own lines meet.
- Small text and dots beside flat art now trace. Thin anti-aliased strokes (1.5 px grey letters) were labelled as the paper, pale edges as a nearby colour, and each letter then cleared as a speck. In flat art (not `photo`), a pixel between colours and close to none of them is now read as a mix of the pair that explains it best; one next to only one other colour keeps its own; and a speck that stands well apart from every colour around it stays from an eighth of the speck area up, so raising `speckle` still clears it. Poster output is unchanged.
- In images with exactly flat colours, such as most PNG exports, edges are placed between pixels from their anti-aliasing instead of on the pixel grid: straight sides land where they really are, and small shapes come out cleaner (2–16% fewer wrong pixels on the PNG fixtures, for the same nodes). Whether an image qualifies is judged from its pixels, so typical JPEG and WebP traces and Poster are unchanged.
- `toSvg` escapes the drawing's width and height like every other value it writes.
- Lines one or two pixels wide keep their width to their ends. Where such a line's outline turned back at its end inside one fitted run (an arm of a T or a Y), its two sides were joined at a point, so each arm tapered to nothing and thin outlines looked broken.

## 0.1.3

### Patch Changes

- New `shapes` option: a closed outline that is a circle, an ellipse, a rectangle, a rounded rectangle or a regular polygon is drawn as that exact shape instead of fitted curves (on the sample badge, 0.70% → 0.54% wrong pixels). Off by default.
- `detectSymmetry(rgba, width, height, options?)` finds the likeliest mirror axes (vertical and horizontal) and rotational orders (2–8 by default) in an image, each scored by the share of the drawing that matches its reflection or turn.

## 0.1.2

### Patch Changes

- Photos: `quantizePalette(rgba, n)` picks a photo's colours by k-means in OKLab (deterministic), and the `stacked` option draws each shape whole, larger shapes first, instead of cutting holes (same picture, less path data, no hairline seams). Also fixes speck merging, which could strand fragments of merged specks as new specks: on photos that left thousands of extra shapes, and a larger `speckle` gave more shapes rather than fewer.

## 0.1.1

### Patch Changes

- The npm page says the package has no dependencies or install scripts, and that releases carry provenance. No code changes.

## 0.1.0

First published release: the tracer the [Inlay app](https://inlaytrace.com/app/)
uses for logos, illustrations, line art and pixel art, built as ESM with type
declarations.

- `trace(rgba, width, height, options)` in `palette` mode (flat colour, with
  optional `merge` and `pixels` for pixel art) and `binary` mode (line art).
- `toSvg`, `traceInlay`, `peakPalette`, `exactPalette`, `oklab`, `fitChain`,
  `isFlat`, `pointAt`, `parsePath`, `serializePath` and `mapPoints`.
- `mergeLabels`, `otsu` and `staircase` are exported for the app's tests and
  aren't part of the stable API.
