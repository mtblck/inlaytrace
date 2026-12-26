---
order: 6
---

# Measuring quality

Every change to tracing is measured, not judged by eye. Three tools do it.

## `npm run score`: accuracy against clean art

The built-in sample badge is drawn in code (`apps/app/src/lib/sample.ts`), so its exact
shapes are known. `scripts/score.mjs`:

1. Renders the badge at 640 px and saves it as a JPEG at quality 72, exactly as
   the app's *Try a sample → Simple badge* does.
2. Traces it with each preset through the app's own code (loaded via Vite).
3. Renders each SVG back at **4×** and counts the pixels that differ noticeably
   from the clean art, also rendered at 4×. At 1× a wobbly edge or a rounded
   corner hides inside the anti-aliasing; at 4× it counts.
4. Reports wrong pixels, nodes, paths and size.

Wrong pixels miss two things people notice at once: a pale shape that has gone
(it differs from white by less than the 96 that counts as wrong) and an outline
broken into pieces (a few pixels, however bad it looks). So it also reports:

- **Past 24**: wrong pixels again at a summed difference of 24, which a missing
  pale fill does cross.
- **Regions**: how many of the clean art's flat areas over 16 px (at 1×) come
  out mostly in their own color. Each pixel is labeled with the nearest of the
  fixture's colors; a region is a connected piece of one color, counting only
  pixels well inside it so the anti-aliasing between two colors never makes a
  sliver of a third. A dropped shape counts here whatever its size.
- **Lines**: the number of separate pieces the fixture's line color makes in
  the trace, against the clean art. More means broken lines, fewer means lines
  run together. Line art and Centerline draw in black, which is still nearest
  the line color, so they count too.

Current results:

| Preset | Tracer | Wrong pixels at 4× | Past 24 | Regions | Nodes | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Logo | shared edges, exact shapes | 0.47% | 0.69% | 12/12 | 135 | 3.9 KB |
| Illustration | shared edges, exact shapes, stacked | 0.40% | 0.62% | 12/12 | 151 | 4.5 KB |
| Poster | shared edges, quantized, stacked | 0.74% | 1.41% | 12/12 | 654 | 20.3 KB |

Exact shapes (#37) took Logo from 0.70% / 177 nodes to 0.54% / 181 and
Illustration from 0.59% / 201 to 0.49% / 195: the badge's big disc is now a true circle rather than four fitted
curves. The sun overlaps the mountains, so its outline isn't one closed edge and
stays fitted.

Poster scored 1.13% / 948 nodes / 24.4 KB here when VTracer traced it. It
still takes four times Logo's nodes, because it's the wrong preset for a
badge: a quantized palette spends colors on the anti-aliased edges that
Logo's histogram peaks ignore. (It was 3.19%, 9/12 regions and 1280 nodes
until specks stopped joining a far color over a near one and blotched close
clusters were settled into one; see the design notes, "Poster's outlines came
out jagged".) Poster is judged on photos, below.

Then two symmetric marks drawn for the test (`scripts/fixtures/emblem.svg`, a
mirror-symmetric shield, and `pinwheel.svg`, five-fold with no mirror axis) go
through the same JPEG round trip, are traced with Logo, and are scored again
after the Mirror tool enforces whatever `detectSymmetry` found. *Asymmetry* is
the share of the drawing that differs from its own reflection (or turn):

| Mark | Detected | | Wrong pixels at 4× | Asymmetry | Nodes | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Emblem | vertical axis at 320 (100%) | traced | 0.18% | 0.25% | 72 | 2.4 KB |
| | | mirrored | 0.16% | 0.00% | 81 | 2.7 KB |
| Pinwheel | turn of order 5 at (320, 320) (97.6%) | traced | 0.27% | 1.63% | 68 | 2.6 KB |
| | | turned | 0.31% | 0.00% | 107 | 3.9 KB |

The next-best candidate scores 70% and 35%, far below the 95% bar. Enforcing
symmetry copies the kept part's error along with its shape, so accuracy barely
moves either way; the turn costs nodes where the copies meet the cut-out
background. Detection takes about 0.3 s at 640 px.

Last, a pen drawing (`scripts/fixtures/strokes.svg`: six strokes 3 units wide
on a 200-unit drawing, so 9.6 px at 640 px) traced with Centerline and, for
comparison, Line art:

| Preset | Wrong pixels at 4× | Lines | Strokes | Nodes | Size | Stroke width |
| --- | --- | --- | --- | --- | --- | --- |
| Centerline | 0.90% | 5/5 | 6 | 38 | 1.3 KB | 9.7 px (measured) |
| Line art | 0.38% | 5/5 | (outlines) | 85 | 2.6 KB | |

Centerline finds one stroke per drawn stroke and the width to within about 1%
(both now split ink from paper by the drawing's own Otsu threshold, Auto, which
cost a little here against the old fixed 128: 0.83% and 0.36%). It's
less exact than outlines because a skeleton cuts the inside of a sharp corner
and stops short of a round end, which is what a plotter's pen fills back in.

Then a flat outline illustration (`scripts/fixtures/outline.svg`: mid-blue
outlines 1 unit wide, so 3.2 px, on white, shapes filled with pale tints of the
same blue). A pale fill is under 96 from white, so a missing one would hide in
the badge's measure; here a pixel is wrong past 24:

| Preset | Wrong pixels at 4× | Regions | Lines | Nodes | Paths | Size |
| --- | --- | --- | --- | --- | --- | --- |
| Logo | 2.02% | 20/20 | 7/7 | 330 | 20 | 9.7 KB |
| Illustration | 2.03% | 20/20 | 7/7 | 216 | 21 | 6.3 KB |
| Outline art | 2.07% | 20/20 | 7/7 | 195 | 15 | 5.9 KB |
| Line art | 13.36% | 13/20 | 6/7 | 128 | 6 | 3.7 KB |
| Poster | 1.84% | 20/20 | 12/7 | 964 | 80 | 27.7 KB |

Before the outline fixes Logo and Illustration were 13.0% wrong here: the
fills weren't in the palette and the outlines dissolved into the paper. Line
art draws only the ink, so the fills count against it, and so do the regions
it leaves white. Poster loses one region and breaks lines into 10 pieces for 7 drawn:
at 3.2 px wide no pixel of a line is its ink after JPEG, and a stretch that comes
out in a lighter blue counts as a break (Outline art is the preset for these).

Then the same outlines meeting (`scripts/fixtures/junctions.svg`: a T, a Y, an
X, a box with a cross, a box drawn with a gap, and three dashes, 8 pieces as
drawn), where *Lines* shows whether junctions stay joined and drawn gaps stay
open:

| Preset | Wrong pixels at 4× | Regions | Lines | Nodes | Size |
| --- | --- | --- | --- | --- | --- |
| Illustration | 2.90% | 13/13 | 8/8 | 96 | 2.1 KB |
| Outline art | 2.95% | 13/13 | 8/8 | 54 | 1.0 KB |
| Line art | 3.11% | 13/13 | 8/8 | 113 | 2.0 KB |
| Centerline | 3.29% | 13/13 | 8/8 | 41 | 0.8 KB |

The same drawing with lines 0.7 units wide (`junctions-thin.svg`, 2.2 px at
640 px, under the 2.5 px Outline art draws as strokes):

| Preset | Wrong pixels at 4× | Regions | Lines | Nodes | Size |
| --- | --- | --- | --- | --- | --- |
| Logo | 2.05% | 13/13 | 8/8 | 168 | 3.0 KB |
| Illustration | 2.05% | 13/13 | 8/8 | 86 | 1.8 KB |
| Line art | 2.04% | 13/13 | 8/8 | 94 | 1.9 KB |
| Centerline | 2.15% | 13/13 | 8/8 | 36 | 0.7 KB |

Before #145 every outline preset made 11 pieces of these 8 (2.25% wrong):
each arm of the T and the Y tapered to a point, so the lines looked broken.

And with lines 2.5 units wide (`junctions-thick.svg`, 8 px), where thinning bends
the skeleton toward each junction:

| Preset | Wrong pixels at 4× | Regions | Lines | Nodes | Size |
| --- | --- | --- | --- | --- | --- |
| Line art | 6.30% | 13/13 | 8/8 | 93 | 2.2 KB |
| Centerline | 6.75% | 13/13 | 8/8 | 43 | 0.9 KB |

Before junctions were refitted (#148) Centerline drew the X pinched, for 55
nodes; wrong pixels barely move (6.77%) because a skeleton also stops short of
every end, which costs far more.

And with lines 0.35 units wide (`junctions-hair.svg`, 1.1 px), so thin that no
pixel is wholly ink and a slanted line is a staircase of pixels touching only at
their corners:

| Preset | Wrong pixels at 4× | Regions | Lines | Nodes | Size |
| --- | --- | --- | --- | --- | --- |
| Logo | 1.51% | 13/13 | 8/8 | 176 | 3.3 KB |
| Illustration | 1.49% | 13/13 | 8/8 | 188 | 3.7 KB |
| Line art | 1.58% | 13/13 | 8/8 | 90 | 1.8 KB |
| Centerline | 1.74% | 13/13 | 8/8 | 37 | 0.7 KB |

Before diagonal steps were joined (#145) the slanted lines fell apart: 25 pieces
with Logo (for 1126 nodes), 16 with Line art, 10 with Illustration and
Centerline, and Illustration lost two of the regions.

And flat shapes partly behind others (`scripts/fixtures/overlap.svg`: a pale
moon and a disc behind a bar, a crescent, and an L-shaped sliver 1.5 units wide).
*Whole* counts the drawing's shapes the trace draws whole, hidden parts
included: a path of the shape's color matching all of it (over 0.95 of the
union, at 1×):

| Preset | Wrong pixels at 4× | Regions | Whole | Nodes | Size |
| --- | --- | --- | --- | --- | --- |
| Logo (cut out) | 0.18% | 8/8 | 3/8 | 86 | 2.1 KB |
| Logo, stacked | 0.18% | 8/8 | 8/8 | 52 | 1.5 KB |
| Illustration (stacked) | 0.18% | 8/8 | 8/8 | 53 | 1.5 KB |
| Illustration, cut out | 0.18% | 8/8 | 3/8 | 88 | 2.2 KB |
| Poster | 0.66% | 8/8 | 2/8 | 198 | 5.0 KB |

Cut out, only the three shapes nothing covers are whole. Stacked flat art
(#146) completes the moon, the disc, the crescent's disc, the square under the
other square and the paper behind everything, and the drawing looks the same.
Illustration and Outline art stack by default; Logo stays cut out. Stacking also
drops the holes in the paper and in shapes that hold others, which is why it
uses about half the nodes on the junction fixtures.

And soft shading (`scripts/fixtures/shaded.svg`: a sky and a hill shaded by
linear gradients, a ball by a radial one, and a flat house). Flat fills band
each shade into tints, each off by more than 24 across much of its width;
with `gradients` (#150, on for stacked Illustration and Outline art) each
shade is one shape with a gradient again:

| Preset | Wrong pixels at 4× | Regions | Nodes | Paths | Size |
| --- | --- | --- | --- | --- | --- |
| Logo | 32.84% | 6/8 | 222 | 13 | 6.6 KB |
| Illustration (stacked, gradients) | 0.19% | 8/8 | 61 | 6 | 2.2 KB |
| Illustration, cut out (flat) | 32.50% | 7/8 | 414 | 20 | 12.7 KB |
| Poster | 0.82% | 8/8 | 1512 | 37 | 49.0 KB |
| Poster, gradients | 0.76% | 8/8 | 93 | 7 | 3.7 KB |

Every drawing above arrives as JPEG. The badge and three fixtures saved as PNG
instead, the way most logos arrive, show what edges placed between pixels
(#147) gain when the anti-aliasing isn't masked by compression noise:

| Drawing | Preset | Wrong pixels at 4× | Nodes | Size | Before #147 |
| --- | --- | --- | --- | --- | --- |
| Badge | Logo | 0.48% | 162 | 4.8 KB | 0.51%, 162 nodes |
| Badge | Illustration | 0.45% | 176 | 5.5 KB | 0.50%, 173 nodes |
| Emblem | Logo | 0.28% | 59 | 2.0 KB | 0.32%, 61 nodes |
| Emblem | Illustration | 0.25% | 39 | 1.3 KB | 0.26%, 42 nodes |
| Outline | Logo | 0.43% | 310 | 8.7 KB | 0.44%, 311 nodes |
| Outline | Illustration | 0.39% | 163 | 4.9 KB | 0.44%, 163 nodes |
| Overlap | Logo | 0.17% | 78 | 1.9 KB | 0.20%, 78 nodes |
| Overlap | Illustration | 0.16% | 49 | 1.4 KB | 0.19%, 50 nodes |

The badge and fixtures count wrong pixels past 96 and 24 as above. The JPEG
results are unchanged, by design: there the edges stay on the pixel grid.

Run it before shipping any change to the tracer, the fitter or a preset.

## `npm run score:photos`: Poster on photos

Photos have no clean source art, so the reference is the photo itself. Three
photos in `scripts/fixtures/photos/` (CC0 and public domain, from
scikit-image's sample data) are traced by Poster as the app runs it, and by
VTracer as Poster ran it before; each SVG is rendered back at 1× and compared
with the photo, as the mean per-channel difference (0–255).

| Average of 3 photos | Mean error | Paths | Nodes | Size | Time |
| --- | --- | --- | --- | --- | --- |
| VTracer 1.0.0 (Poster's old settings) | 14.65 | 502 | 8,918 | 206.6 KB | 490 ms |
| Inlay (Poster now) | 9.01 | 241 | 5,993 | 186.1 KB | 1,060 ms |

Inlay is closer on every photo (15.04 → 9.53 on the cat, 14.04 → 10.60 on the
coffee cup, 14.88 → 6.90 on the rocket), with under half the paths, in a file
10% smaller on average (smaller on the cat and the coffee cup, larger on the
rocket); it takes about twice as long (times waver from run to run). `VARIANTS=more,noise` adds the configurations tried
along the way (more colors, smaller specks, a looser tolerance, a slight blur
before tracing).

**The landing page's figures** come from `npm run site:assets`, which runs the
same measurement on the same badge, for Inlay (the Logo preset) and for VTracer
with the settings the Logo preset used before Inlay, and at the closest of 80
settings. Nodes are counted the same
way (path commands). Re-run it after a tracer change and commit
`apps/site/src/data/sample.json`. VTracer 1.0.0 comes out at 0.94%
and 269 nodes, or 0.58% and 2,415 at its closest; the 0.86% and 259 in the Inlay history were measured when it was
still the Logo tracer.

**JPEG noise matters.** Different browsers encode the sample's JPEG
differently. Two flaws Matt saw (a bump at a snow cap's tip, hooked stroke
ends) didn't show in our browser until the sample was traced at JPEG qualities
from 0.6 to 0.92. Sweeping quality is now part of checking a fitter change.

## `npm run score:shapes`: small shapes

Eleven shapes, from dots and squares to stars and plus signs, 6 to 40 px across,
each at four places between the pixels, traced from a PNG and from JPEGs at
quality 90 and 72. The number is how far the traced edge is from the true one on
average, in pixels. A tenth is hard to see; half a pixel is a star with no points.
`--scale 2` enlarges the drawing first, as Fine detail does, and `--scale 4` as the
app does a small image (both need Chromium: `CHROME_PATH`).

## `npm run score:detail`: fine detail

`score` and `score:bench` barely move when fine detail is lost: thin structures
are under 2% of a drawing's pixels, so a face can lose its eyes with no change
in the number. This measures detail directly, in four parts, for any tracer, fitter
or preset change (run it beside `score`, before and after):

**Thin match on PerfectVector's benchmark.** The benchmark's own pixel match
(every channel within 32 of the clean artwork), counted over the pixels of
structures 4 px wide or less, and 2 px or less, in the clean artwork, beside
the match over every pixel. A pixel is thin when, in any channel, closing or
opening the clean art with a square of radius 2 (or 1) changes it by more than
32 levels: a line or a gap too narrow to survive the filter. Each image gets
the look `score:bench` gives it; PerfectVector's SVG is counted the same way.

| Mean of 8 (all / ≤4 px / ≤2 px) | Inlay | PerfectVector |
| --- | --- | --- |
| Match % | 98.61 / 69.8 / 62.8 | 99.13 / 78.8 / 70.3 |
| Still life | 97.72 / 71.4 / 53.3 | 98.24 / 82.7 / 72.1 |

**The feature card.** A generated 800 × 800 image (no fixtures: an SVG built in
`scripts/lib/detail-card.mjs`) of 224 fine features: hairlines 0.5 to 3 px wide
at five angles (ink on paper, light on green), lines in a color used nowhere
else and in one that also has a block, dots from 1 to 6 px, gaps 0.5 to 3 px
wide, a leaf with its veins on a pot, faces 10 to 48 px wide with 1 px
outlines, eyes, brows and a mouth, and text from 5 to 16 px (Roboto, unwrapped
from the app's own font files, so it is the same on every machine). It is
traced as PNG and as JPEG q72 and q45, by Logo, Illustration and Poster. Each
feature is **kept** or **lost**: in the traced picture at 4×, the pixels nearer
its color than its background's (within 3 px of it) hit at least half of the
feature alone and spill by no more than its own area, and a line also covers
at least 80% of its centerline in one piece. These cut-offs were tuned once and
are fixed so runs compare.

The tables give the features kept per group, and for each one lost, the stage
where it was lost: `input` (the pixels as given, before any tracing: a 0.5 px
line is already a faint smear), `smoothed`, `label` (palette and labelling),
`settle` (the passes that settle close colors), `despur`, `specks`
(`mergeSpecks`), `slivers` (`mergeSlivers`), or `fit` (fitting and shapes). The
stage is the one after the last where the feature was still kept. It is read
through an internal hook in the tracer (`packages/inlay/src/stages.ts`, not in
the package's API, and it changes no output).

**Faces.** Five generated sheets (`scripts/lib/faces.mjs`), one per skin from
light to deep, each with four backgrounds (paper, navy, a saturated green,
and a mid-tone near the skin) and in each two rows of faces 10, 14, 18, 26 and
38 px wide: outlined, and with hair instead. Eyes are 1 to 3 px; on the 14 and
26 px faces they touch the outline's inside or the fringe (those with hair
then have no brows). Brows are 0.9 to 1.6 px, mouths 0.9 to 1.8 px, all in one
dark ink: 920 features, traced as PNG and as JPEG q72 and q45 by Logo,
Illustration and Outline art. Each is kept or lost as on the card (its ink
against the skin it sits on), and a kept one is also judged for its **color**:
right when the color most of its traced pixels take (of those nearer its ink
than the skin) is within 0.1 of the ink in OKLab, wrong when it came out in a
third color, such as the hair's brown or a green a blend of the ink and the skin
landed on. Two picks of one dark differ by a few hundredths; a blend on a green
is 0.15 or more away. The tables give kept / right by kind (eye, eye at the
outline, eye at the hair, brow, mouth), size, skin, background and variant,
where features were first lost, and the commonest wrong colors.

**Marks on the samples.** The eyes, brows, noses and mouths of the small faces
in the app's own sample images, placed by hand
(`scripts/fixtures/face-marks.json`): the pumpkin poster's five hay-wagon
riders (faces about 17 px wide), its tractor driver, cider-stand man (14 px)
and family, and the night window's reader and teddy bear, 58 marks. Each is a
box in the image's pixels with its face's skin and ink; the mark is the pixels
of the box nearer the ink than the skin, judged kept and right in color as
above, at 1× and 2× (Fine detail) by Logo, Illustration and Outline art. The
WebP is decoded and enlarged by Chromium, as the app does it, so this part
needs `CHROME_PATH`; it takes about 4 minutes, most of it the 2× traces.

```
npm run score:detail                                  bench, card and faces, every preset and input (about 70 s)
npm run score:detail -- --part card --preset logo --input q45
npm run score:detail -- --part faces --preset logo    the face sheets, one preset (about 3 s an input)
npm run score:detail -- --part marks                  the samples' marks at 1x and 2x (Chromium: CHROME_PATH)
npm run score:detail -- --part marks --scale 1        the marks at one scale
npm run score:detail -- --set deblur=true,keepOutlines=true   options over the preset's, for faces and marks
npm run score:detail -- --preset outline --look outline  the card in Outline art, and every benchmark image in one look
npm run score:detail -- --only still-life,fox-mascot  some benchmark images
npm run score:detail -- --scale 2                     trace at 2x, as Fine detail does (Chromium: CHROME_PATH)
npm run score:detail -- --small 128                   shrink to 128 px, then enlarge as the app does an image under 512 px
npm run score:detail -- --json out.json               every number, per feature, for comparing runs
npm run score:detail -- --save-card /tmp/card         write the card (SVG, PNG, JPEG q72 and q45) and the face sheets to look at
```

The numbers are the same on every run; only the trace times vary. Kept, of
224, at 1× (PNG / q72 / q45): Logo 189 / 156 / 148, Illustration 191 / 156 / 148,
Poster 78 / 78 / 57. Faces kept / right color, of 920, at 1×: Logo 440 / 426,
399 / 351, 364 / 264; Illustration 466 / 451, 431 / 367, 395 / 279; Outline
art 466 / 451, 401 / 339, 375 / 265. The pumpkin's 52 marks, kept / right, at
1× and 2×: Logo 45 / 45 and 48 / 48, Illustration 45 / 45 and 44 / 41,
Outline art 43 / 43 and 42 / 39 (the design notes, "A wider face test", have
the rest). It can't see gradients or detail the card and the sheets don't draw.

## `npm test`: properties that must hold

Unit tests (Vitest) pin what the output must be, not just that it runs:

- Shapes tile the image: their areas add up to the whole within 0.2%.
- A slanted straight edge is one line, shared exactly by both neighbors.
- A stroke with round ends stays within 0.75 px of its true outline; one with
  square ends keeps exactly four corners.
- A circle is four curves within 0.5 px; an acute peak at a junction is one
  point.
- On a real JPEG crop of the sample (`packages/inlay/src/fixtures/sample-caps.ts`), no
  two consecutive nodes are closer than 3 px.
- Every preset runs through the real engine; mirror and turn output is
  symmetric, and a background outside the turn keeps its corners; symmetry
  detection finds an off-center axis, a five-fold turn, and nothing in a
  lopsided drawing; path
  data round-trips without drift; undo/redo and color edits behave.

## `npm run score:heldout`: images nobody tunes on

The scores above use images the tracer's rules were tuned on, so a better number
there doesn't show that a rule helps a picture it hasn't seen. This one traces
45 others, in `scripts/fixtures/heldout/`: 11 logos and 15 drawings (CC0, from
Openclipart; 7 as PNG, 19 as JPEG quality 45 to 85) and 19 photographed posters
and prints (public domain, from the Art Institute of Chicago).

**They are never tuned on.** No rule, constant or preset is chosen by looking at
one of them. When a change scores better on the images it was made for and worse
here, it was fitted to those images, and the change is what to rethink.

Each image is traced once, in the look a person would pick for it, set down in
`images.json` before the first run. It reports the match (pixels within 32 of
255 levels in every channel, as `score:bench` counts it), anchor points, size
and time. Drawn images are compared with their clean artwork. Posters and prints
have none, so they are compared with the photograph itself, paper grain and all,
and their match is lower for it: compare it between two versions of the tracer,
not with a drawing's. A print traced as Line art has no paper color, so it is
compared ink for ink.

| December 25, 2026 | Match | Nodes | Size | Time |
| --- | --- | --- | --- | --- |
| 11 logos | 98.71% | 4,017 | 125 KB | 11.6 s |
| 15 drawings | 96.26% | 38,354 | 1,318 KB | 31.4 s |
| 7 posters | 87.78% | 46,601 | 1,453 KB | 4.3 s |
| 12 prints | 88.61% | 84,958 | 2,713 KB | 8.2 s |
| All 45 | 93.50% | 173,930 | 5,610 KB | 55.4 s |

`--json before.json` keeps a run's numbers and `--against before.json` shows what
a change did to each image. `--jobs 4` is quicker, but its times can't be
compared.

## `scripts/quality-check.mjs`: no worse than before

`node scripts/quality-check.mjs <base repo> <head repo>` scores two checkouts
with `score:heldout` and `score:detail`'s card and face sheets, and compares
them. CI runs it (`.github/workflows/quality.yml`) on every pull request that
touches the tracer, against the branch it merges into, with the same scripts on
both sides. It fails when the held-out images match over 0.03 points less on
average, any one of them over 0.5 points less, more than 10 fine details are
lost (or lose their right color), or there are over 3% more nodes. A drop worth
its result is accepted with the `quality-ok` label and a reason in the pull
request. It doesn't replace looking at the pictures: a score can rise while one
gets worse.

## `scripts/speed-check.mjs`: no slower than before

`node scripts/speed-check.mjs <base dist> <head dist>` traces six images with
two builds of the package, turn about, and compares each image's fastest time
and its SVG. CI runs it (`.github/workflows/speed.yml`) on every pull request
that touches the tracer, against the branch it merges into, on one runner. It
fails when the six together take over 10% longer, or any one of them over 25%.
A slowdown worth its result is accepted with the `slower-ok` label and a
reason in the pull request.

## `npm run verify`: the real app in a real browser

`scripts/verify.mjs` drives the built app in Chromium with the production
security headers, on the sample and optionally on an image of your own
(`FIXTURE=path`). It fails on any console error or CSP violation, and checks:
tracing and presets, color replace and remove, the background, export and the
layers zip, the compare views and zoom (including that a pinch keeps the point
under the cursor in place), overlays, node selection and drag, undo/redo,
mirror symmetry measured on the exported SVG, detected symmetry (a five-fold
mark set up as a turn and repeated; a shield's axis found and restored with
*Use this axis*), and the discard prompts. It runs
in CI on every pull request.

`npm run verify:browsers` (`scripts/verify-browsers.mjs`) is the short run in
Safari's and Firefox's engines: open a JPEG, trace, delete a shape and undo,
download the SVG and a PNG, reload, then the same on a phone's screen. CI runs
it on every pull request too. It needs
`npx playwright install webkit firefox` first.
