# Changelog

What changed in each release of [`inlaytrace`](https://www.npmjs.com/package/inlaytrace),
the tracing package (see [The package](docs/package.md)). The [app](https://inlaytrace.com/app/)
and the [site](https://inlaytrace.com) update as changes land and aren't versioned. Changes waiting for
the next release are in [`.changeset/`](.changeset/); the
[GitHub releases](https://github.com/mtblck/inlaytrace/releases) carry the same notes.

<!-- Written by scripts/changelog.mjs from packages/inlay/CHANGELOG.md: edit that (or the changesets), not this. -->

## 1.0.0

### Major Changes

- Inlaytrace 1.0. The API of the main entry, `inlaytrace`, is now stable: from here on, renaming or removing an export, option or preset, or changing a result type or what an option means, waits for 2.0. Minor versions can still change the traced output, but never make the measured quality worse ([the versioning policy](https://github.com/mtblck/inlaytrace/blob/main/docs/package.md#versions) says how that is measured). `inlaytrace/experimental` may still change in a minor version. No API changes from 0.22.1 beyond the additions below.

### Minor Changes

- A `lowpoly` preset draws an image as flat triangles: about `triangles` of them (default 2000), more where the image has detail, in `colors` clustered colors or your own `palette`, and in grays with `grayscale`; the command line takes `--triangles`. `PresetName` and a preset's `kind` gain `'lowpoly'`. The triangles overlap by a fraction of a pixel so no seams show. `inlaytrace/experimental` adds `plot`, which draws a photo as pen strokes for a plotter (crosshatching, a spiral, or one continuous line), and `plotSpacing`, the line spacing `plot` will actually use.

### Patch Changes

- `inlaytrace/experimental` adds building blocks for making things. `dither` turns a photo into a 1-bit image for laser engraving with Floyd–Steinberg, Atkinson or ordered dithering, and `bitmapToRgba` paints that image as pixels. `halftone` turns a photo into dots, squares or lines as SVG shapes. `engraveGray` holds the shared brightness, contrast, gamma and invert step. `tumblerWrap` lays art flat for a straight or tapered tumbler, and `MATERIALS` with `materialTexture` draws wood, slate, leather, acrylic, anodized aluminum and cork surfaces for previews.

## 0.22.1

### Patch Changes

- The type docs spell color the American way, as the rest of the docs do, and the README says the CLI reads AVIF with sharp installed.
- `trace()` and the command line throw a clear error for a number option that can't mean anything, such as `colors: 0`, a `threshold` of `"128"` or a `tolerance` of 0, instead of tracing an empty drawing and reporting success. On the command line, `--report` is now written when a single image fails too, and its folder is made if it isn't there.
- The command line reads a PNG only to the size its header gives (one with more data than that goes to sharp, where it's installed), and says so plainly for a PNG over 100 megapixels instead of trying to read it.

## 0.22.0

### Minor Changes

- Small shapes come out as what they are. A star, a plus sign or a notched shape under about 20 px had corners too close together to measure, so it was traced as a blob. Its anti-aliased pixels say how much of each the shape covers, so the shapes that could have made them are now drawn, moved until they match, and the closest is kept: on test shapes 6 to 40 px across, edges are about half as far off as before (0.12 to 0.06 px from a PNG, 0.14 to 0.07 from a JPEG at quality 72), and stars about a tenth. It also works on images enlarged before tracing (`scale`).

### Patch Changes

- Photos and JPEGs trace about 10% faster, with the same SVG: a 1200 px JPEG that 0.20.1 slowed down takes what it took on 0.19.0 again.

## 0.21.0

### Minor Changes

- `presets.logo.kind`, and the `kind` of every other color preset, now reads `'color'` instead of `'colour'`, like the rest of the API. Code that compares it with `'colour'` needs that one word changed.

### Patch Changes

- The command line reads JPEGs by itself: `npx inlaytrace photo.jpg` works with nothing else installed, turns the photo upright, and gives the same pixels sharp does. CMYK and other rare JPEGs still go through sharp.

  Every trace option now has a flag. New: `--merge`, `--smoothing`, `--scale`, `--gradients`, `--strokes`, `--close-gaps`, `--smooth-shading`, `--keep-outlines`, `--lines-only`, and `--threshold adaptive`.
- JPEGs trace in 40 to 50% less time, with the same SVGs byte for byte. The clean-up passes added in 0.20.0 found an image's regions again and again, and the hairline search measured every line twice; the regions are now kept until a pass changes them, and a line is measured again only where another crosses it.

## 0.20.1

### Patch Changes

- Painted outlines in a cartoon or film poster stay smooth and keep their color. A brush line that swells along its length is a shape again, not a stroke of one width drawn in straight pieces (since 0.20.0); `boostLines` darkens a faint line until it is 30 levels below its sides and no further, so a navy outline no longer turns black where it is thin; and a small dot in a picture enlarged before tracing (`scale`) stays round instead of becoming a diamond. `isPhotograph` joins `inlaytrace/experimental`. A picture where more than a tenth of the line work swells gets no hairline strokes at all, so one outline is no longer half stroke and half shape. And the palette adds the ink of thin drawn lines that no picked color is near (`lineInks`), while there is room under the color cap: dark brown face lines between skin and hair are no longer traced in navy, in the hair's brown, or dropped. In such a hand-drawn picture a small brush mark is also never fitted as a bar or a polygon. And a speck no longer joins a smaller speck of another color altogether while it waits for its own turn: a pocket of brown hair between two outlines came out as a blue blot. A speck whose pixels are much nearer a color beside it than the color it was labeled joins that color: a paler strand of orange hair no longer comes out as a skin-colored or white streak. And the faded end of a drawn line, labeled a mid-tone, takes the line's color (`fadedEnds`): the ring round an eye is one line, not a dark arc with a brown stroke carrying on from it.

## 0.20.0

### Minor Changes

- Small polygons keep their shape. A shape whose sides are shorter than about 9 px, such as a key on a drawn keyboard, a chip or a small tag, had corners too close together to measure, so it came out as a rounded blob. A small closed outline is now also tried as a polygon of three to six sides: each corner goes where its two sides meet, a four-sided shape whose opposite sides nearly agree is drawn as a true parallelogram, and corners are rounded by as much as the outline shows. It is drawn that way when it covers the shape about as closely as the curves did, and every corner turns at least as far as the Corners setting asks. A five- or six-sided result is drawn with four sides when that fits about as closely. Small dots and other round shapes stay curved.

  Small shapes joined where a thin gap between them faded are parted again. In a JPEG, the one-pixel gaps between keys fade in places until two keys are labeled as one shape joined by a neck, or touch at a corner; the pixels of that neck still lie toward the gap's color, so where taking them away leaves two solid shapes, they are drawn in the gap's color again, and of two shapes touching only at a corner across a gap, the corner pixel nearer the gap's color takes it. A hairline lightened in places, a thin part drawn in the shape's own color, and anything in a PNG are left as they are.

  In a JPEG, a small bar such as a port light or a dash is drawn as a slanted rectangle, its length and width taken from its outline, where it covers the shape about as closely as the curves did. A key up to about 160 px around, such as an L-shaped Enter key, is tried as a polygon too, so its inside corner stays sharp.

  A dark line one pixel wide at a slant in a JPEG stays one line. Blurred, its two sides are different colors (a trackpad's rim between the case and the pad), so its pixels touched only at corners with no checkerboard to join, and the clean-up erased it dash by dash. Pieces of such a line that meet at a corner, or across one missing pixel, are joined, and kept joined only where they make a line at least 16 px long. A region about a pixel wide has its edges fitted as closely as a found thin line's, so it no longer collapses to nothing. PNGs are left as they were.

  A thin outline whose color lies between two others is kept as a color. A blue-gray outline about halfway between navy and a pale gray was left out of the palette as their anti-aliased edge, so a cloud drawn in green on white lost its outline. A blend is where its two colors meet; a color left out that way whose pixels are mostly away from those two (under 30% beside both) is now picked while there is room under the Colors setting.

  A long, faint line in a JPEG is drawn whole. The thin-line finder left out a faint rule along a laptop's front because its middle wandered a little more than the JPEG limit allowed (now 0.75 px), and because the line carried on past where the finder lost it; a straight line 40 px or longer is now followed on to where it stops, up to 40 px.

  A keyboard's tray stays. In a JPEG, the gray tray between and around a laptop's keys was folded into the case color as a smear along each key's edge; a thin network touching eight or more shapes (and of 200 px or more) is now kept as drawn. Where the tray's rim faded so a key touches the case along a short stretch or at a corner, the rim is closed again so the key is still drawn as one sharp shape, and a JPEG key cap with parallel sides is kept as a parallelogram even where blur has rounded its ends a little more.

  A thin line along the seam between two colors is drawn in a JPEG. A gray rule where a laptop's light case meets its green base has a different color on each side, so the thin-line finder (which looks for a line over one color) never saw it, and the labels had it only in dashes. Pixels darker (or lighter) than both sides, lying off the way between them toward a third color of the palette, are now joined into a line about a pixel wide, 20 px or longer, where the labels don't already have that outline and the line runs straight (a curved outline, a face's, is left to the labels).

  Auto no longer picks Line art for a drawing shaded in grays. A black stag with gray facets has no color and is mostly dark, so it passed the ink test, and Line art drew its facets solid black. Gray pixels inside the dark, two pixels or more from the paper, at a tenth of the dark pixels or more, now make it Logo (`looksInky` takes the copy's width for this; without it, it reads as before).

  Thin lines between shapes in a JPEG (the white lines of a faceted, low-poly drawing) come out even and sharp. A line a pixel or two wide used to have each of its edges fitted from the pixel steps on its own, so it swelled, pinched and broke. Now the line's middle and width are read from the pixels across it, between pixels, and both edges are placed from that one middle; where two such lines meet, the shape between them keeps a sharp corner; and a shape's tip a few pixels from a junction is no longer cut off.

  A thin line's faded stretch is the line again. Where a white line a pixel wide thinned or fell between two pixels in a JPEG, those pixels were labelled one of the drawing's grays and drawn as a gray strip in the middle of the line. A thin region whose color lies between the color beside it and a color it touches only at its ends now takes that color, at the width the pixels show.

  Hairlines between shapes are drawn as strokes in a JPEG. A line under two pixels wide that is lighter or darker than the shapes on both sides of it (the white lines between the facets of a low-poly drawing) is now one path down its middle with one measured width, and the shapes either side meet under it, as Outline art already does for its outlines. As a shape cut out of its neighbors, its two edges were fitted apart, and it came out thick, wobbly and broken. A lone stroke on one background, a strip beside a gradient and a line wider than that are drawn as before.

  A hairline is now followed through the pixels where it runs beside a mid-tone shape and took that shape's color, so a network of lines between facets comes out whole instead of dashed, and two lines that run close together stay two lines.

  Exact shapes now include regular stars: a star of 3 to 8 points is drawn with equal points and straight sides, like the circles, rectangles and regular polygons before it.

  Straight hairlines are drawn straight, from where they meet to where they meet. The lines between a low-poly drawing's facets used to follow their skeleton, which wanders half a pixel and bends toward every crossing; each that keeps to one line is now that line, the point where lines meet is where they cross, and the short spurs and tiny loops thinning left at crossings are gone.

  A thin line alone on one shape (a laptop's front edge, a rule across a panel) is a stroke too, unless the line was already read from the picture with its own middle and width. One line that the palette split into two close colors along its length is one stroke in one color.

  `shapes: 'tiled'` keeps thin lines as cut-out shapes: Tiled promises that nothing overlaps, and a stroke lies on the shapes under it.

  A small straight bar that other shapes meet (a slot between a body and its edge) is fitted as one slanted rectangle, where its two edges, fitted apart, bulged and pinched.

  A dark hairline is followed round a corner. Where a line turns and thins, its corner pixels took the color of the shape beside it and the line came out as two strokes that stopped short; two long pieces of one line are now joined through the dark pixels between them, so a line that comes back beside itself (the front edge of a laptop) is one stroke. Its long straight stretches are written as straight lines and each turn between them as one curve.

  The shapes under a hairline's stroke meet on the stroke's middle. Read from the pixels, their shared edge was read off the line's own dark or light pixels, to one side of it, and a sliver of the wrong shape showed beside the stroke.

  A small bar with round ends is a pill: when the picture shows the corners of the bar's box empty, its ends are half circles and the shapes that meet it meet it on them; a bar with square ends stays a rectangle.

  One hairline that the palette gave two far-apart colors along its length (dark near a shape, paler further on) is one stroke in the color most of it has, when the second piece is a hairline itself, lies on the same shape and carries the first on end to end.

  A shape that narrows to a point keeps its point in a JPEG. A whisker's or a brush stroke's last pixels fade into shades between its color and the ground's, and the point came out stopped short and rounded, with its tip left behind as a blob, or twisted where the palette held a second near-black. The taper is now followed through the picture's own pixels to where it runs out, and across the breaks where it dimmed; a last stretch in a second shade of the same ink is folded into it; and where an outline doubles back on itself within a few pixels the fit puts a corner, so the point is sharp instead of a knob. Lossless art is unchanged.

  A scalloped edge keeps its scallops. The smoothing that irons out pixel steps measures how tightly an outline bends over a short and a longer stretch and trusts the gentler reading, so a row of teeth or the wavy edge of a stamp, which bends one way and back within the longer stretch, was flattened. Where an outline swings to one side of its own average, to the other and back within a few pixels, the short reading is used and the waves stay; small features of faces gain the most. Poster's stacked bands are smoothed as before. A small bar is only read as a rectangle or a pill when both its long sides are straight, so a row of teeth is no longer drawn as one.

  A row of teeth is pointed. Where an outline turns sharply one way, the other and back every few pixels, each crest standing 2 px or more off its neighbors (teeth, a saw edge), every crest gets a corner; a wobble a pixel deep does not. And where two colors run out side by side to one point (a fang half white, half gray), each keeps its own side of the fading tip, so neither hooks round the other's end.

  A small shadowed patch wedged between two shapes joins the shape it belongs to. Where a shape dims beside a dark one in a JPEG, a few pixels were named the palette's dark color and left as a dark wedge in the lighter shape's corner; when their average color is clearly nearer a neighbor's than the one they were given, they take the neighbor's.

### Patch Changes

- `--optimize` keeps attributes at their default value, so a 1 px stroke keeps its `stroke-width="1"`. Without it, some cutting software (Leonardo for Siser) drew those lines as outlines.
- Logo, Illustration and Outline art keep a tiny color of their own in flat art, such as purple sprinkles on a donut or a robot's red mouth, instead of drawing it in the color around it. Such a color, down to a quarter of the old floor (0.0125% of the image), is added only after every other color, while the Colors count has room, and only when it has a solid inside and isn't a blend of two colors already picked.

## 0.19.0

### Minor Changes

- Batch tracing from the command line (#405). `npx inlaytrace images/ -o svgs/` traces every image in a folder into a folder of SVGs, on worker threads (`--jobs`, one per core by default, each holding one image at a time). It takes several files, folders and globs (`"art/**/*.png"`); `--recursive` looks in subfolders and keeps the folders under `-o`; SVGs already there are skipped unless `--overwrite`, and SVG inputs are skipped with a reason. `--preset auto` picks a preset for each image. Each file gets a line (size, preset, shapes, time and warnings), then the totals, and `--report report.json` writes the same as JSON. `--optimize` runs svgo, with the app's settings, when it's installed beside inlaytrace. `--quiet` prints only failures. The exit code is 0 when every image traced or was skipped, 1 when one failed (the rest still trace), and with `--strict` also 1 on a warning; usage errors now exit 2, not 1. One image to stdout or to `-o file.svg` works as before. The flags and exit codes are now covered by semver: see [Command line](https://inlaytrace.com/docs/package/command-line/).

  Two new exports. `guessPreset(image)` returns the preset to start an image on: `poster` for a photo, `illustration` for art with many colors that isn't one (a detailed painting, gradient art), `lineart` for ink on paper, otherwise `logo`. `traceWarnings(result, image, preset?)` returns `{ code, message }` reasons to doubt a trace: `many-shapes` (2,000 or more, at 5,000 a megapixel), `large-svg` (100 KB or more, at 2 bytes a pixel) and `photo-flat-preset` (a grainy, shaded photo traced with Logo, Illustration, Outline art or Pixel art). Their limits come from tracing every image the quality scores use with every preset. In `inlaytrace/experimental`, the checks under the guess: `looksLikePhoto`, `looksInky` and `inColor`.

## 0.18.0

### Minor Changes

- The API cleanup before 1.0: the forms deprecated in earlier releases are gone, and each now throws an error that names its replacement instead of being read the old way. `trace(rgba, width, height, options)` and `traceInlay(rgba, width, height, options)`, the 0.3 form, are now `trace({ data: rgba, width, height }, { preset, … })`, with `palette` for colors of your own (the `InlayOptions` type that went with them is no longer exported). The option `layers` is now `shapes: 'layers'` (for `true`) or `shapes: 'cutout'` (for `false`); `wholeBackground: false` is now `shapes: 'tiled'`; and `shapes: true` or `false` is now `exactShapes`, so `shapes` takes only `'cutout'`, `'tiled'` or `'layers'`. `presets.x.layers` is gone: read `presets.x.shapes === 'layers'`. `traceCenterline` is now `traceInlay(image, { preset: 'centerline' })`, and `centerlineToSvg` is `toSvg`, which draws the same stroked paths. The CLI's `--layers` and `--no-layers` are now `--shapes layers` and `--shapes cutout`. Node 22 or newer is now required (it was 20). The building blocks under the tracer moved to a second entry, `inlaytrace/experimental`, which may change in a minor release: the image filters `boostLines`, `smoothShading`, `noiseLevel`, `shadeLevel`, `deblur` and `edgeBlur`; the curve fitter's `fitChain`, `isFlat` and `pointAt` with the types `Cubic` and `FitOptions`; the path data helpers `parsePath`, `serializePath` and `mapPoints` with `Pt`, `PathNode` and `Subpath`; `detectSymmetry` and `detectSymmetryAsync` with their types; and `backgroundsOf` with `BackgroundShape`. Import them from `'inlaytrace/experimental'` instead of `'inlaytrace'`; they work as before. The main entry keeps tracing, the presets, `toSvg`, the palettes, centerline and stickers, and is what the version promise covers. Traces come out exactly as before.

## 0.17.2

### Patch Changes

- In flat-color art (not `poster`, not `pixel`), a blurred edge between two colors is now traced in one of those two colors, not in an unrelated third one from the palette. Small dark marks on skin, such as brows and eyes, no longer come out green or rust when the image is enlarged or soft.

## 0.17.1

### Patch Changes

- Small faces in flat illustrations keep their eyes, brows and mouths, especially when the image is enlarged 2× (`scale: 2`, the app's Fine detail). In Logo, Illustration and Outline art, a small mark is no longer dropped just because hair, a brow or the face's outline lies a pixel or two away. An eye that blurs into in-between colors is now judged as one mark, and it is drawn in the dark color it is a blend of instead of a green or orange from elsewhere in the palette. On the app's pumpkin-patch sample, Illustration at 2× now draws 19 of 19 tracked eyes, brows and mouths, where it drew 10 before, for 2% more shapes. On a card of 224 fine features, Logo keeps 189 / 156 / 148 (PNG / JPEG q72 / q45) where it kept 179 / 144 / 139, and Illustration keeps 191 / 156 / 148 where it kept 187 / 148 / 138. Raising `speckle` still clears dust and small faint text, and photos (Poster) trace as before.

## 0.17.0

### Minor Changes

- Simpler shape options (#163): `shapes: 'cutout' | 'tiled' | 'layers'` says how a color trace's shapes lie on one another, in one option, and `exactShapes` draws circles, rectangles and regular polygons exactly. They replace `layers: true` (now `shapes: 'layers'`), `wholeBackground: false` (now `shapes: 'tiled'`) and `shapes: true` or `false` (now `exactShapes`), which all still work, deprecated, and trace exactly as before, unless you spread `presets.x` into your options: the spread now carries a `shapes` mode, which wins over `layers` and `wholeBackground`, so switch those to `shapes`. `exactShapes` wins over a boolean `shapes`; an unknown mode throws. The CLI takes `--shapes cutout|tiled|layers` (`--layers` still works). One change to read: in `presets`, `shapes` is now the mode (`'cutout'`, or `'layers'` for Poster) and `exactShapes` the old `shapes`; `layers` is still there, deprecated. A browser's `ImageData` is documented and tested as an image as it is (a canvas's `getImageData`), and an image that isn't an object with array-like `data` now throws a clear error instead of tracing garbage or failing deep inside; RGB data without alpha says to call sharp's `ensureAlpha()`.

### Patch Changes

- README: says lines thinner than a pixel are found and drawn at their measured width, and that a color that isn't hex throws.
- Small dots, and the eyes of small faces, are kept at the default `speckle`: a dot that stands out from the color around it now stays from 2 px at `speckle` 8 (it was 4 px). The bar still rises faster than `speckle`, so raising it clears faint small text as before.

## 0.16.0

### Minor Changes

- Bad input now throws a clear error instead of tracing something wrong. A `palette` or `merge` color that isn't hex (`'red'`, `'rgb(…)'`, `'#ffff'`) used to turn into NaN deep in the trace, and now throws "Not a color" with the form to use; the short form `'#fff'` is read as `'#ffffff'`, and upper case is fine. A `width` or `height` that isn't a whole number of at least 1 (`2.5`, `0`, `NaN`) is refused, in the deprecated `trace(rgba, width, height, options)` form too, which now checks the size and colors the way the image form does. A `scale` that isn't a number above 0 (`NaN`, `0`) is refused too; `NaN` used to switch the clean-up off. `sticker` and `stickerSvg` throw when `margin`, `roundOff`, `corners`, `bleed` or `cutOffset` is `NaN` or infinite. Traces of valid input come out as before.
- Small marks that stand out from what is around them are kept: a dot, an eye in a small face, a leaf's vein, a hairline. The clean-up used to judge a small piece by its size and palette color alone, so a face 17 px wide lost its eyes and a line thinner than a pixel, which labels as dashes, was cleaned away dash by dash. Now a piece is kept when the pixels show it clearly off the one color around it (by more than that color's own noise, and further in a JPEG), and it is as long as `speckle` or, a dot, at least a sixteenth of its area; in an image saved without loss a hairline's dashes are joined into one line first. Raising `speckle` still clears dust and small text. On a card of 224 fine features, Illustration keeps 169 / 119 / 118 (PNG / JPEG q72 / q45) where it kept 107 / 84 / 85, Logo 137 / 99 / 99 where it kept 88 / 76 / 76, and Poster 76 / 78 / 57 where it kept 67 / 73 / 56. PerfectVector's benchmark is unchanged (98.83%), and Poster's test photos come out a little closer (9.03 to 9.01) in 0.7% more bytes.

  In flat art (Logo, Illustration, Outline art), `scale` now also grows `speckle` and the clean-up's other sizes, which are in the image's own pixels, while a mark that stands out is still judged at the size it is traced at; and whether an image was saved without loss is judged as before it was enlarged. A picture enlarged 2× before tracing no longer keeps JPEG specks the same picture at its own size clears: on the benchmark at 2×, 35% fewer nodes (3,243 to 2,117 a drawing) and a closer match (98.92% to 99.03%). At 2× the card keeps Logo 166 / 123 / 111 (was 144 / 120 / 113), Illustration 167 / 124 / 120 (was 159 / 130 / 123) and Poster 117 / 105 / 113 (was 113 / 105 / 113). Poster and line art keep their sizes in the pixels traced, and so does an image enlarged more than 2× (in the app, an image under 512 px, enlarged to 1024 px and blurred): grown that far, the sizes cleared marks the blur had left faint.

### Patch Changes

- New export `clearCaches()`: tracing remembers the last smoothed image, shade measure and deblurred image between calls (each a copy of the pixels, about 41 MB at 3200 × 3200) so the app can trace the same image again on each slider change. A long-running server can call it to give that memory back between requests. It never changes what a trace returns. Also a little faster and lighter on memory in the places that walked every pixel's neighbors with a new array each time.
- Neighboring shapes no longer overlap where their fitted edges crossed. Near a junction, or along a thin line, two edges fitted on their own could cross or a corner could spike into the next shape, leaving small slivers covered by two shapes: on photos up to 50 px² in a 640 px trace (75 px² with `wholeBackground: false`), on flat art up to 21 px² (a broken ring, a thin outline in a JPEG). Edges that cross are now fitted again, tighter, just where they cross, and the rest of each edge stays as it was; as a last resort an edge is drawn as its pixel steps there, with its junctions back on their pixel corners. On every test image, in Logo, Illustration and Outline art, the overlap is now 0 px², as far as the check sees (it tests edges half a pixel at a time). Traces take a few more nodes (about 1% on PerfectVector's benchmark, 12% on its wordmark) and about as long as before (1% longer at 640 px, within the noise at 3200 px). `traceAsync` still pauses throughout: the check runs in short steps.
- Faint thin lines survive smoothing. Logo, Illustration and Outline art smooth a noisy image (a JPEG) before picking colors, and that took out lines a pixel or two wide that are close in color to what they lie on, such as a leaf's pale veins. Smoothing now finds those lines first and evens out their noise only along them, so they are traced, while the noise around them is smoothed as before. On a test card of fine detail saved as JPEG, Illustration keeps 130 and 125 of 224 features at quality 72 and 45 (from 119 and 118), and Logo 114 and 101 (from 99 and 99); PerfectVector's benchmark scores the same. `smoothShading` does the same. Images that aren't smoothed (clean PNGs, photos with Poster) trace as before.
- Large traces are faster, and the SVG is byte for byte what it was. A halftone of round dots traces in well under half the time (Logo on 10,000 dots at 1200 px: 14.7 s to 6.0 s), Logo, Illustration and Outline art at 3200 px take 8–23% less time on photos and flat art (Poster 4–18% on photos), and `detectSymmetry` runs about 2.5 times faster on large images.
- Flat art saved as a JPEG no longer leaves a sliver of the image's edge in no shape. Where a color boundary met the image's edge, the step that carries a shape's outline through a thin stroke landing on it could take that meeting point for a stroke's foot and move it off the edge, leaving a transparent wedge there (80 px² along the bottom of a 640 px photo traced with Logo). Points on the image's edge now stay on it.
- The image's corners are always covered. Where a color boundary met the image's edge a pixel or three from a corner, the outline that ran along the edge and round the corner was fitted as a curve, which cut the corner off and left a small transparent wedge there (up to 12 px² on a 640 px photo, mostly in Poster). Outlines along the image's edge are now written straight, through its corners.
- A large shape with a very long outline no longer fails with "Maximum call stack size exceeded". An image of diagonal hatching joined to a stroke that runs off the edge, about 700 px square, could stop Logo, Illustration, Poster and Pixel. A palette of more than 256 colors (`colors: 400` in Pixel, or your own `palette` of 400) is now used in full, where before every color past the 256th was dropped.
- Traces of large photos use less memory. Finding soft shading kept every pixel of every shade it tried as a list of numbers; they are now one typed array, and a band left out of a shade is dropped in place. Peak memory tracing a 3200 × 2133 photo in Node went from 813–913 MB to 474–536 MB with Poster, and from 1,121–1,270 MB to 651–676 MB with Illustration. The smoothing and deblurring remembered for the next trace of the same image are let go as soon as another image is traced, rather than kept alongside it. Pixel art writes each shape's path as it builds it. The SVG is byte for byte what it was.
- Lines thinner than a pixel are found and drawn at their own width. A pixel takes the color that covers most of it, so a hairline or a leaf's vein under a pixel wide covered most of none: it came out in dashes, or not at all, and a line the trace did keep was a whole pixel wide whatever it was drawn at. Now, in Logo and Illustration, the tracer reads the image once more after the clean-up for lines the labels missed: across such a line the pixels differ from the color it lies on by its width times its color's difference, at any angle and wherever it falls on the grid, which gives both. Each one found is a filled shape as wide as measured, on the shape it crosses, sharing one edge with it as every shape does (`wholeBackground: false` cuts a hole of exactly its shape). In a JPEG a line must be a color the palette has; saved without loss, a line in a color of its own (a red hairline) is drawn one pixel wide in the blend that shows. Merging a line's color away removes it, as for any shape. Not with your own `palette`, in Outline art (its lines are strokes), on gradients, or with `scale` over 4 (an image enlarged that far has only its blur between the pixels).

  On the card of 224 fine features Illustration keeps 187 / 149 / 134 (PNG / JPEG q72 / q45) where it kept 169 / 119 / 118, and Logo 160 / 129 / 110 where it kept 137 / 99 / 99: every hairline from 0.5 px up in a PNG (60 of 60, was 46 or 47), and at q72 25 of 30 veins on green where 5 or 6 were. Traced at 2×, Illustration keeps 186 / 155 / 133 (was 167 / 124 / 120) and Logo 185 / 154 / 126 (was 166 / 123 / 111), and from a 400 px image, which the app enlarges 2.56×, Logo keeps 87 / 65 / 62 where it kept 49 / 34 / 33. PerfectVector's benchmark matches as before (98.83%; 99.03% at 2×), with a little more of its thin structure (2 px and under: 65.7% to 66.0%, and on the still life 58.1% to 60.5%) in 1% more nodes. Poster and photos are unchanged. A trace takes about 5% longer, 8% at 2×.
- A shape whose own shade matched a color already in the palette is now fitted from its new color. It used to keep the regions found before it moved, so its edges and its color could disagree.
- `traceAsync` now pauses inside its long stages, not only between them, so an abort lands within a few tens of milliseconds instead of after the stage under way: finding regions alone took 6 to 14 seconds on a 3200 px photo, with no pause in it. On a 3200 × 2133 photo, aborts at points spread through Poster, Illustration and Pixel traces stopped them in 10 to 13 ms as a rule (median), and 216 ms at the most. Its pauses hand the thread back with `setImmediate`, or a message to itself in browsers, rather than `setTimeout`, which browsers slow to 4 ms after a few calls. New export `detectSymmetryAsync(rgba, width, height, { signal, …options })`: `detectSymmetry` with the same pauses and abort signal, since it takes seconds on a large image. The answers are byte for byte what they were.

## 0.15.0

### Minor Changes

- Cut out, a shape is written whole under the shapes painted on it. A thin shape cut out of its host used to show the color beneath along both its anti-aliased edges, so a 1 px vein came out half the color under its leaf. Now each shape is painted on the neighbor it shares the most edge with, and its path runs on under everything painted on it: the background under everything, a leaf under its veins. Edges are still fitted once and shared, the visible shapes still tile, and two paths are either nested or side by side, never partly overlapping. On PerfectVector's benchmark the mean match goes from 98.61% to 98.83% and the still life from 97.72% to 98.51%, with 12% smaller files. `wholeBackground` now means this (it used to make only the background whole); `wholeBackground: false` still cuts every shape out to tile with no overlaps, for a cutter that cuts each piece on its own.

### Patch Changes

- Fine detail on a small picture: the soft edge between an outline and a fill is no longer picked as a color. Enlarged 1.5 times or more (`scale`), a blurred edge is wide enough that some of it looked like a flat fill, so a poster got three extra muddy colors drawn as thousands of slivers along its outlines. Small faces and lettering trace cleaner.
- New export `backgroundsOf(paths, width, height)`: which shapes are a drawing's background, judged by what shows of each, not its written outline. `sticker` now uses it, and leaves out a background only when it shows across the drawing: a filled shape whose part not covered by the opaque shapes painted after it spans at least 95% of the drawing's width and height. It used to go by the shape's written outline, so with shapes written whole under what is painted on them, a sky with the ground painted on it spanned the drawing and was left out, though only its top half showed.

## 0.14.0

### Minor Changes

- Flat art keeps two kinds of detail that were cleaned away: a stripe in a color close to the shape it lies on (a shadow under a pot's rim), and a thin line drawn on a broad shape in a close color (a leaf's vein). A piece of a close color now stays when the image shows it as that color with a clear step at its edge, and a long sliver stays when it lies wholly inside one broad shape. Photos (Poster) trace as before.
- Logo and Illustration pick colors that sit closer together than before, when the image shows each as a separate flat color (a plant's yellow-green leaves beside its stems' green, a lighthouse's two reds). Before, the second of such a pair was drawn in the first's color. A noisy fill or a smooth shade still gets one color.
- Logo, Illustration and Outline: a flat shape whose own shade is clearly off the nearest color the palette picked is now drawn in the color measured inside it, shared by the shapes of that shade, instead of in a commoner color close to it. A dark book cover no longer takes the green of the leaves beside it, nor a shaded petal the orange of a pot. Up to 16 colors are added this way, and only when the image has fewer colors to pick than `colors` allows: a count that holds the palette back adds none, and neither does your own `palette`. Merged colors (`merge`) work on the new colors as on any other. The new `shades` option of `traceInlay` sets how many may be added.
- Flat art saved as a JPEG: a faint thin stroke inside a flat shape is drawn. A leaf vein's far end, or a stem seen through a pot, is thinner than a pixel and comes out as a pale band nearer the shape's color than any other, so it was drawn as part of the shape. It now carries on the vein in the vein's color, or, standing alone, gets the color it measures. Not in looks that draw lines as strokes, and not with your own palette.
- JPEG edges between two colors that are equally bright are now smooth too (a mid-green leaf on a terracotta pot had stepped edges, and a thin stem beside it was a blob).
- Edges between two colors in a JPEG are smoother. A JPEG stores color at half resolution, which leaves a fringe of in-between pixels along an edge (brown where green meets orange). Each of those pixels now goes to the side it matches in brightness, where before a whole piece of fringe went to one side and the edge stepped in and out. Traces of JPEGs come out with fewer nodes (about 3% on PerfectVector's benchmark at the same score). Images saved without loss and photos (Poster) trace as before.
- Flat art saved as a JPEG: where a thin stroke lands on a shape (a stem on a leaf, a rim that ends against one), the shape's outline now carries on as one curve through the meeting point instead of bulging into the stroke or leaving a wedge beside it, and the stroke's edges run straight to it.
- A strip or stroke in a color the palette lacks is now drawn in one color instead of pieces of the two nearest (a saucer's orange rim had a pink end, and a thin branch was a patchwork of two greens).
- Flat art saved as a JPEG is drawn more cleanly where thin shapes meet broad ones: a strip that ends against a shape no longer cuts a one-pixel notch into its edge, a short stem between two leaves is one color instead of two lengths, a short vein on a leaf with long stems is kept, a strip in a color the palette lacks takes the nearer color along its whole length, and a stem that ends on a shape of another color no longer fades into that color when gradients are on.
- Logo and Illustration pick a small fill that is close to a larger one when no shades lie between the two (a still life's brown soil was drawn in its darkest green).
- A thin stroke drawn in a shade between two close colors is now one color from end to end (a vine's stems came out in lengths of two greens, and a thin branch as a patchwork).

### Patch Changes

- Flat art saved as a JPEG: a shape that touches a shape in a close color along a small part of its outline keeps its own color. A pot's dark soil, with leaves in a close green hanging over one end, was drawn in the leaves' green.
- A patch of a fill crossed by faint strokes or closed in by soft edges keeps the fill's color (a terracotta pot gained a solid brown wedge between two stems).
- The smoother JPEG edges now also apply where the two colors differ less in brightness (a dark olive leaf on a terracotta pot kept a notch in its edge).

## 0.13.0

### Minor Changes

- Curves follow their edges more closely with the same number of nodes. After the fit, each node between two curves is nudged across the edge and turned a little, to where both curves sit nearest the outline. On PerfectVector's public benchmark the share of matching pixels goes from 98.44% to 98.56%, with slightly fewer anchors; line art gains most (96.33% to 96.75%). Photos (Poster) trace as before.

## 0.12.0

### Minor Changes

- Points where three or more colors meet are now placed between pixels, where the edges that meet there cross. They used to sit on a pixel corner, which left a small kink at the end of every shared edge. On PerfectVector's public benchmark the share of matching pixels goes from 98.40% to 98.44%. Photos (Poster) and line art trace as before.

## 0.11.0

### Minor Changes

- Edges in a JPEG are now placed between pixels, from the blend of the two colors at the edge, as they already were in a PNG. They used to sit on the pixel grid, up to half a pixel off. On PerfectVector's public benchmark the share of matching pixels goes from 98.02% to 98.22%, for about 4% more nodes, because curves are also fitted more closely to these better-placed points. Photos (Poster) and thin line art trace as before.
- Logo and Illustration no longer drop a color that happens to lie between two colors already picked. An olive leaf between a light green and a dark green one used to be taken for a shade of a gradient and traced in blotches of both. Real gradients still add no extra colors. On PerfectVector's public benchmark the still life goes from 96.52% of pixels matching to 96.96% with fewer nodes, and the whole benchmark from 98.34% to 98.40%.
- Line art's ink is now placed between pixels too, read from how dark each pixel at a stroke's edge is against the paper, and its curves are fitted more closely. Strokes used to sit on the pixel grid, a little too wide or too thin. On PerfectVector's public benchmark the line art goes from 95.36% of pixels matching to 96.33%, for about 28% more nodes on that image, and the whole benchmark from 98.22% to 98.34%. Sticker cut lines are traced the same way. Also fixed: two straight sides whose corner was too slight to find are now joined where they cross, which sharpens some corners in every look.

### Patch Changes

- Tracing is faster, with the same output: about 15% less time across the benchmark images, and up to 1.7x faster on some. Color conversion no longer allocates per pixel, region finding skips a second pass, spur cleanup skips pixels that can't change, and distances use a copy of `Math.hypot` that gives the same bits without the built-in's slow call path. Every preset's SVG is byte-for-byte what it was.

## 0.10.0

### Minor Changes

- A glow or other round fade that has no edge of its own is drawn as a gradient. A fade into a flat color was joined to the whole flat area it fades into, which no gradient can draw, so it stayed in bands. What no gradient drew is now tried again without the flat areas. On our lamp's glow, wrong pixels drop from 8.1% to 4.6% in Logo and from 5.1% to 2.2% in Illustration. Oval fades such as a shadow under an object still come out as bands.
- Logo and Poster draw gradients when the image is shaded. With `gradients` left out, the two looks now measure the image's soft shading and trace shades as gradient fills when there is some, where they used to cut every shade into flat bands (a shaded logo came out 18 to 32% wrong pixels; now about 1 to 3%). Flat art measures as having none and traces exactly as before, `gradients: false` never draws a gradient, and your own `palette` still turns them off. New: `shadeLevel(rgba, width, height)`, the measure it uses, and `shaded` on the result, true when gradients were turned on this way.
- A gradient comes back in one piece more often. Two bands of a shade that met at its rim, or beside lettering, could read as separate shapes, so a shaded pill traced as a flat band, a gradient and another flat band. The bands' boundary is now judged by how many of its points are soft as well as by their average, with the old test as the fallback when no gradient fits the wider group. On our gradient drawings Logo and Illustration find 14 of 17 gradients (were 10) and Poster 11 (was 7), with wrong pixels on a shaded pill down from 1.7% to 0.4%. Flat art traces as before.
- Fewer nodes on smooth curves. After the fitter splits a stretch into cubics, neighboring pieces are joined back wherever one cubic fits both within the same tolerance and quarter-turn limit. Every look draws with 2 to 10% fewer nodes (7% on a public benchmark of noisy JPEGs), and curves stay inside the tolerance you set; a joined curve may use more of it, so thin line art can sit up to the tolerance from the source where it sat closer before.
- Oval fades, such as the shadow under an object, are drawn as one gradient. The radial fit was a circle's, so an oval shadow stayed in bands; it is now fitted as an oval and written as a radial gradient with a `gradientTransform`. On our shadow-and-glow drawing, wrong pixels drop from 4.6% to 2.2% in Logo and from 2.2% to 0.8% in Illustration, with half the nodes. If you draw `gradient` from the result yourself: `Gradient` has a new optional `transform` (`GradientTransform`, SVG's `matrix(a b c d e f)`), set on oval ones, and without it they come out round. `toSvg` writes it for you.
- A shaded shape with something soft lying on it, such as a tile under a ball's shadow, is drawn as one gradient. One band the gradient could not draw used to keep the whole shape in flat bands; that band is now left out and the rest fitted again. On our glossy icon, wrong pixels drop from 12.3% to 3.5% in Logo and from 1.6% to 0.6% in Poster, with far fewer nodes. Looking for gradients is also back to the speed it had before edgeless fades and oval gradients were added: Poster on our test photos had gone from about 1.2 s a trace to 2.1 s, and is at 1.2 s again.
- Noisy images are smoothed by themselves. With `smoothShading` left out, Logo, Illustration and Outline art now measure the image's noise (JPEG artifacts, the grain of generated images) and smooth it away before picking colors, at half the strength of `smoothShading: true`. Flat areas trace as whole shapes with fewer points: on a public benchmark of eight noisy JPEGs, 23% fewer anchor points and slightly closer to the artwork. Clean images trace exactly as before, and `smoothShading: false` never smooths. New: `noiseLevel(rgba, width, height)`, the measure it uses; a `strength` argument for `smoothShading`; and `smoothed` on the result, true when the image was smoothed. The first trace of a noisy image takes about a second longer per megapixel.
- A gradient's stops now sit where the color turns instead of being evenly spaced, so a gradient through several colors (an app icon's yellow to red to purple to blue) is matched closely. On our four-stop test tile the traced shade is 0.5 levels off the art, from 2.7, and Poster draws the tile as one gradient where it used to leave it in 25 bands (1,351 nodes down to 46).
- Round stretches are drawn as true arcs. Where part of an outline follows a circle within the tolerance, and joins the curves either side without a kink, it is now drawn as that arc (one cubic per quarter turn, with exact arc handles) where it was freely fitted cubics that were each slightly off round. Round parts come out round, often with fewer nodes and closer to the source: the sample badge traces with 9% fewer nodes. SVG writers that convert arcs, like the app's export, save them as `A` commands.
- Cut out, the background is written whole. In Logo, Illustration and Outline art, the one shape that holds all the others is now a single outline painted first, without a hole for every shape on it, so each edge against the background is written once. The other shapes are cut out as before and still tile. Files on a plain background have 30 to 45% fewer nodes and look the same. Holes onto transparency stay, and `wholeBackground: false` brings the holes back.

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

- New `sticker(result, options)` and `stickerSvg(result, options)`: a solid backing behind a trace, so it prints and cuts as one sticker. The backing follows the art's outline grown by a margin (holes filled, tight inside corners rounded off so a blade can follow them, then traced into one smooth path), or is the smallest circle, upright oval, square or rectangle round it, with rounded corners if asked. Options give the margin, color and corners, and a cut line with bleed: the backing reaches past the cut so a cut that lands a little off never shows a sliver of the background. A background shape is left out, and a sheet of objects gets a backing each.

## 0.5.0

### Minor Changes

- New `deblur` option (and `--deblur` on the command line) for soft photos, screenshots and enlarged copies of flat-color art. A blurred edge is a ramp, and its middle traced as a band of an in-between color round every shape. `deblur` measures the blur place by place, finds the flat colors the image is made of, and works out the flat shapes that, blurred the same way, look like the image; those are traced instead, their straight edges drawn as true lines and their corners kept. It tells a lens's blur from a resize's, which decides where each edge sits, and takes out a color fringe on the way. Images whose edges measure crisp are left as they are. `traceAsync` reports it as a `'deblur'` stage, pausing after each sweep of its search, so it can be cancelled. On a soft photo of a dump-truck logo the Logo SVG went from 411 KB with a halo round every shape to 71 KB without. Also exported: `deblur(rgba, width, height)` and `edgeBlur(rgba, width, height)`, which measures how soft an image's edges are, in px.
- Exact shapes are chosen by drawing them: a shape near the fit limits is kept only if it covers the region as well as the free fit, and a small regular polygon (a hexagon a few pixels across) is no longer drawn as a circle.
- New `traceAsync(image, { signal, onProgress, …options })`: the same trace as `trace`, but it pauses between stages to report progress, gives the thread time to do other work, and stops when its `AbortSignal` aborts.

### Patch Changes

- Logo and Illustration keep a flat color that sits close to another one, when there's room under the color cap: a truck logo's neutral-gray grille bars and tyre treads, 0.057 from its blue-gray cab in OKLab, used to trace as the cab, smeared with navy. Only flat art gets this (four in five pixels flat), and gradients' in-between shades are left out, so photos and soft shading trace as before. A shade between two close colors (the truck's bumper) now takes one of them for its whole region, instead of blotches of both.
- A barely-there gradient in a background (a near-white vignette) no longer traces as ragged bands of close tints: Logo, Illustration and Outline art join them into one flat shape in their commonest color. Only close colors the image passes between without an edge are joined, so a pale fill on white stays a shape, and your own palette keeps every color. On a dump-truck logo the Logo SVG went from 107 to 63 KB.

## 0.4.0

### Minor Changes

- A command line: `npx inlaytrace logo.png -o logo.svg --preset logo`. PNGs are read with Node's own zlib, so the package still has no dependencies; JPEG, WebP, GIF and TIFF use sharp when it's installed beside it. `--help` lists the flags, which follow the trace options.
- New `grayscale` option for the color presets (not `pixel`): trace in grays only, `colors` of them, each pixel taken as the gray of its own OKLab lightness.
- Presets in the package, and a simpler call: `trace(image, { preset: 'logo' })`. `image` is anything shaped like ImageData (`{ data, width, height }`). The seven presets the app uses (`logo`, `illustration`, `outline`, `lineart`, `centerline`, `poster`, `pixel`) each pick their own palette and carry their own defaults, and any option overrides them. `palette` traces in your own colors, `layers` replaces `stacked`, `invert` traces light ink, and `presets` lists every default. Centerline paths are now `{ d, fill, stroke }` like Outline art's lines (`fill` the color, `stroke` the width). `trace(rgba, width, height, options)`, `traceCenterline` and `centerlineToSvg` still work but are deprecated, and go in 1.0.
- The package entry no longer exports `mergeLabels`, `otsu`, `staircase` or `colorAt`. They were internals, exported for the app's tests and never documented. Everything left is in the API reference and stays through 1.0.

## 0.3.1

### Patch Changes

- New `closeGaps` option: a line broken by a small gap (up to 1.6 times its width, and 5.5 px) is joined before tracing, in line art's ink (`mode: 'binary'`), Outline art's lines (`strokes`) and `centerline`. Dashes and gaps drawn on purpose stay open. Off by default.

## 0.3.0

### Minor Changes

- Painted lines stay through smoothing and clean-up: `boostLines` can mark the pixels it darkens (a `lines` array), `smoothShading` takes a `keep` mask it leaves alone, and the tracer's new `lines` option stops a marked line from being folded into a neighbor as a sliver. A dark outline between two dark areas (trousers against a night background) now keeps them apart.
- New `boostLines(rgba, width, height, radius?)`: darkens faint painted outlines (thin lines darker than both their sides, found with a black-hat filter) before the palette is picked, so a mouth on a shadowed face or a line between two near-equal colors labels apart from them instead of being lost. Short dark marks are left alone as texture.
- New `smoothShading(rgba, width, height)`: an edge-preserving (bilateral) filter for painted art, run before picking the palette. Brush and JPEG noise inside a shadow evens out, so the shadow traces as one shape instead of flecks of its two nearest colors, while the edges between colors stay sharp.

### Patch Changes

- `centerlineToSvg` escapes the drawing's width and height like every other value it writes.
- Faster color labelling: converting colors to OKLab reads linear light from a table instead of a power per channel, which cut a 24-color trace of an 820 × 1162 painted poster from 20 s to 11 s with the same output.
- Gradient fills no longer smear one shape into its neighbor on painted art (a face into the hair or shadow beside it): a gradient must stay within 20 RGB levels of the image, and must draw each of the bands it replaces no worse than that band's own color did.
- Smaller files with Keep painted outlines: with the tracer's `lines` option, the pieces one painted line labels as (a few dark shades along its length) now join each other instead of each staying a shape, and a marked piece too short to part anything folds into its neighbor like any sliver. 9–15% smaller on a painted film poster, with its outlines kept.
- Strokes keep sharp corners sharp (a flag's swallowtail no longer comes out rounded), and in outline art a dot drawn on a line's end (a flagpole's knob) stays a shape instead of being lost under the stroke.

## 0.2.0

### Minor Changes

- `stacked: true` now works for flat art too: shapes come back to front, each whole, with the parts hidden behind other shapes completed (a disc behind a bar traces as a whole disc). Which shape is in front is read from the junctions where two shapes' shared edge ends. Photos (`photo: true`) stack as before.
- Flat outline illustrations (thin colored outlines on white, pale tinted fills) now trace. Speck clean-up folds a speck into its nearest color, and no longer dissolves a thin stroke that lossy compression split into two shades of its ink. `peakPalette` takes a new `width` option: given it, pale tints are found by their flatness (new options `minTint`, `minFlat`), and a color that is only ever an anti-aliased edge is left out. Slivers under 2 px wide fold into a neighbor of nearly the same color. New option `photo` keeps the old clean-up for photos (specks join the color they share the most edge with, no sliver pass), which is what a stacked `quantizePalette` trace wants. Binary and centerline modes take `threshold: 'auto'` (Otsu, falling back to 128 on a page with nothing to split). A thin closed shape (a 3 px letter stem) no longer collapses to a line, and the fitter no longer grows spikes on thin letters. On a new outline fixture, Logo went from 13.0% to 2.1% of pixels wrong; the badge, emblems and photos (with `photo`) score the same.
- New `strokes` option for flat outline art: in palette mode, the colors drawn mostly as thin, long lines are traced down their middle as one stroked path each (`InlayPath.stroke` is the width measured from the ink), with their anti-aliased edges and darker shades joined in, and the shapes either side meet beneath them. Small lettering, short marks and solid shapes stay shapes. `scale` says how far the image was enlarged, so the line widths scale with it. Off by default; output without it is unchanged.

  `toSvg` and `centerlineToSvg` now escape the attribute values they write, so a palette color given with a quote in it can't end its attribute.
- `peakPalette` finds colors spread over several histogram bins (a photo's red lettering, a small decal) instead of stopping at the grays; flat art's palettes are unchanged. New option `minDetail`. Stacked shapes now reach under the neighbors painted after them, so no hairline seam shows where two shapes meet (12% closer on photos, about a third more path data).
- Lines within a degree of horizontal, vertical or 45° are now exactly that, so a square stays square after JPEG and lines either side of a junction line up. `fitChain` takes `snap: false` to keep lines as fitted.

### Patch Changes

- `centerline(rgba, width, height, options)` (and `traceCenterline`, `centerlineToSvg`): single strokes down the middle of the ink, for pen plotters and engraving, with the stroke width measured from the ink or set.
- Add a funding link (Ko-fi) to the package metadata.
- New `gradients` option: soft shading that a palette splits into bands of tints is traced as one shape with a linear or radial gradient (`path.gradient`, written by `toSvg` as `<linearGradient>` / `<radialGradient>`), when the gradient fits much better than a flat color. Off by default.
- Lines about a pixel wide stay in one piece at a slant, instead of breaking into dashes or vanishing.
- Centerline and outline-art strokes run straight through junctions. Thinning bends the skeleton toward each junction, so an X of thick strokes came out pinched at its crossing and a T's stem bent to meet the bar; within a stroke width of a junction the arms are now cut back and drawn straight on to where their own lines meet.
- Small text and dots beside flat art now trace. Thin anti-aliased strokes (1.5 px gray letters) were labelled as the paper, pale edges as a nearby color, and each letter then cleared as a speck. In flat art (not `photo`), a pixel between colors and close to none of them is now read as a mix of the pair that explains it best; one next to only one other color keeps its own; and a speck that stands well apart from every color around it stays from an eighth of the speck area up, so raising `speckle` still clears it. Poster output is unchanged.
- In images with exactly flat colors, such as most PNG exports, edges are placed between pixels from their anti-aliasing instead of on the pixel grid: straight sides land where they really are, and small shapes come out cleaner (2–16% fewer wrong pixels on the PNG fixtures, for the same nodes). Whether an image qualifies is judged from its pixels, so typical JPEG and WebP traces and Poster are unchanged.
- `toSvg` escapes the drawing's width and height like every other value it writes.
- Lines one or two pixels wide keep their width to their ends. Where such a line's outline turned back at its end inside one fitted run (an arm of a T or a Y), its two sides were joined at a point, so each arm tapered to nothing and thin outlines looked broken.

## 0.1.3

### Patch Changes

- New `shapes` option: a closed outline that is a circle, an ellipse, a rectangle, a rounded rectangle or a regular polygon is drawn as that exact shape instead of fitted curves (on the sample badge, 0.70% → 0.54% wrong pixels). Off by default.
- `detectSymmetry(rgba, width, height, options?)` finds the likeliest mirror axes (vertical and horizontal) and rotational orders (2–8 by default) in an image, each scored by the share of the drawing that matches its reflection or turn.

## 0.1.2

### Patch Changes

- Photos: `quantizePalette(rgba, n)` picks a photo's colors by k-means in OKLab (deterministic), and the `stacked` option draws each shape whole, larger shapes first, instead of cutting holes (same picture, less path data, no hairline seams). Also fixes speck merging, which could strand fragments of merged specks as new specks: on photos that left thousands of extra shapes, and a larger `speckle` gave more shapes rather than fewer.

## 0.1.1

### Patch Changes

- The npm page says the package has no dependencies or install scripts, and that releases carry provenance. No code changes.

## 0.1.0

First published release: the tracer the [Inlay app](https://inlaytrace.com/app/)
uses for logos, illustrations, line art and pixel art, built as ESM with type
declarations.

- `trace(rgba, width, height, options)` in `palette` mode (flat color, with
  optional `merge` and `pixels` for pixel art) and `binary` mode (line art).
- `toSvg`, `traceInlay`, `peakPalette`, `exactPalette`, `oklab`, `fitChain`,
  `isFlat`, `pointAt`, `parsePath`, `serializePath` and `mapPoints`.
- `mergeLabels`, `otsu` and `staircase` are exported for the app's tests and
  aren't part of the stable API.
