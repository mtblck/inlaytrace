---
order: 50
---

# Design notes

Why the non-obvious choices were made, what broke before, and the measurements
behind them. Newest thinking is in the relevant docs; this is the record.

**The tracers are classical, not a model.** The research in
[research](research.md) found that no downloadable AI model
beats a good classical tracer at the tracing itself: VTracer matches or beats
every learned model on icons and clearly beats them on illustrations, at a
fraction of a second instead of 10–80 seconds on a GPU. AI belongs *around* the
tracer (background removal, upscaling), which is the next phase.

**VTracer was vendored with a rewritten loader, until #53.** The official
`@visioncortex/vtracer` package is a `wasm-pack --target nodejs` build: the wasm
is portable, but the glue reads it with `fs.readFileSync`, so it cannot load in
a browser. The community browser build wraps the older 0.8 engine and misses
1.0's palette and simplification options, so a script rewrote the glue to ESM
with an async `init(url)`, asserting every substitution matched. Once Inlay
took Poster too, the app stopped shipping VTracer; it's now a benchmark only,
loaded in Node as published (`scripts/vtracer.mjs`).

**Flat art traces each edge once.** VTracer traces every color region on
its own and smooths the pixel outline into curves without knowing where the
corners are. On the sample badge that turned the straight mountain slopes into
slow S-bends and the snow-cap peaks into rounded bumps with two nodes a pixel
apart, and none of its settings gave straight lines *and* sharp corners.
Fitting each traced shape separately fixed the lines but opened hairline gaps,
because cut-out shapes trace every shared edge twice and the two copies were
fitted a fraction of a pixel apart. So Logo, Illustration and Line art now use
a tracer of our own, **Inlay** (`packages/inlay/src/inlay.ts`), named for inlaid wood,
where every piece is cut to fit its neighbors:

1. Label every pixel with a palette color (the histogram peaks below). A pixel
   between two colors (anti-aliasing) takes the nearest color *among its
   neighbors*, so a red/blue edge never grows a purple sliver.
2. Merge specks into their surroundings.
3. Walk the cracks between differently labeled pixels. Where three regions
   meet is a junction; each boundary between junctions is one chain, with one
   region either side.
4. Fit each chain once (`packages/inlay/src/fit.ts`): find corners (two straight sides,
   fitted a few pixels out, that meet near the outline; a round end's sides run
   parallel, so it stays a curve), then a straight line wherever one fits
   within 1.5× tolerance, otherwise straight stretches as lines and the rest as
   least-squares Béziers (Schneider) with matching tangents. The line test sees
   a plain moving average, which removes JPEG's 16 px color-block ripple;
   curves see an average whose window shrinks with local curvature, so small
   dots keep their size.
5. Build each region from its chains. Neighbors share the same fitted edge
   exactly: no gaps, never partly overlapping. Each shape is written whole under the shapes
   painted on it, so no edge shows what lies beneath, which is what vinyl and
   screens want; `shapes: 'tiled'` (Tiled; `wholeBackground: false` until 0.18) cuts every shape out to tile
   with no overlaps, for pieces cut separately.

Scored with `npm run score` (rendered back at 4× against the clean art, where
wobble and rounded corners count):

| Sample badge | Wrong pixels at 4× | Nodes | Size |
| --- | --- | --- | --- |
| VTracer, previous Logo settings | 0.86% | 259 | 7.3 KB |
| Shared edges, fitted per chain | 0.74% | 167 | 5.0 KB |
| + corners by their sides, round ends, lines inside curves | 0.70% | 177 | 5.4 KB |
| + exact shapes (#37) | 0.54% | 175 | 5.4 KB |

(Re-measured later for the landing page, VTracer comes out at 0.85% and 271
nodes; see [measuring quality](how-it-works/measuring-quality.md).)

Straight edges are single segments and the peaks are single sharp corners.

The third row came from Matt's testing on a different browser, whose JPEG
encoder left different noise: a bump at a snow cap's tip and hooked ends on the
sample's arc. Sweeping JPEG quality reproduced both, and the fixes were about
telling shapes apart rather than tuning numbers. A corner is now two straight
sides meeting near the outline (a stroke's 4 px round end has sides that run
parallel, so it stays a curve); smoothing follows local curvature, measured at
two scales so JPEG noise can't fake a tight bend; runs that mix straight and
curved parts get lines for the straight stretches and curves joined smoothly
between them; and a curve turns at most about 90°, so a circle is four curves.
The extra nodes are those round ends and circles. On
a 2048 px image Inlay took 1.3 s where VTracer took 17.5 s (one run each, by
hand). That comparison no longer holds: measured again in December 2026
([#433](https://github.com/mtblck/inlaytrace/issues/433)), in Node on 4 cores
with the median of three runs, inlaytrace 0.20.1's Logo preset took 2.3 s on
the lossless badge and 9.7 s on its quality 80 JPEG, against 1.1 s and 1.5 s
for VTracer 1.0.0. The pixel art timing below has narrowed too, to 0.12 s
against 0.17 s on another 1024 px sprite.

**Pixel art moved to Inlay too.** Pixel art wants its exact staircase, which
Inlay already walks before it fits anything, so a pixel mode skips the
clean-up and the fitting and joins straight runs. Its palette is the image's
exact colors, because histogram peaks drop a one-pixel eye for being rare and
fold close shades together. On a 16 px test sprite Inlay draws every pixel
exactly and VTracer misses 4 (`apps/app/src/engine/pixel.test.ts`); Inlay uses 14% fewer nodes, about the same bytes, and on a 1024 px
sprite is 4× faster (0.2 s against 0.85 s). That left Poster on VTracer, since
photos have no flat regions or histogram peaks and cut-out shapes cost size
there, until [#53](https://github.com/mtblck/inlaytrace/issues/53) (below).

**Tuning the presets.** Each candidate setting was scored by tracing, rendering
the SVG back in Chromium, and measuring the error against the *clean source
art*, not the JPEG. On the built-in sample badge (5 colors, JPEG at q72):

| Change | Wrong pixels | Paths | Size |
| --- | --- | --- | --- |
| Color cap 6 (first attempt) | 8.75% | 346 | 68 KB |
| Cap 8 | 1.39% | 373 | 70 KB |
| + `layerDifference: 32`, speckle 8 | 1.50% | 45 | 13 KB |
| + cut-out shapes | 0.95% | 15 | 7 KB |
| + palette from histogram peaks | 0.93% (mean error 3.28 → 1.47) | 14 | 4.3 KB |

Two of those were surprises worth remembering:

- *A cap equal to the number of colors is too low.* Anti-aliased edge shades
  take quantizer slots, so with a cap of 6 on a 5-color badge the red
  mountain and green hill merged into one brown. The color hint in the UI says
  to raise the cap if that happens.
- *VTracer's quantizer drifts flat colors towards their neighbors.* The gold
  sun came out pale peach, plainly visible in the Difference view. Flat art's
  real colors are sharp peaks in the histogram, with anti-aliasing a thin
  spread between them, so `packages/inlay/src/palette.ts` takes the peaks (5-bit bins,
  most frequent first, accepted only if perceptually distinct in OKLab) and
  passed them to VTracer as a fixed palette (Inlay uses them the same way now). That recovered the source colors
  almost exactly, and on a real illustration cut mean error from 11.1 to 4.3.
  On a photo it made things worse (9.9 → 15.3), since photos have no peaks, so
  Poster kept VTracer's quantizer; it now uses Inlay's own (`quantizePalette`).

`layerDifference` and cut-out shapes follow the same pattern: big wins on flat
art, costs on photos, so they are per-preset rather than global.

**Small images.** A 146×156 logo has eye slits and teeth 2–3 px wide, and
VTracer faithfully traces their pixel steps, so the result came out wobbly with
the anti-aliasing as an extra gray ink. Sources under 512 px are now upscaled to
1024 px with smoothing and a blur of half the scale factor before tracing; the
same logo then traced to clean curves with every detail intact. Mid-size images
are left alone: the 640 px sample was already at 0.93% wrong pixels natively.

**Light ink on dark.** Line art always traces the dark side, so a
white logo on black came out as the background with holes. Line art can now
invert first ("Light on dark"), and starts that way when the image's border is
dark. On a white-on-black logo that is the whole job in one step: background gone,
white shapes as black paths, 6.5 KB. Line art also defaults to one threshold
for the whole image (a fixed 128 then, the image's own Otsu split since
"Outline illustrations" below); adaptive thresholding closed the thin gaps
between the logo's shapes, so it stays as an option ("Uneven light") for
photos of paper.

**Outline illustrations.** An error-page illustration (a sinking ship: 3 px
mid-blue outlines on white, the ship and moon filled with pale blues, saved as
lossy WebP) traced as almost nothing. Six separate causes, each now fixed:

- *Speck clean-up dissolved the strokes.* Lossy compression smears a thin
  stroke into two shades of its ink (0.08 apart in OKLab, so both made the
  palette), and each fragment was a speck. A speck joined the label it shared
  most edge with, which for a piece of a 3 px stroke is the paper; and a speck
  whose neighbor had just joined its own color was still judged alone. Specks
  now join the neighbor nearest in color, and wait a pass once they've grown.
  Slivers under 2 px wide fold into a neighbor within 0.12 of their color
  (a hairline of a color of its own has none, so it stays), one at a time so
  two side by side don't just swap. Poster kept the old clean-up (the
  `photo` option): on photos the new one kept so many real regions that files
  grew by half (203 → 310 KB on `score:photos`, though 22% closer). It has
  since taken a part of it: see "Poster's outlines came out jagged" below.
- *Pale fills never made the palette.* A light-blue fill is 0.03 from white,
  under the 0.07 that makes a color distinct, and on the line from white to
  the ink, so it read as an edge. Fills are *flat* (every pixel matches its
  four neighbors) and edges never are, so `peakPalette` now fills spare slots
  with flat tints at least 0.02 from the others, and drops a blend that is
  never flat at any share under 2% (the anti-aliasing of thin outlines on
  white is plentiful enough to pass `minShare`; above 2%, 1 px rules and
  dithered fills, never flat either, are real colors).
- *Line art's fixed 128 sat on the ink.* The blue's luminance is 122, with
  noise either side. Line art and Centerline now default to the image's own
  ink/paper split (Otsu, "Auto"); the fixed level is still there as "Manual".
  On a blank, noisy page Otsu splits the paper itself, so when its two sides'
  means are under 40 apart Auto falls back to 128. On the pen drawing it cost
  little (Line art 0.36% → 0.38% wrong, Centerline 0.83% → 0.90%).
- *A 3 px letter stem collapsed to a line.* Its ends are too narrow to measure
  as corners, so both long sides were fitted between the same two nodes. A
  closed outline that loses over half its area is refitted as a smooth loop,
  or kept as its pixel outline.
- *Spikes under thin letters.* A stem's nearly parallel sides "met" 13 px past
  its last pixels, and a least-squares cubic put a handle 100 px out. A
  narrow corner must now lie within 0.5 / tan(θ/2) + 1 px of its pixels (where
  a real point thins below a pixel), and handles longer than their run fall
  back to a third of the chord.
- *Pixel art took the page for pixel art.* 88% of the image was one exact
  white, so the exact palette "covered" it; the other 31 colors were
  near-whites and the drawing traced white. Coverage no longer counts the
  commonest color.

`npm run score` has the case as `scripts/fixtures/outline.svg`, scored wrong
past 24 instead of 96 (a missing pale fill is under 96 from white): Logo went
from 13.0% to 2.1% of pixels wrong, with the badge, emblems and photos
unchanged.

**Small text beside an illustration.** The same page's body text (gray
letters of 1.5 px strokes, 10–40 px each) vanished in Logo and broke apart in
Illustration, for three reasons, all in flat art only (Poster unchanged):

- *No pixel of a thin letter is sure of its gray.* Each is a mix of gray and
  white, so each was "unsure" and took a sure neighbor's color, and the only
  sure neighbors were white. An unsure pixel next to just one color isn't
  an edge between two, so it now keeps its own.
- *Pale gray read as light blue.* The palette has no light gray, and by plain
  OKLab distance a letter's pale edge was nearer the light blue ink. An
  in-between pixel more than 0.05 from every palette color is now read as a
  mix of the two whose blend (in sRGB, as a renderer mixes) comes nearest it,
  and goes to the one it holds more of. (Not nearer than that: a pale blue
  fill lies on the line from white to the blue ink too, and read as a mix a
  pale "+" eroded to white.)
- *Every letter was a speck.* Under Logo's 64 px each one merged into the
  paper. A speck 0.25 or more from every color around it (gray on white is
  0.47) is a shape, not noise, and stays, from an eighth of the speck size up
  (never under 6 px): a 2 × 2 dot still goes, and raising Speckle still
  clears text. Rings of a 1.5 px stroke hold at Speckle 8 and go at 30.

A gray fleck inside a blue letter, or the reverse, now folds smallest first,
so the fleck joins the letter and not the letter the fleck. The ship's text
is legible at the default settings in both presets, at a cost in size (Logo
30 → 77 KB, nearly all of it the letters), and the moon's small pale "+"
and ring come out cleaner too. The outline fixture went from 2.1%
to 2.0% wrong; the badge and emblems score the same (a few more nodes),
and the pen drawing is unchanged.

**Outline art: lines as strokes.** Even traced well, an outline drawn as a
3 px line comes out as a thin filled ring whose two edges are fitted apart, so
it wobbles in width, and it can't be thinned, recolored as one line or moved
off the fill. With `strokes` (the Outline art preset) the colors that are
mostly lines are traced as Centerline traces ink, down the middle, sharing its
skeleton code (`skeleton.ts`), and the shapes either side grow into the line's
pixels a step at a time so they meet under its middle. What it took on the
sinking ship, and in review:

- *Thin parts, not thin regions.* A 3-4 chamfer distance finds everything
  deeper than an 8 px line; those discs are cut away, and what remains of each
  region is thin when it is at least three times as long as wide. Judging
  whole regions instead lost any outline that runs into a solid area of the
  same ink. A color is lines when it stands 0.25 (OKLab) from the paper (a
  pale fill squeezed between two lines is thin too) and 30% of it is thin.
  On a transparent background there is no paper color: the ink can be the
  commonest color there.
- *Lossy shades.* The ship's outline is two blues, the second darker in
  stretches, and short dashes come in halves of each. A line's ink takes the
  thin parts of every color between the paper and it (or beyond, darker)
  within 0.15 of the blend, taken together, then grows into any touching
  pixel of such a color, its anti-aliased edges included, short of the solid
  areas cut away above. Gray text near blue lines doesn't count: 0.3 off.
- *One width a color, measured a piece at a time.* Each connected piece of
  ink gets its own width (area over skeleton length). Only pieces at least
  2.5 px wide, eight times as long as wide and within 20% of the color's
  usual (area-weighted median) width are drawn, at that width. At 1.5 px a
  letter's skeleton is a few pixels between junctions and pruning ate stems
  ("h" came out as "n"); at five times as long, the heading's "t" and "r"
  (the same blue as the outlines, 4–5 px) branched into wrong shapes. Short
  marks stay shapes too, which costs some of the saving. All the widths
  scale with `scale` when the image was enlarged for tracing.

On the outline fixture Outline art scores 2.06% wrong against Illustration's
2.01%, with 271 nodes against 359 and 6.9 KB against 9.9; the badge doesn't
change (it has no lines), and without `strokes` nothing does. It adds about
300 ms to an 800 × 600 trace.

**Thin lines keep their ends.** With `npm run score` counting line pieces
(#144), a copy of the junction fixture with 2.2 px lines came out as 11 pieces
for 8 in every outline preset, at the default settings and as JPEG: each arm
of the T and the Y tapered to a point, which is how the sinking ship's thin
outlines looked broken. A T has one corner, under its bar, so each arm's end is
a 2 px turn in the middle of one long run. The fitter found each side of an arm
as a straight stretch, and a gap under 4 px between two straight stretches is
a stub to skip, so the second side started where the first ended: the two
sides met at a point. A gap where the outline turns back on itself is the end
of a line, not a stub, and is now fitted as a little cap. All 8 pieces come
through in every preset (2.25% → 2.05% wrong); nothing else in the score moves
beyond a node or two.

**Strokes run straight through junctions.** Zhang-Suen thinning, which
Centerline and Outline art's lines start from, pulls the skeleton toward each
junction: on a copy of the junction fixture with 8 px lines, Centerline's X
pinched at its crossing, the two strokes bending 2.5 px off their lines to
run together for a stroke's width. The line-drawing papers (Noris et al. 2013
and later) re-trace each arm from outside the junction. Here, within a stroke
width of a junction, each arm's skeleton is dropped, its direction is measured
just outside, and the arms are drawn straight on to the point nearest all
their lines (least squares; the junction's center if the arms are near
parallel or that point is more than a stroke width away). The X now stays
within a pixel of straight, and Centerline uses 43 nodes there instead of 55;
the other fixtures lose a few nodes and score the same.

**Slanted hairlines stay joined.** A line about a pixel wide at a slant is a
staircase of pixels that touch only at their corners, and Inlay's regions are
4-connected, so each step was a speck of its own and speck clean-up erased it.
That, not lost pixels, broke 1 px outlines: on the junction fixture at 1.1 px,
Logo made 25 pieces of 8 and Line art 16. Wherever two pixels of a label touch
only at a corner across two of another (a 2 × 2 checkerboard), one of the two
corner pixels now joins them: for the label that isn't the background (the
commonest label, or one not drawn), else for the pair the corner pixel is
nearer in color, and always the corner pixel nearer the pair's color, the
anti-aliased half of the step. Every preset but Poster then makes 8 of 8 there
(Logo 176 nodes instead of 1126), and the other fixtures score the same. On
photos it cut error 2% for 5% more size, so Poster doesn't join. Gap closing
proper (pairing the ends of lines that really are broken, as Fourey et al.
2018 do) waits for a fixture where it is needed.

**Stacked flat art is layers, each shape whole.** Cut out, a shape partly
behind another is only its visible pixels: on the overlap fixture a moon behind
a bar came out as an odd sliver, and only 3 of its 8 shapes were whole. The
layered-vectorization papers (LIVE 2022 onward) find layers by optimizing on a
GPU; flat art shows the old cue instead, good continuation at T-junctions.
Where the boundary between two shapes ends, the shape whose outline carries
straight on (under 20°) is in front if the other turns sharply there (over 40°),
and votes over both ends of every shared boundary decide, with no vote against.
Paint order is back to front, otherwise largest first. Each hidden run of a back
shape's outline is then replaced by the circle its visible outline lies on
(within 0.5 px RMS, over at least a quarter turn), the corner where its
straight sides meet, or a curve along its tangents, whichever comes first and
stays under the shapes in front. Both the new edge and the whole area it adds
must be under shapes painted later: the badge's lower ring once took a
straight edge across the hill that also covered a navy sliver, and lost it.
All 8 overlap shapes now come out whole, the badge scores the same, and with
holes that later shapes fill dropped (the paper is one rectangle) Illustration
uses about half the nodes on the junction fixtures. Photos keep their own
stacking, which reaches under every later neighbor so no seam shows; flat art
keeps cut-out seams, as before. Illustration and Outline art stacked by default
until December 2026; every preset but Poster is now cut out by default (see "Every look
is cut out by default").

**Every look is cut out by default.** The landing page says each edge is
traced once and shared by the shapes either side, which only holds cut out:
stacked, a shape runs on under its neighbor. So every preset but Poster now
defaults to cut out (December 2026). Gradients had been tied to stacking, and cut out
without them took the soft shading fixture from 0.15% wrong to 31.9%; but the
tracer never needed stacking for them (a cut-out shape takes a gradient fill
like a whole one), and cut out with gradients scores 0.16%, 2.3 KB. So
gradients became their own setting, on in Illustration and Outline art. On
the other fixtures cut out costs a little size, not accuracy: overlapping
shapes 2.2 KB against 1.5 KB (3 of 8 shapes whole, not 8), the painted figure
5.4 KB against 4.4 KB at the same 2.12%; Poster went from 0.82% to 1.00% on
the shading fixture but 49 KB to 36 KB, and 1.32% to 1.44% on the painted
figure. On the three photos (`score:photos`) Poster cut out is 10.56 mean
error against 9.16 stacked, with files a quarter smaller (150 KB against
195 KB): stacking hides the seams photos are full of. So Poster, where cut out
costs accuracy, stays stacked by default (Matt's call); elsewhere Stacked is
one click away.

**Edges sit between pixels when the image is clean.** Chains run along pixel
cracks, so every edge was on the pixel grid, up to half a pixel off, and a small
shape came out lumpy. Open Vectorizer (MIT) reads an anti-aliased pixel as a
measurement instead: between colors A and B it is a blend, a share α of A.
With A's pixel and B's either side of a crack, and each solidly its color one
and two pixels further in, the edge is α_A + α_B − 1 px off the crack (at most
0.35 px). Each crack's midpoint moves by that, a crack too near a corner to be
measured takes the nearest measured offset along its own run, and a pixel
corner between two runs of three or more moves by both, so a bar's square ends
stay square. On a synthetic rectangle with sides inside pixels, the fitted
sides land within 0.05 px, with exact corners, where the grid rounded them.
This exact reading is only for images saved without loss (a JPEG is read
another way, below):
it applies only when 99% of the pixels inside regions are within 3 levels
of their color (PNGs of the fixtures: 99.99%; JPEG q72: 84–97%). That is judged
from the pixels before merged inks or lines relabel any, so a lossless WebP or
a very clean JPEG counts too, and a small image the app enlarges (with a blur)
passes but finds no solid pixels beside its edges, so traces the same. Poster
never uses it. On the PNG
badge, emblem, outline and overlap fixtures wrong pixels fall 2–16% for the
same nodes; brightness alone gives the blend where the colors differ in it.

**And in a JPEG, read more warily (December 2026).** PerfectVector's benchmark
is eight JPEGs at quality 45, so every edge we traced there sat on the pixel
grid. The earlier trial failed for two reasons that were not ringing. A JPEG
spreads the blend over about three pixels (an orange disc's edge 0.6 px into
a pixel read as 0.2 of a pixel there, with the rest in the two pixels
beyond), so the share is now summed over three pixels each side of the crack.
And the points were right (within 0.1 px of the true circle all the way
round) but the fit was not: a curve may stray a whole pixel from its points
in Logo, and through smooth points it joined into four long pieces that sat
0.8 px inside the disc at their nodes, where the grid's staircase had forced
six. So chains placed this way are fitted to 0.7 of the tolerance. The rest
of the lossy reading: "solid" is within 48 levels, not 3; the offset may
reach 0.5 px; and the blend is read from brightness only, so two colors less
than 48 levels apart in brightness stay on the grid (a JPEG keeps color at
half resolution). Photos (Poster) still never use it.
On the benchmark, match goes from 98.02% to 98.22% and anchors from 8,865 to
9,250; every image but the line art gains (wordmark 98.95 to 99.42,
lighthouse 99.03 to 99.22, still life 96.26 to 96.52). At the full tolerance
it was 98.15% with 8,776 anchors, and the emblem and overlap fixtures got
worse; at half, 98.29% with 9,935. In `npm run score` (JPEG q72) the
gradients under dark outlines go from 0.71% wrong to 0.61–0.63%, the
turned pinwheel from 0.30% to 0.22%, and the soft shadow in Illustration from
0.75% to 0.59%; the symmetric emblem is the one that loses (0.21% to 0.23%,
mirrored 0.19% to 0.25%). The line art gains nothing: its lines are too thin
to have solid pixels either side.

**Line art's ink is placed between pixels too (December 2026).** Line art
was the benchmark's weakest image (95.36%, PerfectVector 97.83%), with its
wrong pixels split evenly between missing and extra ink: stroke edges on the
grid. Its paper is no region and its strokes have no solid pixels a few in,
so `edgePoints` never ran there. Now it reads the one edge line art has, ink
against paper, by brightness alone (ink of any color), with no solid test.
The paper's level is the median of its pixels; the ink's is the 10th
percentile from its darkest, because in a stroke a few pixels wide most ink
pixels are already part paper, and their median made a 90% pixel read as
full ink. Those chains are fitted to half the tolerance (`INK_FIT`): a
stroke a few pixels wide shows every quarter pixel. The lemon line art goes
from 95.36% to 96.33% with 1,892 anchors becoming 2,430 (PerfectVector uses
3,152); half the tolerance without the placement gave 96.02%, the placement
at the full tolerance 95.57%, and 0.35 of the tolerance 96.66% for 2,824
anchors. A smaller speckle limit bought 0.2% for 30% more nodes and was
left alone. In `npm run score` the pen drawing goes from 0.40% wrong to
0.33%, junctions 3.2 px wide from 3.13% to 2.73% with 84 nodes for 110, and
broken outlines from 2.40% to 2.19% with 91 nodes for 130; lines 8 px wide
are slightly worse (6.31% to 6.38%). The whole benchmark is at 98.34% with
9,788 anchors. Sticker cut lines are traced the same way and move with it.

**Two straight sides meet where they cross.** That work showed a hairline
box drawn at a quarter of its width. A straight stretch that starts within
4 px of the last node starts at that node, so no stub curve is left between
them. When the last piece was a straight too, and their corner too slight to
be found as one, the second side left its own edge to reach the first one's
end (2.9 px along it), and a 190 px side then snapped upright 1.4 px inside
its edge. The shared node is now where the two lines cross, if that is
within 4 px of both ends. This is in every look: Poster's gradient tile goes
from 0.56% wrong to 0.26%, the sample in Poster from 1.72% past 24 to
1.41%, and nothing in `npm run score` or `score:photos` gets worse.

**A fill on the line between two others is still a fill (December 2026).**
The benchmark's still life was our weakest image after the line art (96.52%,
PerfectVector 98.24%), and a third of the gap was one color: the tulips'
olive leaves traced in blotches of light green, dark green and the bush
behind them. The olive (2% of the image) is too near the bush's green for
the walk, and the close-fills pass dropped it as a shade of a ramp, because
it lies on the line between two greens already picked. A ramp has every
shade between its ends; a fill on that line stands alone. So a spot in a
ramp is now kept when the flat pixels halfway to each end (within 0.015 in
OKLab) are under half its own (`VALLEY`): the olive had 19% and 27% of its
own count there, the real in-between shades beside it 150% and more. The
still life goes to 96.96% with 4,196 anchors for 4,328, the benchmark to
98.40% with 9,656, and nothing in `npm run score` changes. What is left on
that image is near edges (2.8% of pixels wrong within 2 px of one,
PerfectVector 1.6%): thin stems, leaf veins and ragged shading bands.

**Junctions leave the grid too (December 2026).** Every chain ended on a
pixel corner, its junction, while the rest of its points had moved between
pixels: a kink up to half a pixel deep at both ends of every shared edge,
and where a disc met a bar the corner sat 1.45 px from where the two
outlines cross. `moveJunctions` now puts each junction where the edges that
meet there say they run: on the line through two of an edge's points 2 and 6
in from the junction (right at it a third color is in the blend), or round
the circle through three if the edge curves there, solved by least squares
with a light hold (0.25 against each edge's 1) so one edge alone moves it
only sideways. It may move a pixel each way. An edge whose points between
those are more than 0.08 px off the line or circle says nothing: that is a
staircase, an edge with no blend to read, and its chords pointed a 50° peak
1.5 px from its tip. Chains that were not read still end at the moved point,
so neighbors share it. On the benchmark: 98.40% to 98.44% with 9,714
anchors for 9,656 (lighthouse 99.22 to 99.35, still life 96.96 to 97.14).
In `npm run score` the sample goes from 0.49% wrong to 0.44% in Logo and
0.45% to 0.40% in Illustration, the badge from a PNG 0.43% to 0.42%; the
overlapping shapes fixture loses (0.15% to 0.20%): its disc now leaves the
bar as one smooth arc from a junction still half a pixel short, where the
kink used to hide that. Photos and line art are untouched.

**Nodes settle where the curves fit best (December 2026).** With edges read
to a tenth of a pixel, the curve fit became the larger loss: on the
benchmark's still life, the read points drawn as they stand match 97.5% of
pixels, and the curves fitted to them 97.14%. Tightening the tolerance buys
that back only with twice the nodes. The cause is where the split leaves
each node: on the point that was worst, pointing along the chord three
points either side. Both are guesses, and a cubic has only its two handle
lengths to make up for them. `settle` (in `fitCurves.ts`) now tries each node a
little to either side across the curve (0.3, 0.1, then 0.04 px) and turned a
little either way (6°, 2°, 0.8°), keeping whatever lowers the squared
distance of its two cubics from their points, never letting either end up
further off at its worst point than the worse of the two was, and never
more than 0.75 px or 20° from where it started. A run's end at a corner or
a junction turns the same way; the seam of a smooth loop and the end of a
straight do not. Only chains placed between pixels are settled: on the
pixel grid the points are a staircase, and a 1.1 px line's two sides,
settled apart, pinched it into pieces. On the benchmark: 98.44% to 98.56%
with 9,695 anchors for 9,714 (line art 96.33 to 96.75, still life 97.14 to
97.32, fox 98.46 to 98.61); in `npm run score` the sample goes from 0.40%
wrong to 0.36% in Illustration, and nearly every row improves by a few
hundredths. It adds under a tenth to the trace time (the line art, 1.5 s
to 1.6 s). What the
measurement also showed: with every point at its best position and no
curve fit at all, the still life reaches 98.03% (PerfectVector 98.24%), so
half of what is left there is reading the edge from the JPEG.

**Close colors and thin lines that are really there stay (December 2026).**
Looked at, not scored, the still life missed things the score barely
counts: the shadow under the pot's rim, and the veins on the lighter
leaves. Both were labelled correctly and then cleaned away. The shadow
(#ae4615, 8 px wide, 0.06 from the pot) went in `settleClosePairs`, which
judges everything two close colors fill together as one region: 8 px of
stripe has 0.25 edges per pixel, over the 0.1 that means blotched, so any
stripe of a close color went flat. Now each piece of either color that is
that color in the image (its mean within a quarter of the way to the
other, 32 px or more) and meets the other at a step (0.6 of the way,
between pixels two in on each side) is left out of the judging and keeps
its color; without the step test a soft shadow's bands stayed four fills
where they had been two. Photos' clusters are means, not fills, and settle
as before. The veins (a lighter green 0.09 from the leaf, a pixel wide
once their soft sides went to the leaf) went in `mergeSlivers`, which
folds any region under 2 px wide into a neighbor within 0.12. A sliver
with one neighbor all round, spanning 16 px or more, inside a shape 8 px
or wider on average, is now a line drawn on that shape and stays; the
smeared letter stem the fold was made for is a strip inside a stroke 3 px
wide. `npm run score` and `score:photos` are unchanged to the digit; the
benchmark goes from 98.56% to 98.57% (still life 97.32 to 97.37, with 100
more anchors there). The veins are drawn a pixel wide where the drawing's
are two to three: their color in the palette lies between the leaf's and
their own.

**A JPEG's blended edge pixels are split by brightness (December 2026).**
The same closeup's leaf edges on the pot were ragged and its stems
knotted. The label map was already ragged there. A JPEG keeps color at
half resolution and brightness at full, so where dark green meets orange
the pixels beside the edge come out brown: nearest the palette's brown, in
a fringe none to two pixels wide. `mergeSpecks` and `mergeSlivers` then
folded each piece of fringe whole into whichever fill its color was
nearer, and the edge stepped in and out by the fringe's width.
`splitFringes` (after `settleClosePairs`, lossy flat art only) gives each
such pixel to the fill it is as bright as: a pixel with a fill each side
within 2 px, each going on 2 px more (a ramp's thin bands don't), the two
48 apart in brightness, whose color lies between theirs in brightness and
both chroma channels (give or take 12) and is not within 16 of its own
palette color (a real thin line in an in-between color stays). On the
still life: 4,353 anchors to 4,126 and 97.37% to 97.41%; the whole
benchmark 98.57% to 98.56% with 9,793 anchors to 9,472 (lighthouse 99.36
to 99.28: one long white-on-orange edge sits a fraction of a pixel
elsewhere; bakery 98.31 to 98.34). In `npm run score` most rows move by
0.01 either way with fewer nodes; the sample badge loses 0.02 (Logo 0.43
to 0.45%); the glossy icon in Illustration reads 2.00 to 2.23% wrong
because its highlight, four flat bands before, is now one gradient (7
paths for 9), which looks better than it scores; the overlap fixture's
stacked Logo draws 7 of 8 shapes whole, from 8. Green on orange where the
green is as bright as the orange (the mid-green leaves, 14 apart) is not
split: there is no brightness step to read.
The step needed was 48 at first, as for edges read between pixels, and
the closeup's dark olive leaf (39 from the pot) kept a notch in its edge
and sat 2 px inside its outline; at 32 its edge is smooth and in place,
with `npm run score` unchanged to the digit and the benchmark at 98.56%
with 9,391 anchors (still life 97.41 to 97.38).

**Closer fills, when each is a peak of its own (December 2026).** The
still life's light leaves (#8c9a35, 1.6% of the image) were drawn in its
stems' bluer green (#7d9544): 0.035 apart, just inside a close fill's
reach, so the leaves' color was never a candidate. `peakPalette` now runs
`closeFills` a second time at `CLOSER = 0.02`, and a color found there is
kept only if there is a valley between it and the nearest color picked:
the flat pixels halfway are under half of either's own, each counted
within a quarter of the way to the other. JPEG noise inside one fill has
no valley; nor has a ramp, which this round looks for as widely as the
first did (with the narrower span a clean ramp gained a shade). Still
life 97.38 to 97.44% with 4,058 anchors to 4,136; the lighthouse gains
its second red (0.02 from the first) and 107 anchors at the same 99.28%;
benchmark 98.56 to 98.57% with 9,576 anchors. `npm run score` moves one
row by 0.01 and `score:photos` not at all. On the still life the light
leaf now comes out as one soft shade with a midrib where the drawing has
two flat halves (the darker half, #758328, has too few flat pixels to be
picked), and a faint patch on the pot settles to the shadow's brown where
it was the pot's orange with flecks: it lies halfway between the two.

**A blotched patch asks only the pixels that are one of the two (December
2026).** The second green above put a solid brown wedge on the still
life's pot: a patch between two stems, the pot's own color (#d15c26)
crossed by faint olive strokes and blotched by the JPEG, took the color
of the shadow under the rim (#b55a23). `settleClosePairs` gave such a
patch whichever color lay nearer its mean, and the strokes and the stems'
soft edges, which are neither color, pulled the mean past halfway. Each
pixel now says where it lies from one color to the other, and only pixels
within `BETWEEN = 0.5` of the pair's distance from the line between them
are asked. Flat art only; a photo's clusters are settled by the mean as
before. Still life 97.44 to 97.45% with 4,136 anchors to 4,091; benchmark
98.57% with 9,576 anchors to 9,528; `npm run score` and `score:photos`
identical.

**Small close fills, with the same valley (December 2026).** The still
life's soil (#4b3b1d, 0.14% of the image, half of that flat) was drawn in
its darkest green: 0.067 from it, just inside the distinct-color distance
of 0.07, and under the 0.2% a close fill must cover. `peakPalette` runs
`closeFills` a third time at a close fill's radius for fills down to
`SMALL_SHARE = 0.0005`, each kept only with the valley a closer fill
needs and `SOLID_APART` (24 of 255) from every color picked: without
that a smudge of #0b0000 on black, which OKLab puts 0.07 away, became the
third ink of a thresholded image. The soil is the one color the still life gains (97.45 to 97.49%,
4,091 anchors to 4,130); benchmark 98.57% with 9,528 anchors to 9,567.
`npm run score` improves one fixture (Illustration 2.07 to 1.92%, 7 to 9
of 14 regions) and changes nothing else; `score:photos` is identical.

**And by color, where the two fills are as bright (December 2026).** The
still life's mid-green leaves (#667a2c) lie on its pot (#d15c26) 14 of
255 apart in brightness, under the 32 the split above asks for, so their
fringes were still folded whole into one side or the other and the
leaves' edges stepped by a pixel; a thin stem between two leaves came out
as a blob. The two are 67 apart in the red-difference channel a JPEG
stores. `splitFringes` now takes a pair that far apart in either chroma
channel too, and gives each fringe pixel the side it lies nearer along
the line between the two in all three channels. Coarser than brightness,
since a JPEG keeps color at half resolution, but the edges come out
smooth and the stem thin. Still life 97.49 to 97.50% with 4,130 anchors
to 4,116; benchmark 98.57 to 98.58% with 9,567 anchors to 9,543;
`npm run score` moves two rows by 0.01 either way; `score:photos` is
identical.

**A thin stroke takes one color, end to end (December 2026).** The still
life's vine stems fade from #506827 to #5f7628, between its dark green
(#486026) and its mid green (#667a2c). Those two are 0.093 apart in
OKLab, too far for `settleClosePairs` (0.07), so each stretch of a stem
took the color it was nearer and the stem came out in lengths of both,
with a slanted seam between; the branch outside the window was a
patchwork. `settleStems` runs after it on flat art: colors chained by
pairs under 0.1 count as one ink, and each thin part of that ink (no
wider than 8 px) holding 8 pixels or more of two close colors gives both
to the one its pixels lie nearer, asked the way `settleClosePairs` asks.
Broad shapes keep their colors. A strip along a broad shape's rim is
thin too but is that shape's shading (a painted leg's lit side merged
into its core), so a part with more than 15% of its pixels against a
thick one is left alone. One side effect on the still life: the light
leaf's soft shade becomes two flat halves, as PerfectVector draws it.
Still life 97.50 to 97.51% with 4,116 anchors to 4,050; benchmark 98.58%
with 9,543 anchors to 9,472; `npm run score` and `score:photos` are
identical. About 0.2 s on the still life.

**A mislabelled piece joins the region it is a shade of (December 2026).**
The still life's saucer has a rim 4 px wide in an orange (#f08238) too
small to be picked. It lies 0.045 from the palette's tan and from its
pink, so most of it was labelled tan and one end, a little pinker in the
JPEG, pink: a pink strip on the rim. A thin stem and the branch outside
the window had the same fault between two greens. No rule about palette
colors can tell, since the piece is as near one as the other; the pixels
can. `joinSameShade` runs last in the clean-up, on flat art: a region's
shade is the mean of its inner pixels, and a region whose shade is 0.025
or more from its own color and within 0.02 of a larger region's beside
it (an edge of 4 px or more) joins that region, the group taking its
largest member's color. A ramp's bands each lie near their own color and
further than 0.02 from the next, so they stay. Tried first and dropped:
giving such a region a color of its own (the rim came out its true
orange and the still life rose 0.08 points, but 38 colors were added to
21 and faint smears became patches), and a join distance of 0.03 (leaves
and stems on the pot merged into it). Still life 97.51% with 4,050
anchors to 3,976; benchmark 98.58% with 9,472 anchors to 9,392;
`npm run score` is identical.

**Three misses by a saucer: a notch, a two-tone stem, a lost vein (December 2026).**
Judged by eye beside PerfectVector's trace, the still life had three faults
within 80 px of each other, each from a different step.
*The notch.* The saucer's rim ends against a dark leaf. An 8 px JPEG
block's edge left the rim's first column inside the leaf a dark brown
(#8a4c03). `splitFringes` shares out such a blend by brightness, but only
between two fills that each go on, and the rim there was labelled tan and
pink by turns; the specks pass then folded the column into the rim, which
cut a notch one to two pixels deep into the leaf. `settleEdges` runs after
the clean-up on lossy flat art: a pixel with another fill beside it (going
on 3 px, its own 2 px past it, the two 32 apart in brightness) that lies
within 0.4 of the way from that fill to its own is given to it. One pixel,
once. Three guards came from what it broke first: at a junction with a
third fill only a spur's tip moves (the #19 sample stacked two nodes at a
junction), a pixel that holds its own fill together stays (1.1 px hairlines
at a slant broke into 88 pieces), and elsewhere five of the eight around
it must be its own (a straight stretch, not a line's end or the step of a
slanted 2 px line). At 0.5 instead of 0.4 the still life lost 0.1 points.
*The stem.* A 4 px stem between a dark leaf and a mid-green one was drawn
in the art as a fade from one green to the other, and came out in two
lengths with a straight cut. `settleStems` skipped it, because it measured
how much of a thin part lies against any broad shape; it now asks that of
each pair of colors, against broad shapes of those two colors only. Its
pixels lay 0.445 of the way from dark to mid, a toss-up that went dark
and merged the stem into the dark leaf: within 0.1 of halfway, the color
more of its pixels were labelled wins (mid, as PerfectVector draws it).
*The vein.* `mergeSlivers` keeps a sliver as a drawn line when it spans
16 px and its host is 8 px wide on average. The leaf's average is brought
down by the stems joined to it, and the vein spans 15: now 12 px, and
either that average or the host going on 6 px either side of half the
sliver's pixels (`liesWithin`).
*Two things these exposed.* With the notch gone, a false gradient that had
run from the leaf to the rim's end went too, and the end showed its label:
red (#ef673b). `joinSameShade` now also joins two pieces that are both
mislabelled, within 0.03, when each is nearer the other's shade than its
own color, and a joined group takes the color its regions' shades lie
nearest by area, not its largest member's (the red piece was the larger;
tan is the nearer to both, and to the rim's true orange). And a vine stem
ending on the tan shelf faded to brown: `shadings` called a boundary soft
when the image stepped by under 0.4 of the two colors' difference, which
for green and tan is 52 levels, more than a JPEG's blur leaves across a
stem's end. A soft step is now also under 24 levels.
Still life 97.51% with 3,976 anchors to 97.58% with 3,823; benchmark
98.58% with 9,392 anchors to 98.59% with 9,220. `npm run score` moves by
0.02 points or less on the badge and the fixtures, except the glossy icon
(Illustration 2.23% to 2.29%, Logo 3.52% to 3.55% with one more path);
`score:photos` not at all.

**A shape's outline carries on where a stroke lands on it (December 2026).**
Two more faults by the same saucer, and this time one cause: a leaf's edge
bent where a stem or the rim ended on it. Where three colors meet, a JPEG's
pixels are a blend of all three, and no rule that reads pixels can place the
stroke's foot there: at the stem the block is truly dark for 3 px past the
leaf's edge, and leaf and stem are only 25 apart in brightness. The earlier
fixes each moved a pixel or two for one such case. The drawing says
something simpler: the leaf was drawn whole and the stroke put on it, so the
leaf's outline does not know the stroke is there. `bridgeFeet` works on the
chains, after the edges are read and the junctions moved, on lossy flat art.
A foot is a chain up to 14 px from end to end between two three-way
junctions (or two such chains in a row: the soil and the rim end on the leaf
one above the other). If the two chains that carry the same region on from
its ends run 16 px or more, head for each other within 50° (the heading is a
line fitted over 10 px, starting 4 px from the junction), and the two chains
that leave on the other side, the stroke's edges, run within 45° of each
other, one cubic from 4 px before the foot to 4 px after it replaces what
lay between. Each junction goes to where the stroke's edge, run on along its
own line, crosses that curve, and every chain that ended at a junction ends
at its new place, so shapes still tile. The stroke itself never qualifies as
the shape (its edges turn back on each other), nor does a leaf's tip with a
stem on it. Three limits came from what a looser version broke: the foot
must be 1 px off the curve somewhere and never more than 4 (a soil band's
hollow end 3.8 px deep is mended; the original has none); a foot read clean
between pixels 2 px or more from its junctions is believed within 1 px (a
teal bar set 3 px into a notch lost its corner without this); and the
stroke's two edges must run side by side (a pot's rim met a slanted edge and
was bowed). Chains that were on their pixel corners are still fitted as
corners: passed as read points, a 120 px strip came out bowed at both ends.
On the still life 15 feet are redrawn: besides the two leaves, the window
branch's leaf stalks, the vine's side stems and the fruit's stalk now land
on a clean curve as in PerfectVector's trace. Still life 97.58% either way,
3,823 anchors to 3,792; benchmark 98.59% with 9,220 anchors to 9,189.
`npm run score` is identical but for the badge as a JPEG (Illustration
0.39% to 0.45% with 4 fewer nodes, Logo 0.47% to 0.48%); `score:photos`
is not touched (photos skip the step).

**Each shape in its own measured color (December 2026).** A sweep of every
benchmark picture beside PerfectVector's trace and the clean original,
grouped by cause, put one cause first: shapes drawn in the wrong color. The
palette is the histogram's peaks, and a shape whose shade has no peak of its
own takes the nearest: the still life's lower book cover (#204931) was the
leaves' green (#2d4d29), the leaves outside its window (#628155) a bush's
(#5b7d59), a tulip's shaded petals the pot's orange. Each is under the 32
levels the benchmark counts as wrong, and each is plain to the eye. The
picker cannot find them (their spots in the histogram mix with others and
were tried in #344's first version, which added 38 colors and broke soft
shades). `ownShades` asks the shapes instead, after gradients and faint
shading are found, on flat art: every region is measured where it is two
pixels deep in itself (24 such pixels or more), clear of its edges' blends;
regions that are flat (RGB spread 10 or less) and 0.015 or more in OKLab from
their color are grouped by shade, largest first, a region joining a group
within 0.02; and each group that covers a thousandth of the image becomes a
color, 16 at most. Then every region of a color that some group left takes
the nearest of that color and the ones that came from it, by its own shade
(a leaf 0.014 off goes with its fellows at 0.016), and a piece too thin to
measure deep goes by its pixels one deep. Gradient and faint regions are
skipped. The presets turn it on only when the picker found fewer colors than
*Colors* allows: a count that held the palette back is a limit someone set,
and so is their own palette. Merged inks work on the new colors as on any
other: regions are found and measured as they were before the merge (the
label each merged pixel had is kept), so merging the paper into a green does
not hide a cover that stood apart, and a merge of a new color is applied
once the color exists. On the still life 13 colors are added (24 to 37 as
the benchmark counts them, gradient stops included; PerfectVector's has
26): pixels more than 8 levels off the clean
original go from 15.6% to 10.5% (PerfectVector 10.6%), more than 16 from
6.4% to 5.2% (4.8%), and the benchmark's match from 97.58% to 97.71%
(all eight: 98.59% to 98.61%, anchors 9,189 to 9,147). With a
thousandth as the floor the gain is nearly all there; at 0.4% of the image
(6 colors) the first figure is 11.7%, and below a thousandth it adds colors
for 0.2 points. No other benchmark picture changes (the logos' counts are
limits, and the lighthouse has no shape off its color). In `npm run score`
only the painted figure with outlines moves (8 of 14 regions found, from 7;
2.03% to 2.04%). Not fixed by this: the soil in the large pot (next note).

**A shape that only touches a close color is a fill (December 2026).** The
soil in the still life's large pot was labelled right (#4c3c1f) and then
drawn in the leaves' green (#2d4d29, 0.066 away). `settleClosePairs` leaves
out pieces that are fills of their own, and a fill must meet the other color
at a step of 0.6 of the way between them, two pixels in. Across the JPEG's
soft edge the soil measured 0.57 and the leaves over it 0.54 to 0.59, so
none counted, and the leaves outvoted the soil. No step test tells them from
a fade: the soft-shadow fixture's inner bands step by 0.53 two pixels in and
0.91 three in (the soil: 0.57 and 0.77), and at 0.5 for everything that
fixture went from two fills to three. What differs is how the pieces lie. A
fade's band runs along the next band for most of its length (0.39 to 0.71
of its outline in that fixture); the soil touches the leaves along 0.18 of
its outline and the leaves touch it along 0.05. So a piece that lies beside
the other color along a quarter of its outline or less needs a step of 0.5
only. The soil is brown again; still life 97.71% to 97.72%, `npm run score`
identical.

**Faint strokes inside a flat shape (December 2026).** A vein's far end, or a
stem seen through a pot, is a stroke under a pixel wide: in the image it is a
band a few pixels wide, a quarter of the way from the shape's color to the
stroke's, nearer the shape's than any other color, so the labels give it to
the shape and it is not drawn. Redrawing the strokes the labels do find as
smooth bands (centerline, width from the stroke color's share across the
normal) changed nothing that shows (still life 97.69 against 97.72), since
sub-pixel edges already place those; the misses were the strokes not found.
`faintStrokes` measures each region's shade (the median of pixels three
deep) and keeps thin ridges of pixels 0.02 or more off it, at half the
height of the strongest pixel within 3 px. Two tests keep a JPEG's noise
out. A band along a region's edge is the edge's blur: 0.7 of the ring 4 px
round a stroke must lie in its own region (the still life's real ones 0.76
to 0.92, the false ones 0.09 to 0.54). And a stroke is a color of the
picture's thinned by the shape it crosses, so it lies off the shade toward a
color found within 10 px (cosine 0.89 to 0.99 for the real ones); the chroma
ringing in a logo's dark fills beside a bright shape lies toward nothing
(-0.06 to 0.39 on the bakery badge, where the rule had drawn seven dark
blobs before this test). A stroke that carries on a thin shape of that color
takes its color, narrowed to its ridge; one that stands alone takes the
color it measures, and only up to 3.5 px wide: the stem across the still
life's big pot (4.7 px of faint smear) came out as a detached tan band that
looked worse than leaving it out. Not where lines are drawn as strokes (Outline art: ten
extra paths on the outline fixture for no fewer wrong pixels) or with your
own palette. The still life gains two vein ends and a vein in the light
leaf at the same 97.72%, and nothing in `npm run score` moves. (Without the
width limit the painted-figure fixture's faint outlines went from 0 of 2
lines to 2 of 2 in Illustration; they are broader than 3.5 px.) Still missed: that stem, the
tulip's crease, which is 6 px wide and lies on the boundary of two petals,
and the far halves of veins fainter than 0.02.

**Edge shades in an enlarged picture (December 2026).** Fine detail enlarges a
small picture up to 2× before tracing, and a face 17 px wide needs it: at
1.28× its eyes are 3 by 2 px and come out of the fit as slivers. But at a
full 2× a 1,073 × 1,600 poster traced worse, in 35,000 shapes. The palette
walk had taken three blends of the dark outline with the fills beside it
(#947b3b, #aca38b, #d3c4a4) as colors, on 18,000 slivers along every
outline. The walk calls a small color an edge when under 5% of it is flat
(each pixel matching its four neighbors). Enlarged 2×, a blurred edge's band
is two pixels of one shade, and 6% of it passed. So in a picture enlarged
1.5× or more, flat pixels count only where they are also solid, which is
measured two pixels apart there: the three blends are 2 to 3% solid and go.
The same trace has 24,800 shapes and the riders' eyes, brows and mouths.
Pictures traced at their own size, and so `npm run score` and the benchmark,
do not change. With that, the app's fine detail enlarges up to 3200 px
instead of 2048 (`FINE_EDGE`), so this poster gets its full 2×: about 37 s
against 13 s, and 3.0 MB against 1.7 MB before export.

**Each shape whole under the shapes painted on it (December 2026, #359, [ADR 0009](adr/0009-shapes-whole-under-what-is-painted-on-them.md)).**
The biggest loss of fine detail was in how shapes were written, not traced.
A thin shape and the notch cut for it in its host are anti-aliased
separately, so along both its edges the color beneath shows through: a 1 px
vein cut out of its leaf rendered as (143,173) where on a whole leaf it is
(90,130). On the still life the 2× label map matched thin (≤4 px) detail at
84.7% and the written SVG at 73.5%. Cut out, each shape is now painted on the
neighbor it shares the most edge with among those painted before it (larger
outlines first), and written as its own region plus everything painted on
it, however deep. A shape none of whose neighbors comes earlier (a region
whose outline loops undercount it) is painted, with what is on it, on what
those lie on; left in a hole of its own, the sample badge took 192 nodes
instead of 146. This replaces "the background is written whole" below, which
was the case of one host; the nested letters it kept cut out for weeding are
now whole under them, and *Tiled* (then `wholeBackground: false`, now `shapes: 'tiled'`) brings the holes
back.

On PerfectVector's benchmark at 1× (match %, mean / still life / thin ≤4 px
mean / thin ≤2 px mean; KB as the app exports):

| | Mean | Still life | Thin ≤4 | Thin ≤2 | KB |
|---|---|---|---|---|---|
| Before | 98.61 | 97.72 | 69.8 | 62.8 | 225.7 |
| A1, islands only on whole hosts | 98.72 | 97.82 | 72.5 | 64.7 | |
| A2, every shape under its later neighbors | 98.79 | 98.33 | 73.7 | 65.6 | |
| Nested (this) | 98.83 | 98.51 | 74.1 | 65.7 | 198.7 |
| PerfectVector | 99.13 | 98.24 | 78.8 | 70.3 | 258.1 |

Per image, before → after: coffee icon 99.35 → 99.55, bakery badge 98.35 →
98.53, wordmark 99.43, weather icons 99.35, fox 98.61 → 99.03, lighthouse
99.32 → 99.50, still life 97.72 → 98.51 (87.3 → 82.7 KB), lemon line art
96.75 (line art is ink on paper, which is no region, so nothing changes).
Chromium agrees: the still life renders 97.67 → 98.44 (A2 98.26). `npm run
score` draws the same pixels (each figure within 0.01 point, the outline
illustration's lines 0/2 → 2/2) with 9 to 42% fewer nodes (soft shading 117 →
68, the emblem 49 → 31), the sample badge 147 → 134; `score:photos` is
unchanged (Poster stacks, and its cut out still tiles). `npm run score:detail`
(#353) gives the same thin match, and its feature card keeps 712 of 2,016
features before and after (Logo on q45 one more, Illustration on the PNG one
fewer, both a vein or brow at the edge of the 0.8 cover threshold), in files
23 to 27% smaller for Logo and Illustration (Illustration's PNG 56.7 → 42.5 KB).

A1 left most of the loss: a vein that runs to its leaf's rim isn't in a
hole, it's a notch. A2 got there by letting side-by-side neighbors overlap.
Nesting gets more than either while keeping two paths nested or side by side.
`layers: true` gained nothing (97.72 / 71.8 / 53.2): on the still life only
482 of 1,585 outline chains had a front shape voted at their junctions, and
105 passed the 95% covered check and were completed, so almost every edge
stayed a cut-out seam.

**Chains that cross are fitted again where they cross (December 2026, #375).**
Each edge between two colors is fitted once and shared, so the two shapes on
it can't part. But two edges are fitted independently, each within its
tolerance of its own pixels, and where they run a pixel or less apart one can
pass over the other: the shapes either side then overlap in a sliver, and the
one between them turns inside out there. The pixel outlines never cross, so
the fitted ones can be checked. Measured with the coverage test of
the invariants tests (area covered by two shapes that should share none) on
every fixture with Logo, Illustration and Outline art, clean and as a JPEG
(q72), at 320 px, and on three photos (chelsea, coffee, rocket) at 640 px:

| | Traces | Sum px² | Worst trace | Worst pair |
|---|---|---|---|---|
| Flat art, nested | 120 | 93.1 → 0 | 21.1 → 0 | 20.0 → 0 |
| Flat art, *Tiled* | 120 | 187.9 → 0 | 42.2 → 0 | 21.1 → 0 |
| Photos, nested | 9 | 163.8 → 0 | 50.6 → 0 | 11.7 → 0 |
| Photos, *Tiled* | 9 | 269.2 → 0 | 74.8 → 0 | 11.9 → 0 |

On flat art it was the broken ring (each of its 6 traces 7 to 9 px² nested),
the outline illustration as a JPEG (21 px² in Illustration and Outline art)
and the hairline junctions; on photos 6 to 65 slivers a trace, most in the
rocket (Illustration 43 nested, 65 *Tiled*). The causes, from the worst:

- *A corner out past a thin end.* The two sides of a stroke's end, or of a
  1 px spur, are nearly parallel, and where they meet is far out: the broken
  ring's arcs each ended in a spike over the next arc, the outline
  illustration's in a 20 px² one over a line.
- *A corner behind a tip.* Sides that meet behind the point, out along both
  of them, drew a 1 px column's tip as a spike the other way, over the shape
  it stood on (chelsea, Logo).
- *Edges crossing into a junction* at a narrow angle, along a thin line's two
  edges, and either side of a gap in a stroke; and a fit pulling a 1 px
  U-shaped edge onto its neighbor (the rocket).

`findCorners` now skips a corner whose sides meet behind either of them (on
its own it changed no card feature and no node count). The rest is a check
after fitting: every fitted edge is flattened to a polyline (half a pixel a
segment along curves) and tested against the others near it on a 4 px grid,
touching at junctions not counted. An edge that crosses is fitted again only
around the crossing (6 px either way, or the whole curve piece when it is
short), at half the tolerance with no rounded corners and corners kept within
3 px of the pixels (`maxRounding: 0`), then a quarter, then as its pixel steps;
the pieces are cut from the curves already there so the rest of the edge stays
exactly as it was. Of about 9,100 edges in the nested traces above, 224 were
fitted again once, 14 twice, 12 needed their pixels, and none had to fall back
to steps along its whole length (which was the first try: the outline
illustration then took 1,540 nodes instead of 156). Line art is left alone:
ink on paper has no shape either side to overlap, and the check took the lemon
line art from 2,284 to 3,706 nodes.

Pixel steps cross nothing only where every edge ends on its pixel corner, and
`moveJunctions` and `bridgeFeet` move junctions off them (up to 3 px). The
photos above are enlarged by repeating pixels; enlarged smoothly (bilinear, as a
canvas draws), chelsea still overlapped by 12.4 px² in Illustration and 0.1 in
Logo *Tiled*: an edge drawn as its steps ran from the moved junction straight
back across its own steps, and a junction moved by exactly a pixel sat on a
neighbor's step. Now, before an edge is drawn as its pixels, its junctions go
back to their pixel corners and every edge ending there is moved with them (its
end node and handle, then checked again). On the three photos enlarged
smoothly, in Logo, Illustration and Outline art, nested and *Tiled*, that is 0
px² everywhere (before any of this, 40.7 nested and 62.6 *Tiled* on chelsea in
Illustration), with 2 to 10 edges a trace drawn as steps where they crossed, 4
to 15 junctions put back, and none drawn as steps all along.

`OVERLAP` in `invariants.testkit.ts` is now 0 px²: every fixture in the presets that cut shapes out, the
three photos, and chelsea enlarged smoothly (CI runs Logo and Illustration),
nested and *Tiled* (`INLAY_SLOW=1`: 82 of 82). That is what is checked, not a
proof: the check tests polylines half a pixel a segment, so two curves could
still cross between its points by less than that, and edges lying along one
line are never counted as crossing. Ends the last round moves are checked once
more, and any that cross are drawn as their pixels.

The check pauses (#371). Its first version ran each round over the whole trace
without a pause and entered a straight segment in every cell of its box: 60
diagonal stripes at 3200 px waited 3.1 s at a time in it (0.16 s before) and
took 7.4 s instead of 4.2. Now a segment goes in the cells along it (a run of
a chain's segments a cell), the grid is built once after fitting and kept
between rounds, each round looks only in the cells of edges fitted again, and
it all pauses every 65,536 segment pairs, 512 edges entered or 32 fitted
again. The longest wait in the fit is 0.2 s on the stripes, at most 0.55 s on
the halftones below (main 0.24 s), and the 3200 px stripes test in
`pause.test.ts` holds it under 0.5 s.

What it costs. `npm run score`: wrong pixels the same or 0.01 point better;
nodes on the outline illustration Logo 143 → 146, Illustration 156 → 161,
Outline art 166 → 171, Poster 919 → 933; the painted drawing's Illustration
105 → 108 and Poster 445 → 447; the badge's Illustration and Outline art
162 → 163; the rest unchanged. `score:detail`: the benchmark's
match the same (98.83%, still life 98.51 → 98.50, fox 99.04 → 99.03; thin
≤4 px 74.3 → 74.4, ≤2 px 66.1 → 66.0) with 1,025 → 1,039 nodes a trace (still
life 3,938 → 4,028, wordmark 128 → 144, the most). The feature card keeps one
fewer in Logo and Illustration on q72 (a blue line by a block, kept before only
because an overshooting corner bridged a JPEG break) and in Poster on q45 (a red
line), and one more in Poster on q45 (ink on paper). Time, on a shared
machine (best of two runs of the median of five): 24 traces at 640 px, the
three photos and three fixtures through a JPEG in Logo, Illustration, Outline
art and Poster, took 1% longer over all, each between 9% faster and 15% slower,
the spread of repeat runs. At 3200 px (two runs each), a halftone of 8 px dots
through a JPEG in Logo 69.0 and 67.5 s → 68.4 and 68.5, one of 12 px dots in
Illustration 59.6 and 57.4 → 60.9 and 57.5, the stripes 4.2 → 4.4; peak memory
the same within the noise (1.3 to 1.5 GB for the 8 px halftone either way,
1.1 GB for the 12 px one).
Those halftones wait up to 4 s at a time in finding regions, before and
after: that is not this, and is left for another issue.

**Small marks kept by how they stand out, and the clean-up in source pixels (10 December 2026, #362, #354).**
On the `score:detail` card, three clean-up steps lost most of what was lost at
1× (Illustration's PNG: `despur` 52, `mergeSpecks` 23 of 117): a dot, an eye
or a hairline was judged by its size and its palette color alone. A hairline
thinner than a pixel labels as dashes, the pixels it crosses at their middle
in its color and those at a corner in the paper's, and each dash went as a
spur or a speck. Three changes, measured one at a time:

- `standsOut`: a small piece is a mark when everything `REACH` (2) pixels out
  is one color (or its own, a next dash) and its most different pixel is
  further from those pixels' mean than 0.04 OKLab and 4 times their spread
  (0.06 at first; a leaf's veins blurred by a 2× enlargement measure 0.049 to
  0.055). A JPEG's strays lie by an edge, where that far out is another
  color, or in a fill whose noise they are. In a JPEG the step is 0.15: at 0.06 the
  benchmark's badge kept eleven 2 × 2 specks of chroma in its dark navy (24
  nodes, 0.01 points worse); from 0.15 none, and the card's JPEGs keep as
  many features as at 0.08. `despur` leaves such a piece, `mergeSlivers`
  keeps one of up to 64 px, and `mergeSpecks` keeps one as long as a speck is
  wide (`speckle`), or a dot whose area, each pixel near it counted for its
  share of the mark's color, is a sixteenth of a speck's (1.5 px at least;
  a curve since December, below).
  Both are measured at the size the mark is traced at, not grown with the
  enlargement (below), so enlarging never loses a mark.
  Raising Speckle still clears dust and lettering (the outline test's gray
  letters go at 30). At a thirty-second, Logo's card keeps 156 / 111 / 113
  instead of 135 / 99 / 99 (2 px dots and the eyes of 17 px faces), the
  benchmark is unchanged, but Speckle 30 no longer clears those letters; left
  at a sixteenth.

  **A curve for the dot floor (Dec 2026).** A share of the speck makes the
  floor grow as `speckle`², so the default's dots and the letters cleared at a
  raised Speckle pull one share two ways. The floor is now `speckle`^2.5 / 90
  px (1.5 at least): 2 px at Logo's 8, as a thirty-second, and 35 px at 25,
  past the letters. The outline test's gray letters clear from:

  | Floor | Letters cleared from Speckle |
  | --- | --- |
  | a sixteenth | 23 |
  | a twenty-fourth | 28 |
  | a thirty-second | 33 (past the slider's 32) |
  | `speckle`^2.5 / 90 | 25 |

  Logo's card keeps 179 / 144 / 139 of 224 (PNG, q72, q45) instead of
  160 / 132 / 125: dots on ink, on paper and white on ink 9 → 12 each in the
  PNG, and the eyes of 17 px faces 4 → 14, 0 → 7, 1 → 7; the file is 5–8%
  larger (52.8 / 50 / 47.1 KB to 56 / 52.5 / 50.8), the paths 350 / 342 / 324
  to 387 / 373 / 366. Illustration's card is unchanged (its speckle is 4, where
  the two floors are both 1.5), Poster's PNG keeps 2 more (76 to 78), and at
  `--scale 2` nothing moves. `score`, `score:bench` and the benchmark half of
  `score:detail` give the same numbers; `score:photos` the same mean error,
  with one more path on two of the three photos (Poster 240 to 241 paths and
  185.0 to 185.1 KB on average).
- `joinDashes`, before `despur`: a paper pixel with two separate pieces of one
  color among its eight neighbors, mostly paper round it, and itself at least
  0.2 of the way to that color, joins them, strongest first. Only pieces of up
  to 24 px (grown with the enlargement) with nothing but paper beside them: otherwise it joined the blends
  along an anti-aliased circle's steps into a sliver (the overlap fixture,
  0.01 points). Only in an image saved without loss: on the benchmark's
  JPEGs it grew bumps on letters (the badge 0.04 points worse, the weather
  icons' thin match 75.9 to 69.0 before the size limit). It adds 8 to 9 features on the
  card's PNG.
- The same gate in Poster's photo clean-up: the card keeps 15 more, and the
  three test photos come 9.03 to 9.01 closer, 232 to 240 paths, 182.8 to
  184.1 KB.

Then the clean-up's sizes went into one table in source pixels (`CLEAN_PX`:
the speck floor, the dot floor, the largest piece judged, how far round a
mark is looked at, sliver width, how long and wide a line drawn on a shape
is), grown by `sizesAt(scale)`; `speckle` grows with them, and the app now
passes `scale` for every preset (it passed it only for Logo, Illustration
and Outline art, or ink with gap closing). And `lossless` is judged as before
the enlargement: the card's clean PNG enlarged 2× was 97.0% solid a pixel in
from each edge, under the 99% a JPEG is told by, and 99.3% three pixels in,
so a pixel is inside there when it is the same color 1 + 1.5 × (scale − 1)
pixels each way (rounded up).

Only for flat art, though. Grown 2×, Poster's card lost 31 of 336
features (photos keep a spot by its size, so a doubled speck size took
them), and the benchmark's lemon line art 0.24 points (97.96 to 97.72, thin
≤4 82.5 to 79.8: ink has no stand-out gate). Both keep their sizes in the
pixels traced, as before; so does Centerline's speck size.

Features kept of 224 on the card, png / q72 / q45, and the benchmark's mean
(all / thin ≤4 / thin ≤2, nodes):

| | Logo | Illustration | Poster | Benchmark |
|---|---|---|---|---|
| 1×, before | 88 / 76 / 76 | 107 / 84 / 85 | 67 / 73 / 56 | 98.83 / 74.1 / 65.7, 1,007 |
| 1×, after | 137 / 99 / 99 | 169 / 119 / 118 | 76 / 78 / 57 | 98.83 / 74.1 / 65.7, 1,007 |
| 2×, before | 144 / 120 / 113 | 159 / 130 / 123 | 113 / 105 / 113 | 98.92 / 74.3 / 66.0, 3,243 |
| 2×, after | 166 / 123 / 111 | 167 / 124 / 120 | 117 / 105 / 113 | 99.03 / 75.6 / 68.3, 2,117 |

`npm run score` is unchanged to the pixel, and so is the benchmark at 1×
(the gate is 0.15 in a JPEG, and the benchmark's inputs are JPEGs). At 2×
the benchmark now keeps fewer JPEG specks: the badge 3,075 to 878 nodes and
98.34 to 98.78, and the lemon is as it was (97.96). With the marks' floors
grown with the enlargement (the first try), the card at 2× kept less than at
1× (Logo 126 / 103 / 98, Poster 90 / 80 / 98). Now 2× keeps more than 1×
everywhere but Illustration's PNG (167 against 169: Chromium's enlargement
blurs its 0.75 px lines and smallest text below what the score counts, before
the clean-up), and more than before on Logo and Poster; Illustration's JPEGs
keep 6 and 3 fewer than before, and Logo's q45 2 fewer. A noise factor of 3
instead of 4 brings those to 126 / 123 and 115, but adds 26 to 35 paths to
the card's JPEGs at 1× for 1 to 3 features: left at 4.

Is 2× fine detail still needed (#362)? At 1× the card's Illustration PNG
takes 1.4 s, at 2× 3.1 s, for 2 fewer features (Logo's: 2.7 s for 28 more); the
benchmark at 2× matches 0.20 points better (still life 98.63 against 98.51)
for twice the nodes and 2.4 times the bytes (80 KB against 34 a drawing),
in 3 to 4 times the time (still life 14.6 s against 4.2). Left on: what it
still buys is the benchmark's soft JPEG edges, and Logo's smallest dots. Still lost
at 1×: Logo's dots under 4 px of area and the eyes of 17 px faces (its
floor), a 0.8 px brow beside an eye (the eye is in its ring), white text on
green under 12 px (labelling), and lines a JPEG's smoothing takes out first
(`smoothed`, 21 to 26 on q72 and q45).

**The eyes of small faces, beside their outline and blurred (10 December 2026).**
The app's pumpkin-patch sample (1073 × 1600, WebP) has hay-wagon riders with
faces 17 px wide and a cider-stand man with one 14 px wide, eyes 1–2 px.
Fine detail (2×) drew fewer of their eyes than 1×, and some in green or orange.
Following 19 eyes, brows and mouths through the clean-up (the stage hook, and
each speck's decision logged) found four causes, all in `mergeSpecks`:

- *A third color in the ring.* `standsOut` wanted everything 2 px out (4 at
  2×) to be the one host. An eye a pixel or two from the hair, a brow or the
  face's outline met them there: another dark ink (the outline's `#010000`
  beside the eyes' `#231c12`), or that ink's blend with the skin. And a shade
  of the skin (the boy's hair, a blend 0.12 off) stopped it as surely as an
  edge. Now, in flat art, a ring color within 0.12 of the host's
  (`HOST_NEAR`) counts as the host, and one at least a quarter of the way
  from the host to the mark (`INK_SIDE`) is the mark's own kind and is passed
  over, while the host is most of the ring and that color touches the mark
  nowhere, not even at a corner. The corner rule came from the snow-caps
  test: a blend at the tip of a cream wedge in orange was kept as a mark and
  fitted to nothing. Nor is a mark passed over beside an ink it is a smudge
  of: less than 0.7 of the way from the host to it (`SMUDGE`), within
  `between`'s tenth, with no pixel 1.2 times as far from the host as its own
  color (`DEEPER`, a blurred eye's core). A 2 × 2 gray 1 px under a navy bar
  was kept at Speckle 4 and 8 without it; at 0.6 or 0.8 the pumpkin lost an
  eye, and without the core the stand man's left eye at 2× (`#231c12`, 0.77
  of the way to black) went. `despur` and `mergeSlivers` judge marks by the
  same rules: `despur` took the right-hand rider's 1 px left eye at 1×
  without them.
- *A core and its blends.* Blurred, an eye is a dark core of a few pixels in
  a ring of mid-tones the palette has for hair and shirts (`#a4551e`,
  `#be722e`, `#455d3f`, `#aab59d`, each a blend of the dark and the skin
  within `between`'s tenth). Smallest first, the core joined the nearest of
  them, so the eye was judged, and kept, in that mid-tone. `keepGlints` now
  runs on flat art too: a group of touching specks inside larger regions
  takes its core's color when the core is 0.25 from all of them (`MARK_CORE`,
  as a letter), and only the pieces that are blends of the core with them
  join it. On the card (before the corner rule above) it added 5 / 5 / 15
  features to Logo at 1× and took 46 / 62 / 9 paths off what the rest adds.
- *The wrong color.* A mark kept in a mid-tone is drawn in the ink nearest its
  most different pixel, when that ink is further from the color round it
  (`toInk`); its pixels at least halfway to the ink take the ink, the rest the
  host's. Not when the ink's pixels would be under 1.5, nor, for a line kept
  for its length rather than as a dot, shorter than that length: at Speckle
  25 a 30 px line with a 2 px dark end became a 2 px dot, merged the next
  pass. (A shape in that ink touching it is ruled out by the corner rule.)
- *Judged again.* An eye kept in one pass was lost in the next: blends round
  it had merged into the skin since, and its ring varied more (the boy's right
  eye 0.398 from the ring against 4 × 0.101), or held a new color. The ring is
  now read from the labels as they were before the first pass, except that
  a color of no kind above that has merged into the host since is the host:
  a stray green pixel beside an eye had stopped it at every pass. Keeping a
  mark once found, instead, kept the pale dashes of hairlines too, and the
  thin-line pass then drew Logo's 0.5 and 0.75 px lines in their paler color
  at 2× (q72 29 to 22 lines).

The pumpkin's 19 features (dark: drawn darker than L 0.45 within 1.5 px):

| | Illustration 1× | Illustration 2× | Outline 1× | Outline 2× | Logo 2× |
|---|---|---|---|---|---|
| before | 15 | 10 | 16 | 10 | 11 |
| after | 17 | 19 | 18 | 19 | 19 |

Paths and bytes there: Illustration 3,208 to 3,256 and 731 to 738 KB at 1×,
3,209 to 3,285 and 1,296 to 1,307 KB at 2×; Outline art 2,201 to 2,247 (556 to
561 KB) and 2,208 to 2,305 (945 to 965 KB); Logo at 2× 1,818 to 1,919 (832 to
845 KB). The card keeps, png / q72 / q45: Logo 179 / 144 / 139 to
189 / 156 / 148 at 1× and 185 / 144 / 126 to 191 / 152 / 138 at 2×,
Illustration 187 / 148 / 138 to 191 / 156 / 148 and 186 / 154 / 134 to
190 / 158 / 140 (17 px faces 14 / 9 / 9 to 18 / 14 / 10 at 1×), for 1–12%
more paths and 2–8% more bytes; Poster is as it was (photos keep the old
rules). `score` moves by 1–2 nodes, `score:photos` not at all, and the
benchmark's mean stays 98.83% (lighthouse 99.51 to 99.50 and 445 to 459
nodes, still life 98.49 to 98.50); at 2× its mean is 99.03% either way, the
lighthouse 1,026 to 1,081 nodes. Raising Speckle still clears the outline
test's gray letters from 25. Still lost: the stand man's face at 1× (his
right eye a dot of 1.2 px, under the 1.5 px floor; his left eye and brow too
in Illustration), and a brow or nose kept in a mid-tone nearer its darkest
pixel than any ink is (the girl's green brow at 2×).

Then small images (review of #384). The app enlarges every image under 512 px
to 1024 px, up to 8×, with a blur of half the factor, Fine detail or not, and
the sizes grew with that too: ×64 for an area at 8×. `score:detail --small N`
now shrinks the card and the benchmark's images to N px and enlarges them as
the app does. Features kept of 224 (Logo, then Illustration, png / q72 / q45),
the benchmark's mean, and the trace time of a 128 px image of 225 letters at 8×
(Logo, median of three):

| | main | sizes grown fully | grown at most 2× | as traced past 2× (shipped) |
|---|---|---|---|---|
| Card from 400 px (2.56×) | 46 / 32 / 33, 50 / 22 / 27 | 38 / 29 / 29, 40 / 17 / 20 | 41 / 32 / 31, 44 / 21 / 24 | 49 / 34 / 33, 52 / 22 / 27 |
| Card from 256 px (4×) | 10 / 8 / 6, 7 / 4 / 1 | 4 / 5 / 5, 3 / 4 / 1 | 5 / 6 / 7, 6 / 6 / 1 | 10 / 8 / 6, 7 / 4 / 1 |
| Benchmark from 400 px | 97.71, 1,777 nodes | 97.82, 1,016 | 97.84, 1,075 | 97.71, 1,777 |
| Benchmark from 256 px | 94.71, 2,372 nodes | 96.40, 1,136 | 95.26, 1,615 | 94.71, 2,372 |
| Benchmark from 128 px | 86.65, 2,748 nodes | 85.76, 1,040 | 86.80, 1,776 | 86.65, 2,748 |
| 225 letters from 128 px | 2.6 s, 999 paths | 5.0 s, 168 | 1.9 s, 418 | 2.3 s, 1,008 |

Grown, the sizes cleared what the blur had left faint and soft: a 96 px icon's
3 × 2 red mark across a blue and white edge went (kept on main at 8× and at
5×), the card lost veins and red lines, and the wordmark from 128 px matched
8.5 points worse; the benchmark's JPEG specks went too, which is why its mean
from 256 px rose. Growing them at most 2× still lost card features at every
size measured. So the sizes grow only up to 2× (`GROWN_MOST`, Fine detail's
enlargement); past it they stay as traced, as on main, and small images trace
as they did, with the marks that stand out kept (the card from 400 px keeps
3 more than main with Logo, 2 more with Illustration) and the 2× numbers above
unchanged. The lossless judgment keeps its full radius: the app's blur leaves
the card and the benchmark read as lossy at every small size, as on main, and
a clean icon or the letters read as lossless at 8× (12 px each way), which
took them no longer (the letters 2.3 s against main's 2.6, Illustration 3.7
against 4.3). The card's small traces took 17.0 s against main's 18.3 from
128 px and 19.4 against 18.4 from 400 px (median of three, within the runs'
spread).

**A wider face test, before tuning the blends (10 December 2026).** The ring
thresholds above were tuned on one poster and the card's twelve faces, all one
skin on one blue panel. Before changing how a blend of the ink and the skin
picks its color, `score:detail` gained two parts, and a second judgment: a
kept feature has the *right color* when the color most of its traced pixels
take is within 0.1 (OKLab) of its ink, not a third color a blend landed on.

- `--part faces` (on by default): five generated sheets, one per skin (light,
  medium, tan, brown, deep), each with paper, navy, green and a tile near the
  skin, and in each tile faces 10, 14, 18, 26 and 38 px wide, outlined or with
  hair, eyes 1 to 3 px (the 14 and 26 px faces' eyes touching the outline or
  the fringe), brows 0.9 to 1.6 px and mouths: 920 features, PNG and JPEG q72
  and q45. The card is unchanged (189 / 156 / 148, 191 / 156 / 148,
  78 / 78 / 57).
- `--part marks`: 58 eyes, brows, noses and mouths placed by hand on the
  samples (`scripts/fixtures/face-marks.json`): the pumpkin poster's five
  hay-wagon riders, tractor driver, cider-stand man and family (52), the night
  window's reader and bear (6), at 1× and 2×.

Main's tracer (0.17.1), faces kept / of those the right color, of 920:

| | 1× png | 1× q72 | 1× q45 | 2× png | 2× q72 | 2× q45 |
|---|---|---|---|---|---|---|
| Logo | 440 / 426 | 399 / 351 | 364 / 264 | 592 / 547 | 431 / 381 | 423 / 374 |
| Illustration | 466 / 451 | 431 / 367 | 395 / 279 | 618 / 562 | 452 / 394 | 429 / 378 |
| Outline art | 466 / 451 | 401 / 339 | 375 / 265 | 620 / 564 | 447 / 389 | 418 / 367 |

At 1× the 10 and 14 px faces keep 12–30 of their 200 and 160 features (eyes
of 1 and 1.5 px), and eyes touching the fringe 1–11 of 80; at 2× the eyes at the fringe keep
31–40 and the 14 px faces 28–68. The deep skin keeps 32–38 of 184 as PNG but 5–10 as JPEG at 1× (6–19
at 2×): there its ink, the outline and the face merge, and Logo's q72 trace
draws the faces blank. Wrong colors are mostly the hair's: on the brown sheet
(hair `#4a2c18`, 0.12 from the ink) 14–15 of 95–103 kept features at 1× PNG and
43–68 of 88–104 as JPEG come out in it, and on the light sheet some in its
brown hair `#7a4a26`; as q45 the tan sheet's features land on a dark brown
`#4c2b14` (29–34 of 93–101). Only one generated feature came out green (light skin
on green, q72). So the sheets show eyes taking the hair, not the background.

The marks, kept / right color:

| | Logo 1× | Illus. 1× | Outline 1× | Logo 2× | Illus. 2× | Outline 2× |
|---|---|---|---|---|---|---|
| Pumpkin (52) | 45 / 45 | 45 / 45 | 43 / 43 | 48 / 48 | 44 / 41 | 42 / 39 |
| Night window (6) | 5 / 4 | 6 / 6 | 6 / 5 | 5 / 4 | 5 / 5 | 5 / 5 |

The green fringes are there at 2× in Illustration and Outline art: the girl's
right brow and the stand man's right eye in `#455d3f`, the boy's right brow in
`#4a6342`, each a blend of the dark and the skin that the palette's green
took. Still lost at 1× by every preset: the stand man's brows and left eye;
Illustration and Outline art also drop the man's and the boy's left brow and
nose at 1× (kept at 2×), and at 2× the girl's left brow, the boy's right
eye, and the right-hand man's left eye, left brow and nose. The reader's brow comes out in the night sky's
`#1c2245` with Logo, and her lips (in their own red) are lost at 2×. The
generated faces trace in 1.4–2.2 s a preset and input (about 20 s for the
part); the marks take about 4 minutes at both scales, mostly the 2× traces
(21–34 s each).

**Lines thinner than a pixel, from the profile across them (10 December 2026, #364).**
A pixel is labelled with the color that covers most of it. A line under a
pixel wide covers most of none, so the labels have it in dashes or not at
all, and everything after the labels (the marks that stand out, above, and
`faintStrokes`) could only rescue what they had: on the card a 0.5 px ink
line was lost at `label` in a PNG, and a kept line was a whole pixel wide
whatever it was drawn at. But the pixels still hold the line. Across a line
of width *w* and color *C* on a flat color *B*, the pixels' differences from
*B* sum to *w* × (*C* − *B*): a 0.5 px line through the middle of a row
makes that row half ink, and one across two rows makes each a quarter. Taken
down a column, the same sum holds at any slant once it is added along the
line (the column crosses 1/cos more of it, and the line passes 1/cos fewer
columns per pixel of its length).

So after the clean-up, and after the faint strokes, the tracer reads the
image once more (`packages/inlay/src/ridges.ts`), as it was given: smoothing
is what took these lines out of the JPEGs. Each pixel is tried as the middle
of a profile down its column and along its row: a core of a few pixels
between two pairs of pixels with one label and one flat color. The core's sum
less that color is the profile's integral, and its centroid the line's
middle, between pixels. Profiles in step from column to column link into a
line; pieces end to end join, and further apart (16 px) when the line still
shows in every pixel between, which is how a slanted line gets past a JPEG's
8 px blocks. A line must be long (5 px, 9 in a JPEG), steady, and not
wander. Its color is the palette's that the integral points toward; of
several that way, the nearest to what it lies on, which draws it widest (a
pale wide line and a strong thin one sum the same, and the strong thin one
is the rarer drawing), so long as the line's strongest pixel is one that
color could give. The width follows: sum ÷ length ÷ the colors' distance.
The pixels down the middle take the label, 4-connected and one pixel wide,
so the regions, junctions and nesting are all as for any shape; then a
region that is one thin line's pixels and nothing else gets the line's own
edges: its middle fitted once and moved half the width to each side, as one
closed loop when nothing else touches it, or each edge set onto that offset
where another shape does.

It stays a filled shape. The issue's idea was strokes on top, and that is a
second output model: ADR 0009 has every shape whole on its host and each
edge shared, *Tiled* has to cut each one out, and the app's edits, cutters
and stickers all take filled paths. A line that is a region with a
measured width is none of that: one more shape, nested on what it crosses,
its outline the one chain both it and its host (in *Tiled*, the hole) use.
`invariants.fixtures.test.ts` has a hairline card for it (level, slanted, curved,
crossing, on two colors; clean and through a JPEG; nested and tiled). So no
new ADR. Labelling by coverage (splitting a pixel between two labels) was
the other candidate, and fails for the same reason the labels do: there is
no region to cover.

What a JPEG needed, each found on the benchmark's still life, where the
first version cost 0.06 points:

- No new colors. Ringing beside an edge is a faint line of no color the
  picture has; without loss a line toward no palette color is drawn (a red
  hairline, 1 px in the blend that shows), in a JPEG it is not.
- A profile's peak is at least a quarter of the strongest step within 8 px
  across from it: ringing is a few percent of its edge.
- The nearest color that fits, not the best fit: scoring the fit drew a
  green vein in cream and red lines in skin.
- A stretch that still shows 6 px past its end, over the same color, is a
  piece of something the profiles cannot follow, and is not drawn. The
  painted figure's 3.5 px outline between two near shades came out as 31
  dashes before this.
- A line's strongest pixel is at least 0.45 of its width in its color (of
  the whole color from 2 px up): half is the least a line gives the pixel
  under its middle, lying evenly over two. A soft outline several pixels
  wide sums like a narrower line in a stronger color (that outline, 3.5 px
  of a faint shade, as 2.3 px of the leg's near-black) and has no pixel that
  strong, so it is left to *Keep painted outlines*, and the painted figure
  traces as before. What cannot be told apart is two pixels of a shade
  exactly halfway to a palette color: that is, pixel for pixel, a 1 px line
  of that color across two columns, and it is drawn as one. The synthetic
  leg in `outlines.test.ts` had exactly that for its outline; it is 4 px
  wide now, as a brush leaves it, and the test is otherwise as it was.
- Saved without loss, a line whose pixels are wholly its color is one the
  labels had and the clean-up folded by choice (a near-black line between
  two dark shapes, `inlay.test.ts`); it is not brought back.
- A line the labels draw is theirs, at the pixel's width, and so is one they
  draw in part that measures wider than 2.4 px. Taking over a line the
  labels drew whole, to draw it at its measured width, made a smaller file
  (the card's Logo PNG 49 KB against 53) and lost lines the labels had: the
  red hairlines in Illustration at 2×, a 3 px vein at q45, a blue line from
  400 px. Removed: against main no feature of the card is lost now, in any
  preset, input or size below.

| Card, kept of 224 (PNG / q72 / q45) | Logo | Illustration | Poster |
|---|---|---|---|
| 1×, before | 137 / 99 / 99 | 169 / 119 / 118 | 76 / 78 / 57 |
| 1×, after | 160 / 129 / 110 | 187 / 149 / 134 | 76 / 78 / 57 |
| 2×, before | 166 / 123 / 111 | 167 / 124 / 120 | 117 / 105 / 113 |
| 2×, after | 185 / 154 / 126 | 186 / 155 / 133 | 117 / 105 / 113 |
| From 400 px (2.56×), before | 49 / 34 / 33 | 52 / 22 / 27 | 26 / 28 / 22 |
| From 400 px, after | 87 / 65 / 62 | 88 / 35 / 38 | 26 / 28 / 22 |
| From 256 px (4×), before | 10 / 8 / 6 | 7 / 4 / 1 | 4 / 2 / 2 |
| From 256 px, after | 14 / 25 / 20 | 12 / 6 / 3 | 4 / 2 / 2 |
| From 128 px (8×), before and after | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |

| Illustration at 1× (PNG / q72 / q45) | Before | After |
|---|---|---|
| Ink hairlines on paper (30) | 24 / 20 / 20 | 30 / 25 / 24 |
| Veins on green (30) | 23 / 6 / 6 | 30 / 25 / 16 |
| Blue lines (12) | 9 / 9 / 9 | 11 / 10 / 10 |
| Leaf (11) | 10 / 1 / 1 | 11 / 6 / 2 |
| Paths | 441 / 361 / 378 | 407 / 387 / 389 |
| KB | 62.3 / 50.3 / 52.4 | 57.8 / 51.9 / 53.7 |

| Benchmark (all / ≤4 px / ≤2 px, nodes) | Mean of 8 | Still life |
|---|---|---|
| 1×, before | 98.83 / 74.1 / 65.7, 1,007 | 98.51 / 79.6 / 58.1, 3,811 |
| 1×, after | 98.83 / 74.2 / 66.0, 1,018 | 98.52 / 80.0 / 60.5, 3,885 |
| 2×, before | 99.03 / 75.6 / 68.3, 2,117 | 98.63 / 84.5 / 70.4, 7,084 |
| 2×, after | 99.03 / 75.6 / 68.6, 2,137 | 98.64 / 85.2 / 72.6, 7,191 |
| From 400 px, before | 97.71 / 42.4 / 25.5, 1,777 | 95.73 / 46.8 / 16.4, 7,696 |
| From 400 px, after | 97.72 / 42.7 / 25.9, 1,782 | 95.78 / 49.4 / 20.2, 7,737 |
| From 256 px, before | 94.71 / 17.3 / 8.9, 2,372 | 88.98 / 24.7 / 12.6, 11,686 |
| From 256 px, after | 94.72 / 17.6 / 9.4, 2,385 | 89.03 / 27.5 / 16.4, 11,789 |
| From 128 px, before and after | 86.65 / 12.4 / 11.0, 2,748 | 72.09 / 11.8 / 10.9, 10,782 |

The benchmark moves little because it has little to find: its thin
structures are mostly 2 to 4 px wide, which the labels draw, and only the
still life (veins, stems) and the lighthouse (9 nodes) change at all.
`npm run score` is the same to the pixel but for the PNG badge (0.38% to
0.39% wrong, the same 110 nodes). Poster and the photos do not run it. The
pass costs about 5% of a trace at 1× and 8% at 2× (six images, with and
without, alternating in one process: 7.6 s to 7.9 s and 27.1 s to 29.1 s);
most pixels are skipped by one comparison with the pixels either side.

Small images (`score:detail --small`, as #384 measures them). The app
enlarges an image under 512 px to 1024 px, up to 8×, with a blur of half the
factor, and the pass's sizes grow with that: the profile's core, a line's
least length and its width are in source pixels. From 400 px and from 256 px
that finds what the blur left of the hairlines (the tables above; Logo from
400 px keeps 87 where it kept 49), in 5 to 6% more time (from 256 px, five
images: Logo 9.2 s to 9.7 s, Illustration 13.1 s to 14.0 s). At 4× a row of
5 px text is a gray smear in the pixels and comes out as a line, where it
was nothing or blobs; no feature counts it either way. From 128 px (8×) a
line is under a sixth of a source pixel, and what the pass found there was
the blur's tails between two marks: it joined separate hairlines, and a row
of faces, with hairs, for 3 features (Logo q45) and 4 to 10 paths. So it
runs only up to 4× (`THIN_MOST`), and from 128 px a trace is main's, path
for path, in main's time (Logo 14.6 s and 14.0 s, Illustration 25.2 s and
25.2 s over the five).

What is still lost. In a JPEG at q45 half the veins on green (16 of 30): a
0.5 px vein there is under the noise. Dots, which have no length to link
(vein dots on green, 0 to 3 of 18 in a JPEG). Lines on a gradient, on faint
shading, or between two different colors (a hairline along an edge has no
flat sides). And a 0.5 px slanted line measures 0.35 to 0.42 px here because
resvg draws it so (a hairline's coverage, not its area): the estimate is
right about the pixels.

Does this retire the special cases the labels grew for thin lines? Measured
by switching each off: `faintStrokes` still earns 4 features on the card's
q45 (Illustration 133 against 129, measured before the last changes) and 0.4 points of the still life's thin
match, for 12 to 16 paths; it stays, and runs first (found first, a thin
line gave it something to carry on from along a shape's edge, which cut
single pixels off the shape). The others (`boostLines`, `lineInk`,
`keepGlints`, `joinDiagonals`, the drawn-span exemption for slivers, the
contrast exemption for specks, the one-kind label rule) all act on lines
the labels have, a pixel wide or more, or on dots, and this pass is given
the labels after them; none was removed here. The exemption for long slivers
is the likeliest to go next: a line it saves is now found again from the
pixels when it is under 2.4 px wide.

**Faint thin lines kept through smoothing (10 December 2026, #363).** Logo,
Illustration and Outline art smooth a noisy image by themselves (above), and
that bilateral filter took out the card's faint veins: a 1 px vein 20 levels
lighter than its green is a minority in every window it crosses, close enough
in color to be averaged in, so three passes flatten it. Turned off, smoothing
gave the veins back but cost the still life (96.15 against 97.72 then). Now
`smoothSteps` first finds thin lines (`ridges`): a pixel darker or lighter
than both sides, 2 to 3 px out across it in any of four directions, by 8
levels of lightness at least and by half of how far apart the lightest and
darkest pixels within 3 px are (a JPEG's ringing beside a strong edge is a
faint line along it, but a small part of the edge's step), in a piece that
runs 6 px or more (a speck doesn't). Every distance grows with `scale`. Near
a line, a line pixel is averaged with line pixels only (along the line, so
its noise still evens out) and any other pixel with any other. Only lines
that stand out by at most twice the smoothing's strength (30 levels
unasked): the filter keeps stronger ones anyway, and taking them out of it
made the still life worse.

Features kept of 224 on the card, q72 / q45 (the PNG isn't smoothed, and
Poster doesn't smooth unasked, so both are unchanged), lost first at
`smoothed`, and the benchmark (mean / thin ≤4 / thin ≤2, nodes; still life):

| | Logo | Illustration | `smoothed` (Logo, Illustration) | Benchmark | Still life |
|---|---|---|---|---|---|
| 1×, before | 99 / 99 | 119 / 118 | 26 / 21, 26 / 21 | 98.83 / 74.1 / 65.7, 1,007 | 98.51 (98.514) |
| 1×, after | 114 / 101 | 130 / 125 | 15 / 12, 15 / 12 | 98.83 / 74.2 / 65.8, 1,014 | 98.50 (98.504) |
| 2×, before | 123 / 111 | 124 / 120 | 19 / 19, 19 / 17 | 99.03 / 75.6 / 68.3, 2,117 | 98.63 |
| 2×, after | 127 / 113 | 131 / 126 | 8 / 11, 8 / 10 | 99.03 / 75.6 / 68.4, 2,111 | 98.62 |

Most of it is the vein-on-green hairlines (Illustration at 1× 6 → 17 and 6
→ 13, Logo 5 → 17). The still life gives back a hundredth: a soft light line
where two tulip petals overlap is now kept and traced as a sliver of its own
(345 pixels lost, 240 gained). `npm run score` is unchanged but for two
fixtures: the outline illustration 0.01 points worse with one path fewer, and
the painted figure, whose faint trouser outlines are now partly traced:
Illustration 1.87% → 1.82% wrong in 119 nodes (from 86), smoothed 1.86% →
1.80% in 118 (from 82). `score:photos` is unchanged. Finding the lines takes
about 0.1 s a megapixel, and traces measured 0 to 3% slower (still life with
Illustration 3.76 → 3.78 s and 3.82 → 3.87 s on two runs; three logos 6.19 →
6.38 and 6.25 → 6.31 s).

Tried and dropped:

- *Line pixels left out of smoothing* (as `keep`), with no cap on contrast:
  the card kept 113 / 103 and 129 / 126, but the still life fell to 98.42
  (thin ≤4 79.6 → 76.1). Its leaves' veins are strong; smoothed, they were
  traced whole, and left raw, their thin ends labelled pixel by pixel and
  broke into pieces. Averaged along themselves with no cap, 98.38.
- *Other caps.* 25 levels kept half the gain (108 / 101, 124 / 121). 35 kept
  more of Illustration (133 / 126 at 1×, 137 / 126 at 2×), but Logo's q45
  fell to 95: the card has eleven colors for Logo's eight, and the stems'
  green took the veins' place. 45 and 60 cost the still life (98.47, 98.45).
- *Short pieces too* (any length, or 3 px): the vein-colored dots on green
  come back (`smoothed` 15 → 4), but the benchmark's mean fell to 98.77 (thin
  ≤4 72.6), and at 3 px the still life took 5% more nodes.
- *A wider look for ringing* (4 to 6 px instead of 3): the same or a feature
  fewer. A minimum of 6, 10 or 12 levels instead of 8: the same.
- *Both sides alike* (a line on one fill, not between two): the still life
  98.510 at 1× (or 98.513 asking more), the same at 2×, the card the same or
  one fewer. Within rounding, and it would drop the painted figure's
  outlines between two darks; left out.

Still lost at `smoothed`: the vein-colored dots of 2 to 4 px (dots are not
lines, and letting short pieces through cost the benchmark), the eye of a
14 px face, and 8 px text on green.

Small images. The app enlarges an image under 512 px up to 8×, blurred by
half the factor, and the test's distances grew with `scale`. Smoothing by
itself never starts there: `score:detail --small 256` and `--small 128`
(4× and 8×) gave the same output as main for every image, since the blur
leaves nothing that `noiseLevel` counts as noise (twelve inputs measured, all
under `NOISY`). Asked for (*Smooth painted shading*), on the card and five
benchmark images shrunk to 256 and 128 px, saved as JPEG q72 and enlarged as
the app does:

- at 8× (measured before #384's fixes), the test with its distances grown 8× found the blur's shapes: the
  weather icons went from 23 to 58 paths (97.51 → 96.49), the still life
  66.08 → 63.60, and finding the lines took 1.6 s a megapixel (a quarter of
  the trace). Distances grown at most 2× did worse (the still life 60.61, the
  badge 84.49 → 80.97 in 114 paths from 65), and at most 4× was mixed (the
  lighthouse 94.32 → 93.06, the fox 88.08 → 89.03);
- at 4× (on main after them), the card kept 2 or 3 more features and the still life matched 84.70
  → 85.43, but in 833 paths from 686, and the five traces took 14 to 15%
  longer on two alternating runs (18.1 → 20.8 s, 18.8 → 21.3 s).

So lines are looked for only up to 2× (`RIDGE_SCALE`, as `GROWN_MOST`): past
it a line a pixel of the original wide is enlarged and blurred wider than the
filter's 4 px reach, and the filter keeps it. Every small-image trace is now
the same as main's, asked-for smoothing included, and the numbers above (1×
and Fine detail's 2×) are unchanged. They were run again on main after #384's
fixes, with the same results.

**Exact shapes are chosen by drawing them, near the limit (#147).** The strict
limits on how far a shape may stray from its pixel edges (RMS 0.3 px, worst
0.85 px) stay, and a shape inside them is used as before. A shape inside
looser limits (0.5 px, 1.4 px) is now drawn as well as the free fit, and each
is scored by the area where it and the region's outline differ (`areaApart`
in `shapes.ts`: scanlines a quarter of a pixel apart, even-odd); the shape is
kept if it is off by no more than 0.9 of the free fit's. And a region taken
for a circle is also drawn as each regular polygon of 3 to 8 sides, of its
area and centroid, turned to the angle that fits it best; a polygon replaces the circle
only when it is off by less than 0.6 of the circle's area. That catches the
small hexagon: 5 to 8 px across, its corners are too blunt in pixels to find,
its moments are a circle's, and it came out round. Anti-aliased, it now comes
out a hexagon from 5 px; drawn with hard pixel edges it stays round under
about 10 px, where the pixels can't tell the two apart. Circles of every size
tried stay circles. The score: the outline fixture 2.02% to 2.00% wrong
(Logo; Illustration and Outline art the same 0.01–0.02 better), the PNG
overlap fixture 0.19% to 0.16% with Illustration, nodes unchanged
everywhere; Line art on the 3.2 px junctions 3.11% to 3.13%. Open Vectorizer
as a second benchmark in `score` is not done.

**Small marks are drawn from their pixels (Dec 2026, #147).** The rules above
still start from the pixel outline, and under about 20 px a star, a plus sign or
a notched shape came out a blob: corners need 3 to 9 px of side to be measured.
`drawn.ts` starts from the anti-aliasing instead. For a closed chain 14 to 180 px
long between two flat colors, each pixel along the edge is read as the share the
shape covers (`sharesOf` in `coverage.ts`), and the fitted curves are drawn and
compared with those shares. If they leave more than 0.01 px² of squared error per
px of outline, these are drawn too: the same curves with their nodes free to move,
polygons from 14 corners down, the same with every corner square, a circle, an
ellipse, regular polygons of 3, 5 and 6 sides and stars of 4, 5 and 6 points. Each is
moved until its coverage is nearest the image's (Levenberg–Marquardt, the
coverage worked out exactly from the polygon's sides, so moving one corner costs
only its two sides). The nearest wins, each of its numbers costing a little, more
in a noisy image; it replaces the curves only at under 0.7 of their error and if
each extra node earns its place.

`npm run score:shapes`, how far edges are off on average, Logo (before → after):

| | PNG | JPEG q90 | JPEG q72 |
| --- | --- | --- | --- |
| As it is | 0.122 → 0.061 px | 0.126 → 0.065 px | 0.143 → 0.067 px |
| Stars | 0.248 → 0.018 | 0.243 → 0.028 | 0.282 → 0.033 |
| Plus signs | 0.238 → 0.064 | 0.235 → 0.069 | 0.268 → 0.069 |
| 2× (Fine detail) | 0.121 → 0.067 | 0.131 → 0.068 | 0.137 → 0.068 |
| 4×, blurred (a small image) | 0.098 → 0.063 | 0.125 → 0.124 | 0.103 → 0.064 |

A picture enlarged first spreads each pixel into its neighbors, so there the
shares are averaged over blocks of its own pixels and the spread is taken back
out (`sharper`). Left alone, 2× came to 0.082 (PNG) and 4× was no better than
before. At 4× the q90 drawing is not taken for flat art in the first place, on
main as here, so nothing changes.

Elsewhere: the held-out images 93.50 → 93.52% (`fruit` +0.63, none lower), nodes
level; faces 4,252 → 4,264 features kept; `score:bench` 98.82 → 98.83% with as many
nodes; the outline fixture's Outline art 0.83 → 0.78% in 60 nodes from 80. The speed
check's six images take the same time. Two guards came from tests: a drawn shape
keeps to the pixels it was read from (a tip 2 px long reached over a neighbor on
the coffee photo), and an enlarged picture with hard pixel steps is left to the
fitter. A ring's hole under about 10 px across is still filled, by the speck
clean-up before any of this. Line art, photos and pictures drawn by hand
(`brushed`) are left as they were.

**Nearly straight lines snap to 0°, 45° and 90°.** People draw those with a
snap, but a fit to the pixels leaves them a fraction of a degree off, more
after JPEG: on the outline and junction fixtures about a third of the long
lines were under 1° from square (a 191 px edge 1.15 px out of level). A line at
least 8 px long and within 1° of horizontal, vertical or 45° is made exactly
that (`snapLines` in fit.ts), turned about its middle or about an open chain's
end, which stays fixed so the edge is still shared exactly; neighboring lines
in one direction become one line, and each node moves to where its snapped
lines meet (at most 1.5 px, else the line is left), turning the handle of a
curve beside it too, so a smooth join stays smooth. A needle whose two sides
snap level, opposite ways, is left as fitted, since no point is on both. Lines
either side of a junction that both snap pass through it, so they come out
collinear too. Exact shapes are not snapped (a regular polygon would stop being
regular), nor is the editor's Simplify, which refits what someone drew. The
badge's 43° and 47° sides are 1.7° and 2.3° from 45° and stay as drawn, which is
what set 1°. Wrong pixels are unchanged within ±0.02 points (`score`,
`score:photos`) and nodes the same or a few fewer (outline fixture with Logo,
330 to 328); files grow about 2%, since a snapped line through the mean of its
nodes rarely lands on a whole pixel. Near-parallel lines that
are not square are left alone for now.

**PolyFit's polygon-first corners would not help.** PolyFit (Dominici et al.
2020, MIT) fits a polygon to the pixels first, then a random forest picks a
curve or a corner for each run; people preferred it to earlier tracers on
low-resolution clip art. Its research code builds on Linux after small fixes
(Windows `dirent.h` and `cairo.lib`, MSVC-only syntax). It takes exact colors,
so the fixtures were rendered at 32, 64 and 128 px with every pixel snapped to
its palette color, traced by both, and compared with the clean art at 640 px
(skipping a one-pixel border). In black and white, PolyFit's home ground, it
got up to 7 times as many pixels wrong as Logo, never fewer (emblem at 64 px: 3.9% against
1.4%; badge at 128: 6.2% against 0.9%), used more nodes in all but two cases,
took 0.2 s to 7 min against Inlay's 20 to 100 ms, and crashed on an internal
check for 2 of the 18 inputs (on 6 of 12 in color, where it also leaves
pixel steps at three-color junctions). Part of the gap is that its outlines run
through the boundary pixels' centers, about 0.7 px inside a shape. By eye,
its corners are not better either: it rounds the emblem's top point that
Inlay keeps sharp and turns the round hole into a diamond. The one thing it does
better is keep some of the pinwheel's leaf tips sharp at 64 px, where Inlay
rounds them, since a corner's sides are measured 3 to 9 px out and a leaf at
64 px is barely wider than that. At 128 px both keep most tips. So nothing
from PolyFit is ported, and it stays out of `score`, as it needs a patched
C++ build.

**Soft shading becomes gradients again (#150).** A palette splits a smooth
shade into bands of flat tints: on a test drawing with two linear gradients
and a radial one (`shaded.svg`), Illustration drew 20 shapes and got 32.5% of
pixels wrong, since a band's one color is off by more than the score allows
across most of its width. With `gradients`, two regions are one shade when
their boundary is soft: across it, over three pixels, the image changes by
under 0.4 of the difference between their colors (a hard edge, even
anti-aliased, changes by all of it), or by under 10 levels, as JPEG blocks
alone make bands of close tints in a photo palette look hard. Each shade is
then fitted in closed form, in sRGB as SVG draws it: each channel as a plane
for a linear gradient (the planes' main direction is its axis), and the
color's main component as a + bx + cy + d(x² + y²) for a radial one, whose
vertex is the center, refined by Gauss–Newton; then up to five
stops along the axis or the radius (evenly spaced at first; see "Stops where
the color turns" below), as few as come within a level of
the best. It is kept when it at least halves a flat color's error and is no
more than 10% worse than the bands; a neighboring region the gradient draws
at least as well as its own color then joins (a band whose edge was too
short to judge, or a lighter speck on the shade's anti-aliased rim). On the
test drawing Illustration then draws 6 shapes with 0.19% wrong and 61 nodes
(from 397), and Poster 7 shapes for 1,540 nodes down to 93; every other
fixture traces the same with it on. On the three photos Poster's error is
unchanged (10.41 to 10.43), with 3% fewer shapes and 70% more time, so
Poster and Logo leave it off. It came only with stacked shapes until December
2026; now Illustration and Outline art draw it cut out too, and it has its own
setting. In `trace()` it is an option, off by default.

**A faint background is one shape.** AI-made logos often sit on a near-white
background with a vignette too slight to see, about 25 levels from corner to
corner. Pale tints (a light fill on white is that close too) split it into
three or four ragged bands, which on a dump-truck logo made a third of the
SVG. Logo, Illustration and Outline art now join neighboring regions whose
colors are within 0.07 of each other in OKLab (closer than the peak walk
tells apart) when the image passes between them without an edge: across at
least half of their boundary it steps by under 0.4 of their colors'
difference, both over three pixels and between the two pixels themselves (so a
line one pixel wide still counts as an edge), with no allowance for noise. A
pale fill on white steps by its whole difference, so it stays. The joined run,
if its shades span no more than 0.1, takes its commonest color, and its edges
are fitted without sub-pixel placement, which would read the blend against that
color rather than the band's. It stays flat in Illustration too: a gradient
over the truck's vignette, which isn't one straight ramp, drew some band over
10 levels off, and letting faint shades skip the per-band check would also
smear a close pastel shape into a soft background. With your own palette it is
off, as every color there was chosen. On the truck, Logo went from 107 to 63
KB and Illustration from 126 to 71 KB, the background one shape and the truck
unchanged pixel for pixel.

**Blurry flat art is solved for, not sharpened.** A soft photo of a printed
logo traced with a pale band around every shape: each edge is a ramp, and the
ramp's middle is nearest some third palette color. Everything that works on
the ramp itself failed on the test image, a dump-truck logo (Nov 2026).
Unsharp masking and Richardson–Lucy sharpened the grain and kept the band; a
color shock filter made hard edges but turned the band solid; growing regions
from the flat areas lost the thin trim; giving each edge pixel the nearer of
the colors either side lost the halo and left ragged shapes; Real-ESRGAN and
Restormer (defocus deblurring; tested only, its license is academic) barely
sharpened it. `deblur` (*Remove blur*) fits a model instead: the map of a few
flat colors that, blurred as the image was, best matches it, at the least
boundary. The blur is measured per edge (contrast ÷ steepest slope ÷ √2π) and
pooled into a map by block medians, since a photo taken at an angle is sharper
on one side (the truck: 3.5 px across the middle, 7–8 at the left); the
colors are the commonest of the flat areas, plus any no blend of two of those
explains (a pinstripe's). The search starts from each pixel's nearest color
and flips pixels one at a time, down the picture and back up, wherever misfit
plus boundary drops, then re-reads thin areas of a color two others blend to
as those two: a line thinner than the blur fades to the blend's color and is
first read as a wider line of it, which no single flip gets out of. Only a
line running through one color is re-read so. A strip between two different
colors can as well be the wider, duller strip it was first read as, and under
a blur nothing tells the two apart: the truck's cab-gray strip between the
orange trim and the navy rim came back as a pale hairline until this was the
rule. The map
that comes out is right about where the shapes are and wrong about their
edges in the small: its pixels step along every slant, and a photo of print
has a texture of its own that the search fits faithfully, rippling each edge
by a pixel or so every few pixels. Charging more for boundary did not help
(the ripple is in the photo, so straightening it costs misfit, and a cost
high enough to pay for that takes the thin detail first). Under a blur the
photo cannot place an edge to better than a share of the blur anyway, so
the edges are cleaned up as geometry: every boundary between two areas is
walked, cut at its corners, and smoothed along its length by as much as moves
no point further than 0.6 of the blur there (less beside a thin area). A
straight edge comes out straight. Two things had to be right. Smoothing a
curve pulls it inwards, so what a pass takes off is smoothed and put back,
and an amount of smoothing is used only where that pull is under half a
pixel; without this every round shape shrank by up to the tolerance (the
fixtures' wrong pixels went up three- to five-fold). And a corner is where
its two sides, run on as straight lines, meet: the search rounds it off, and
ending each side at the rounded point bends the whole side towards it.
Smoothing still leaves a slow wobble in, a pixel or two over a hundred, and
under a heavy blur the lumps the search drew. So a stretch that one line fits
to within what each of its points may move, and that bows off the line by
under a quarter of a pixel, is drawn as that line, and two such lines meet
where they cross: over half the truck's boundary length. The lines are better
placed than the corner found before them (drawing them through that corner
instead doubled the icons fixture's wrong pixels), and two runs that meet at
under 0.3 rad, or bow the way they turn, are a curve drawn as chords and stay
smoothed (a wheel arch came out a polygon without that). Placing each edge
from the photo's own ramp afterwards was tried and dropped: on a blurred
circle the smoothed edge was already within 0.12 px of true (rms), and the
refit made that 0.10 with a pull inwards on curves. The
picture is then drawn along those boundaries at twice its size and halved,
for anti-aliased edges. Slivers no more than two pixels wide, left where
three colors' ramps cross and read as gaps between shapes, are given to
their neighbors first where the photo barely notices; only between two
colors, since with one color all round such an area is a thin line (a 3 px
line on a 2048 px picture, solved at a quarter of its size, is one work pixel
wide, and was erased until this was the rule). What
mattered most was what the blur acted on. A lens blurs light; a resize or a
filter blurs the stored sRGB values, and the same step blurred each way
differs by about half a blur in where its middle sits. Modeled as light, the
truck (blurred as stored, it turned out) came back with every dark outline too
fat. Now the starkest edges' ramps decide: blurred as light they are lopsided
(by 1.5–5% of their width; as stored, under 1%). To measure any of this the
sharp artwork was registered onto the photo and edges compared: of the
output's edges, the share within 2 px of a true one, and of the true edges,
the share found. Tracing the photo as it is: 53% and 64%. The light model:
61% and 50%. Now: 79% and 68%, and the Logo trace went from 411 KB with halos
to 71 KB without, the orange trim back. On the score fixtures blurred by 2
and 3.5 px, wrong pixels fell from 1.5–8% to 0.03–1% on flat art (emblem,
icons, pinwheel, overlap, badge; the badge blurred as light by 3.5 px, 9.5 →
3.5%). It is opt in, suggested when an image
measures soft (over 1.6 px), because it only suits flat color: shading comes
out flat (the shaded fixture got worse, 0.8 → 2.2%), art with no flat areas
is returned as it was (strokes), hairlines that never reach their own color
are not recovered (outline at 3.5 px: 2.6 → 3.8%), and where the blur is wider
than the details (the truck's left tire, at 7–8 px) they come back rounded or
merged. A picture over 420,000 pixels is solved at a half, a third or a
quarter of its size, for time; a line under about two of those work pixels
wide is kept, but in the color it fades to and a little wide. About 4 s for
a megapixel image, and `traceAsync` pauses after each sweep of the search.

**Only the latest request ever waits.** Dragging a slider fires many trace
requests a second and a trace can take a second or more. `TraceClient` holds at
most one waiting request per channel (trace, optimize), replacing it when a
newer one arrives, so the preview is never more than one trace behind the
slider. The worker is created lazily because React StrictMode's double effect
run would otherwise leave the app holding a terminated worker in development.

**The numbers shown are the numbers exported.** Path, node and byte counts come
from the SVGO-optimized output, computed in the background after each change,
not from the raw trace. Before this, the panel showed 41 KB for a file that
downloaded at 31 KB.

**One domain, two halves.** The app started as a tool at
mattblack.space/tools/img-to-svg/, proxied by the portfolio, so it was built to
live at that same path on both hosts. With inlaytrace.com it moved to `/app/`,
beside the landing page at `/` and the docs at `/docs/`, all one Vercel
project. The old path redirects permanently, with an absolute URL so the
portfolio's proxy passes the redirect through rather than following it. The
site builds to `dist/` first, because Astro empties its output folder, and the
app builds into `dist/app` after it.

**One copy of each doc.** `docs/*.md` is the source: Boards reads it, and
`scripts/sync-docs.mjs` copies it into Starlight at build time (title from the
first heading, `order` to sidebar order, `.md` links to site URLs). Planning
notes such as the launch plan are left out.

**The comparison page's evidence (/compare/) is measured.** `npm run site:assets` traces the
app's sample as the app receives it (640 px JPEG) with Inlay and with VTracer as
the old Logo preset ran it, scores both against the clean art at 4×, and writes
the shapes and numbers the page draws. The close-up is pinned to the left peak:
the window where VTracer is most wrong by pixel count is a gentle curve where the
two look the same, and the page's claim is about corners and straight edges. On
this sample VTracer's shared edges stay within 0.06 px of each other, so the page
does not claim it leaves gaps.

**The CSP is tested, not trusted.** There are three, and Vercel applies every
matching header block, so they're scoped never to overlap. The app's needs a
worker allowance (without it the page loads, accepts a drop, and never traces)
and must not allow `'wasm-unsafe-eval'`; the AI worker's file
(`/app/assets/prep-*.js`) gets the same policy plus `'wasm-unsafe-eval'`, since
a dedicated worker runs under the policy its own script is served with. The site's is `script-src 'self'` plus
`'wasm-unsafe-eval'` for search (Pagefind) and the sha256 of each inline script
Starlight writes (theme, sidebar). `npm run hosting:check` fails the build if any
of that goes missing; after the build, `--dist` hashes every inline script in
the site and fails on one the CSP doesn't list (so a Starlight update fails the
build, not the docs) or on any inline script in the app. `npm run preview`
(`scripts/serve.mjs`) serves `dist/` with `vercel.json`'s redirects, rewrites
and headers, and `verify` fails on any CSP violation in the console.

**Untrusted output stays out of the markup.** The trace is shown inline (the
overlays and hit targets need real DOM paths), so every `d`, `fill` and `transform` is
validated against what the tracers emit before it is rebuilt into the document.
Recolors are normalized hex or ignored.

**Edits sit on top of the trace until they can't.** The document is
`{ inks, doc, background }`. Color edits (`inks`) are keyed by the traced
color, so they survive re-tracing, as does the background. `doc` stays `null`, meaning "whatever the tracer produces",
until the first geometric edit (a node drag, a delete, a mirror) copies the
trace into an editable document with fresh ids. From then on a trace setting
would throw the edits away, so changing one asks first; going back to the trace
is itself an undoable step. Undo/redo stores whole snapshots (cheap at these
sizes, capped at 100) and coalesces a drag or a color-picker sweep into one step.

**Path data is normalized once, then round-trips exactly.** Editing converts each
path to absolute M/L/C/Z nodes with explicit handles (`apps/app/src/lib/pathdata.ts`).
Numbers are written to three decimals and the serialiser is idempotent, so
touching one node never nudges the rest of the drawing.

**Mirror is two booleans per shape.** For each path: intersect it with the kept
half-plane, reflect that across the axis, and unite the two. A shape that
crossed the axis comes out as one seamless shape rather than two halves that
meet; shapes entirely on the discarded side are dropped; paint order and fills
are kept. The geometry is paper.js (MIT), loaded only when you mirror (or, later, for automatic symmetry and a Detail area): 72 KB
gzipped against an 89 KB app. The unit tests run the same core build under
jsdom, and `verify` renders the exported SVG and compares each half against
the other (0.0% of pixels differ on a real logo).

**Moves and scales are measured from the start of the drag.** Each pointer
move sends the whole transform since the press, and it is applied to the shapes
as they were then. Applying increments instead would compound rounding over a
long drag. The starting shapes are captured in the event handler, not inside
the state updater: React can run the updater after the handler has already
cleared them at the end of the drag, and in an early version that applied the
final move twice (a 30 px drag moved 60 px). The browser check drags by a known
distance and measures the result.

**Smooth nodes stay smooth.** A node whose two handles are in line (within
10°) is smooth, which is how the tracer writes curves that meet with matching
tangents. Dragging one of its handles swings the other round to stay opposite,
keeping its length; ⌥ breaks the pair. Whether a node is smooth is decided at
the press, so a drag that bends a handle past the threshold doesn't suddenly
let go of its partner.

**Marquees take shapes they touch** (Dec 2026; they used to take only shapes
wholly inside). Matt found having to cover a whole shape awkward, and touching
is what Illustrator and Figma do. A shape counts as touched when the box covers
one of its nodes or an edge runs through it; ⌘/Ctrl at release gives the old
whole-shape rule. Traced shapes tile, so every outline is also the rim of a hole
in the shape around it, and plain touching would sweep the background into every
selection. So a shape touched only on the rims of holes the box covers whole is
left out: sweeping up a speck doesn't take the sand, while reaching across the
sand's own edge, or part way into a hole, does. A marquee can start in the
margin around the image, for when a background shape covers all of it.

**The Knife slits loops.** A cut is kept only if it parts something, but a
strand of a loop (one side of a ring, or the traced outlines that wrap around
many shapes, which are one shape with dozens of holes) still joins up the other
way round. Such a cut used to fail. Now it leaves a 0.02 px slit, kept through
later booleans and the 3-decimal path data yet invisible, so a second cut along
the same strand frees the piece between. The slit is tested first, as one
boolean, before the costlier left-and-right split: on the roller-skater trace's
1,920-node outline a slit takes about 0.6 s instead of 3 s for a failed split.

**PDF and EPS are written by hand.** Both are a few path operators per
shape (moveto, lineto, curveto, closepath, fill), so a library would add more
than it saves. The PDF is five objects with a Flate-compressed content stream
and a byte-exact cross-reference table; the tests check every offset, and the
file passes `qpdf --check` and renders back the same as the SVG in Poppler.
Coordinates are flipped (both formats put the origin bottom-left) and scaled
from the viewBox to points.

**A gradient is a fill, not an ink.** The trace writes a shaded shape's
fill as `url(#…) #rrggbb`: the gradient, then its average color as the
fallback. The app keys the shape's ink by that color, so the palette, ink
edits and per-color layers work as before, and replacing the color fills
the shape flat (a recolored gradient would need a rule for every stop, and
flat is what someone replacing a color usually wants). The gradient is read
into numbers and colors and written back from them, never copied as
markup. Moving, scaling or turning a shape composes the transform into the
gradient's own `gradientTransform`, so the gradient goes with it exactly,
even under a stretch; a node edit leaves it where it is. Mirror can't join a
shaded shape to its copy, as one path has one gradient, so it keeps the two
halves (or the turned copies) as shapes of their own, each copy's gradient
mirrored or turned with it. A shaded ink can't be merged: its color is an
average no pixel is labeled with. PDF clips a shading
(`sh`, axial or radial, its color a stitching of linear pieces, extended
past both ends as SVG pads) to the path; EPS does the same with
PostScript 3's `shfill`; DXF has no fills. Illustration and Outline art turn
it on; Logo and Poster don't.

**Merging colors happens before regions exist.** Making two colors the same
leaves two shapes and the seam between them. Merging relabels one color's
pixels as the other's after palette labeling (so anti-aliased edges were
still judged against both) and before specks, components and edges are
built, so the seam never exists. It's a trace setting, so it costs a
re-trace and asks first after shape edits.

**Overlays never export.** The canvas is three layers: the original, the
vector exactly as exported, and an overlay `svg` with hit targets, outlines,
nodes, handles and the mirror axis. Nodes and handles are sized in screen pixels
(scaled by the current zoom), so they stay grabbable at 8×. A press only becomes a
drag after 3 px of travel and keeps the grab offset, so clicking a node selects
it without nudging it. Invisible hit targets sit beneath every visible node, so
a neighbor's target can't steal the node under the pointer.

**Zoom is a scale, not a level.** Zoom is stored as screen pixels per
original pixel (`null` means fit, which follows the window), so 100% means the
same thing however large the image was traced. The slider and the ± steps are
logarithmic (√2 a step), and steps stop at fit and at 100% rather than skipping
past them. A trackpad pinch over the canvas zooms around the cursor: Chrome,
Firefox and Edge send it as ctrl+wheel, Safari as gesture events, and both are
handled; ⌘/Ctrl + wheel, ⌘/Ctrl + = − 0 1 work too. Past fit, the sheet gets
half a window of padding on each side, which is what lets the point under the
cursor stay put (0.1% drift over a 1,100% pinch) even near an edge.

**Busy traces stay responsive.** A Poster trace of a photo can be 2,500 paths
and 60,000 nodes. The node overlay is one `<path>` and is skipped (with a note)
past 20,000 nodes; each shape is a memoized element; path data is validated
once per path, not per render; and the stats panel measures only the optimized
file. On that trace a node drag went from 117 ms to 25 ms a move, and toggling
the overlay from 2.4 s to 0.3 s.

**Poster moved to Inlay last, and a bug was the gap.** Photos stayed on VTracer
because they have no histogram peaks and cut-out shapes cost size on them. Inlay
gained a quantized palette (k-means in OKLab, seeded deterministically) and a
stacked mode, but the first photo scores were poor: ten times VTracer's shapes
and 2.5 times its size. A larger speck setting made it *worse*, which pointed
at the cause: merging specks ran once, so a speck that joined a small region
which then joined a third was stranded as a new speck. Clean art never
cascades; photos did thousands of times. Repeating the merge until nothing is
left took the photos from 5,150 shapes to 222, and Inlay then beat VTracer on
all three photos (mean error 14.3 → 11.8, 57% fewer shapes, 30% smaller), so
the app dropped VTracer, its WebAssembly and the `'wasm-unsafe-eval'` allowance.
Stacking itself saves less than expected on photos (about 3%): most photo
regions are small and have few holes. A radius-2 blur before tracing cut error
a further 10%, but softens real edges; it's left for a future setting. At
2048 px Poster takes 3.4–5.1 s on these photos in Node, about 15% longer than
VTracer took (2.9–4.5 s), and the SVG is about 30% larger at that size; at the
photos' own size (450–640 px wide) it's both smaller and closer.

**Stacked shapes still had seams, between neighbors.** Stacking covers a hole
with what fills it, but two shapes side by side over a third each anti-alias
their shared edge, and the third shows through as a darker hairline; more
colors meant more such edges, so raising Poster's colors seemed to add
random lines. Drawing each shape in its own color as a 0.5 px outline cut
error on a product photo by 11%, which measured the seams' cost. The fix keeps
plain fills: each shape's outline is now that of itself plus every neighbor
painted after it (still from the same fitted edges), so every edge is drawn
once, by the later shape over the earlier one's color. A hole in that outline
stays open if a shape painted earlier is inside it, or transparency. On the
three photos mean error went 11.83 → 10.42 (12%) for 37% more path data
(148.7 → 203.1 KB, still under VTracer's 212.6).

**Poster's outlines came out jagged.** A painted drawing (flat shading, 9 px
black outlines, saved as JPEG at 2048 px) traced well with Poster, shading
included, except that every outline had notches and bumps along it. Poster's
24 clusters spent five on the outline, near-blacks 0.02–0.03 from one to the
next (brush grain and JPEG noise spread the ink that far), so the outline
labeled as several hundred pieces, blotched into each other. Two things
followed, and each got its fix.

*Pieces of the ink became paper.* Many pieces were under the 64 px speck
size. A speck joined the color it shared the most edge with, and a piece at
the outline's edge touches more paper than any one of the other near-blacks:
9% of the outline's pixels became paper or the fill beside it, a bite each
time. It is the stroke bug flat art had (above), and the fix is a part of
that one: a speck in a photo still joins the color it shares the most edge
with, but only among the colors around it within 0.1 (OKLab) of the nearest
to its own; and a speck whose neighbor took its color earlier in the pass
stays, when nothing else that near is beside it. On the three photos mean
error went 10.41 → 9.37 for 12% more shapes and 4% more bytes.

*The ink stayed in pieces.* Each piece's stretch of the outline's edge was
fitted on its own, with a kink where two pieces met, and the line showed its
patchwork up close. Merging close clusters in the palette is not the answer:
by distance alone (single link under 0.035) the five near-blacks join, but so
does the pot's lit terracotta with its shaded one, through a tint between
them 0.033 from the first and 0.019 from the second. What tells them apart is
where they are, not what they are: the near-blacks are blotched into each
other (0.9–1.3 edges between two of them per pixel of the rarer), and the lit
and shaded terracotta, 0.05 apart, meet along one edge (0.01). Flat art
already settles such pairs region by region (`settleClosePairs`: a region of
two close colors that is blotched with both takes the one nearer its mean),
and Poster now does too, between clusters under 0.035 apart in regions with
over 0.2 edges per pixel of the rarer. The distance is what photos allow: a
wooden table's grain is two tints 0.035–0.04 apart, as blotched as the ink,
and at 0.04 it went flat; at flat art's 0.07 and 0.1 photos were 17% further
from the photo. It runs over each color's own pixels now, not the whole image
for each pair, so a photo's dozens of close pairs cost little.

On the drawing the outline is now two near-blacks 0.016 apart in 32 shapes
(with 8 small pieces of the other three), where it was 388; the whole trace
is 117 shapes and 132 KB, from 533 and 367 KB; and the lit and shaded bands
are as they were. What it flattens is the grain inside a band, where two
tints under 0.035 apart were blotched together. On the three photos, both
fixes together: mean error 10.41 → 9.21 (12%), the same 222 shapes, 5% fewer
bytes (203.9 → 194.0 KB). On the fixtures Poster keeps regions it dropped
(the badge 9 → 12 of 12, the outline illustration 12 → 19 of 20) in fewer
nodes on the badge (1280 → 731); the outline illustration's lines come out as
10 pieces for 7 drawn, where they were 5.

*The line was still two or three inks.* Settled a pair at a time, each
stretch of the outline went to whichever of its two near-blacks was nearer,
so lengths of different near-blacks lay end to end: 1,080 px of seam between
them on the drawing, in 46 pieces. Each seam showed three ways. The line's
edge was fitted in two stretches with a kink where the seam met it; the two
inks claim the soft rim differently, so the line stepped in width there; and
some pieces were 0.046 from the ink beside them, enough to see. Every jagged
spot left on the drawing was one of these (Illustration, which gives the
outline one color, has none). The answer is to settle the whole chain at
once: the blotched regions of every close pair are joined where they overlap,
and the joined region takes the color, of those it holds, nearest its mean
(`settleLines`, before `settleClosePairs`). A chain can drift a long way,
though, which is why pairs alone were safe: joined like this a cat's fur ran
through 17 clusters 0.27 apart end to end and went flat (mean error 9.77 →
15.73), and the pot's lit and shaded terracotta joined through the tint
between them. So a joined region settles only when it is a line of one ink:
at least half of it in thin, long parts (no wider than 16 px at 2048 px, and
wider in step with a larger image; the outline's regions were 66–100%, the
fills 0–10%, the fur 33%), the colors it holds no more than 0.1 apart (the
five near-blacks were 0.078 end to end; a thin bar shading from #1e1e1e to
#3c3c3c is 0.12, a ramp, and settled as a line it went one flat gray), and at
most a fifth of its pixels further than 0.05 from its mean color (the ink's
were 3–5%, its soft rim; the fur's 30–54%). Everything else is left to the
pairs, as before. A line that runs into a large solid area of the same ink
(black hair, a filled shadow more than about its own area) fails the thin
share with it, and keeps its seams.

On the drawing each connected outline is now one ink: 4 px of seam left, 9
dark shapes for 46, the whole trace 84 shapes and 81 KB (from 117 and 130
KB), with every band of shading where it was. Outlines that don't touch can
still take different near-blacks (two here, 0.016 apart). The three photos
are where they were (mean error 9.21 → 9.20, the same 222 shapes, 194.0 → 192.0
KB; the rocket's gantries, thin dark trusses, are a little plainer), and so
are the fixtures. It costs time: about 15% more on the 2048 px drawing (2.0 →
2.3 s) and on the photos.

The outline illustration's 10 pieces for 7 are not this. Its lines are 3.2 px
wide at 640 px, so after JPEG no pixel of them is the ink: the clusters along
a line run from #51748d to #a4c5dc, a real ramp 0.2 long, not one shade in
blotches, and every stretch is under the speck size. Where a stretch comes
out in one of the lighter blues the score reads it as fill, and the line
counts as broken. (The 5 before these fixes was no better: pieces were
missing, with 12 of 20 regions found. It was 7 after the speck rule, 8 after
the pairs, 10 after the review's changes to the speck rule.) Outline art is
the preset for such lines.

Known limit: the edge count can't tell a blotch from a thin clean band. A
stripe under about 10 px wide in a tint under 0.035 from its surround (4 px
stripes of #b16243 on #c06845) passes for blotched and is flattened too; a
blotch's own pieces are bands 2–4 px wide along the line. Wider bands, and
any 0.035 or more apart, are kept. Your own palette is never settled (the
presets pass `faint: false`), and a speck beside transparency goes to it by
edge unless a shade of its own ink is beside it.

A test for two peaks was measured and doesn't separate them on JPEGs. Along
the line from one cluster to the other, clean stripes are two peaks with
nothing between and a blotch is one spread: the pixels in the middle third
against those on the rarer side were 0 for the stripes drawn clean or saved
at quality 80 and up, but 0.11–0.5 at quality 72 and under (2–8 px stripes),
while the blotched regions of the drawing and the three photos ran from 0.19
up. Only a lossless or lightly compressed stripe could be told apart, so the
limit stands.

Also tried: fitting an edge straight through a junction whose third boundary
is between two near-identical colors, so pieces of one outline don't each get
their own stretch of its edge. It cost 7% more bytes and 5% more error on the
photos (it rounds real corners at junctions), and settling the pieces into
one region does the same job without it. And for the chain: joining touching
pixels of any close pair in one pass, without asking each pair's region to
be blotched, was twice as fast on photos but muddied a 4 px sliver between
two fills (the overlap fixture, 0.66% → 0.84% wrong), since the soft rim
between two colors is a chain of close clusters too.

**Centerline is a skeleton, not an outline (#38).** Plotters and engravers want
one stroke per line. AutoTrace does this but is GPL, so Inlay grew its own: the
ink is thinned (Zhang–Suen), then any pixel whose neighbors stay connected
without it is dropped, because Zhang–Suen leaves the line two pixels thick at
staircases, and every one of those read as a junction: a ring came out as four
strokes until that pass, and as one after. The width started as twice the
median distance transform along the skeleton, but that is out by a pixel on
even widths (the skeleton can't sit on the middle), so it is the ink's area
over the skeleton's length instead: 9.58 px for strokes drawn 9.6 px wide.
Strokes that carry straight through a crossing are joined, so a plus sign is two
pen strokes, not four.

**AI steps run in a worker with its own policy (#39).** Background removal
(U²-Net small, Apache 2.0, 4.4 MB) and 4× upscaling (Real-ESRGAN general v3,
BSD 3-Clause, converted from its PyTorch release to ONNX unchanged, 4.9 MB) run
with ONNX Runtime Web's WebAssembly backend (MIT, 3.7 MB compressed), one
thread so no cross-origin isolation is needed. Rather than allow WebAssembly
for the whole app again, only the worker's script is served with
`'wasm-unsafe-eval'`; Chromium compiles under the worker's policy, and the page
stays without it. On a 600 px photo background removal took about 3 s the first
time (download included); upscaling a 120 × 80 mark about 2 s. The steps give a
prepared copy of the image that is traced and compared against instead of the
original; the original is still what's saved.

**A small image is traced before it's upscaled (Dec 2026).** Images arriving
from the site open with Upscale 4× on, and a 480 px one took 29 s to upscale in
the sandbox and over 60 s on a CI runner, with nothing on screen meanwhile and
no trace at all if the model didn't download. Now the image is traced as it is
at once (background removal and text, when on, run first without upscaling),
the upscale runs behind, and its trace replaces the first. A failed upscale
keeps the first trace. Shape or color edits made meanwhile hold the first
trace until the person asks for the upscaled one: re-tracing replaces edited
shapes, and color edits are keyed to traced colors the upscaled trace may not
have.

**Gap closing joins only small breaks, measured in widths and pixels (#145).**
A broken outline lets a fill leak and costs a plotter a pen lift, but some gaps
are drawn. On a new fixture (`broken.svg`, 3.2 px lines broken 1.6–3.8 px
apart, plus dashes four widths apart), Line art and Centerline went from 13
pieces to all 9 and Outline art to 10 (its T is two straight strokes it keeps
as shapes, outside the lines it joins), with wrong pixels unchanged. A limit in
widths alone (1.6) joined the 8 px junction fixture's dashes, a width apart,
and the pen drawing's chimney, 10 px short of its roof: so it's capped at
5.5 px too. A JPEG's or a faint pen's breaks are a few pixels on any line.
Every other fixture scored as before. Ends come from the pruned skeleton (its
degree-1 pixels) rather than GIMP's curvature on the ink's border, since the
skeleton is already there for Centerline and Outline art, and its direction is
taken a few widths back, past the end's round cap.

**A grainy poster lost its small shading and a face.** A screen-printed
poster (767 × 1024, saved lossily; a girl running over stylized fish) traced
in Illustration without the darker band in her hair or the inside of her
mouth, and at 2× her face came out pale gray. Its grain unflattens fills:
only half its pixels pass the flat test (four neighbors within 8 a channel),
under the 80% that close fills need, so `peakPalette`'s walk alone decides.
Both misses were in it. The hair's brown (0.06% of the image) and the mouth's
dark red (0.08%) are under `minShare` and lie on the line from their fill to
the navy outline, so they were dropped as anti-aliased edges. At 2× the
blend of the white rain and the light-blue water (0.6%, 5.1% flat, just past
the 5% that marks an edge) came before the skin in the walk, and then shut
it out, 0.06 away.

What tells a fill from an edge here is a test that grain doesn't break: a
pixel is *solid* when its four neighbors are within 0.04 of it in OKLab. An
edge between two colors steps a tenth or more, so its blends measured 0 to
0.03 solid; the hair's band (1–3 px wide) 0.31 and the mouth 0.69. A color
whose weight is at least 15% solid is no longer an edge, at any share, and
a blend under half solid is picked after the rest of the walk, so a fill
near it comes first. On the poster the hair's shading and the mouth come
back at 1×, and at 2× the face as well, with its eyebrows and nose. `score`
was unchanged but for the painted figure, where Illustration keeps 7 of its
14 regions, from 5 (2.16% → 2.12% wrong). Illustration and Logo on the three
photos: one more color on the rocket (3% bigger), the others the same. The
solid pass costs about 10% of a trace's time.

In an image enlarged for tracing, the four neighbors are that many pixels
away: one pixel of the image at its own size. A small image is enlarged with
a blur, which gives a faint 1 px line a smooth, flat crest, solid by the
pixel beside it: a dark-red ring left on a 160 × 320 black-and-white image
could trace as a third color. What the browser check for Clean up's
threshold did catch was plainer: a smudge of #0b0000 left on black, flat and
solid, which OKLab puts 0.07 from black though nobody can see it. So a solid
color must also be 24 levels (all channels together) from every color picked.
The app passes how far it enlarged the image whenever it traces Logo,
Illustration or Outline art, so the test is the same one with or without the
other options that use `scale`.

A blurred image passes the test by its neighbors too: across a soft edge
every step is small, so each band of the slope looked solid, and a disc
blurred 6 px picked up eight colors where it had four. A pixel is not solid
when the color keeps changing the same way over five samples in a row (two
each side, along whichever of x and y changes more). Grain steps both ways:
five samples run one way 1 time in 60. A blend that waits for the end of the
walk keeps its place under the color limit, so a full palette can't push out
a fill it would have had.

At 2× the fish's big eye on the right then traced as a black disc. Its
dark rim was painted after the white inside it (the rim was voted in front),
with a thin shaded ring between the two painted after both. A stacked flat
shape keeps a hole only if a shape painted before it is across the hole's
edge, and only the shaded ring was, so the rim was drawn whole over the
white. A hole now stays if a shape painted earlier is anywhere inside it
(found by walking the regions that touch, from its edge inwards, without
crossing the shape itself). `score` was unchanged.

The poster's line work was the last of it. Its face is drawn in 1 px
near-black lines, which the palette never sees as a color (0.03% of the
image, all anti-aliasing), so they traced in navy or the hair's brown. Keep
painted outlines is the step that darkens thin lines until they label as
ink, but on this poster it made things worse: the print's stipple is dark
specks too, close enough together to pass as lines that run a while, so 12%
of the image was marked, the skin came out freckled, the hair's shading lost
its solid inside (and its place in the palette), and the SVG doubled
(1.3 → 2.5 MB at 2×). Grain differs from a line in being light specks as
well as dark: so a line must now also be 1.25 times deeper than the light
specks within the radius are high (the image minus its opening, at half the
radius: at the whole radius the paint between two lines drawn close
together counted as a speck, and hatching lost its lines). On the
poster 2.7% is marked, the brows, eye rims, nose and the outline of the face
and hair trace near-black with the shading intact, and the SVG is 1.45 MB.
At 2 times, the painted trouser-leg test lost its faint outline (10 levels
deep in ±3 of brush texture), which set the factor. On the score's painted
figure, Illustration with outlines went 2.47% → 2.19% wrong in 209 nodes
(from 358), with the same 5 of 14 regions as before; it
does not gain the two regions the palette change gave the other rows.

Tried and dropped for the same lines, without the option: reading thin,
never-solid pixels of a blend color as the mix they are (brows turned
orange and white where another pair fitted better; with one ink only, the
darkest color, it helped only once a near-black was in the palette, and
enlarged 2× there is none: its 1–2 px outlines are 0.025% of the image, a
dark tail on the navy); picking an enlarged image's palette from a shrunk
copy (the blur stays); and a palette pass for colors no blend reaches (the
tail is under `minDetail`).

**A blue jay on cream (Dec 2026).** A flat illustration of a jay, 2752 px,
on a cream page, showed four things.

- *Removing the background was two different steps.* The guide's Flat colors
  dropped every shape in the background's ink, so the belly and face (the
  page's color, as traced) went with it; Photo bands used U²-Net's mask, which
  is soft and 320 px across, so a pale patch on the head became a hole and
  the gap between a foot and the branch stayed half filled. Now one step for
  every look (`apps/app/src/engine/cutout.ts`): when the image's edge is one
  flat color (90% of it within twice its own noise, 6 to 16 levels), that
  color joined to the edge is cut, a subject's blended rim with it (a pixel
  less than half as far from the page as the subject 2 px inside it), and the
  mask only decides the doubtful areas. An enclosed area of the page's color
  is a gap unless most of it is 6 px inside the mask at 320 px (the jay's
  white wing bars are 3 levels from the page; the patch on its head is 20, so
  it was never in doubt). *Ignore holes* fills every gap, and on a photo fills
  the mask's holes. The flat way is taken only when the page's color is 90%
  of what the mask calls background: a product shot's soft shadow or a photo
  in a white border has a flat edge too, and is left to the mask.
- *Poster dropped the glint in the eye* at 1024 px and under. Quantized to 24
  clusters, a 7 × 9 px glint is a core inside a ring of blend, each a speck:
  the core joined the ring and the ring joined the eye. A speck-sized group of
  touching specks now takes its core's color when that is 0.2 from every
  larger region beside it (`keepGlints`), and such a spot is kept. Not when
  the color lies between two of its neighbors (within a tenth of the way):
  the blends along edges, kept, took the JPEG badge as a poster from 43 paths
  to 98. On `score:photos`: error 9.20 to 9.16, 8% more paths, 1.7% more bytes.
- *More colors made Flat colors worse.* The off-white belly, 2.7% of the
  image and its third color, is 0.05 from the page, so it waited with the
  tints for room under the cap: at 8 colors it traced as the page, and at 10
  as the pale blue just added. A pale fill with 0.3% of the image flat now
  takes its place in the peak walk by weight (`MAJOR_TINT`). The score is
  unchanged.
- *The tail's faint stripes* (dark teal on teal) are the image's 10th to 15th
  colors, so Flat colors at its 8 shows two of five; 12 shows three, cleanly,
  and Smooth colors all of them.

**Someone else's benchmark (Dec 2026).** PerfectVector, a hosted AI
vectorizer, publishes a test against VTracer and Potrace with every file
behind it: eight flat drawings (icons, a badge, a wordmark, a mascot, two
scenes, a line drawing) made with an image model, saved as JPEG at quality 45
with 4:2:0 chroma, and each tool's SVG. `npm run score:bench` traces the same
eight JPEGs with Inlay and counts the result their way: anchor points as
Illustrator shows them, distinct fills, bytes, and *pixel match*, the share of
pixels within 32 of 255 levels in every channel of the clean artwork, the SVG
rendered by resvg. It first recounts their 24 published SVGs and stops if a
figure differs, so their numbers and ours are known to be counted alike (all
96 figures recount exactly). Their files are downloaded into `.cache/`, checked
against the hashes in their figures file, and never committed: they are theirs.

Each image gets the look a person would pick for it (Logo for the five logos
and icons, Illustration for the two scenes, Line art for the drawing) and no
other setting, since PerfectVector takes none. Where Inlay stood on Dec 8,
2026, at 0.9.0's defaults, with their figures of Nov 17:

| All eight images | Anchor points | Fill colors | Size | Pixel match (average) |
| --- | --- | --- | --- | --- |
| PerfectVector | 7,751 | 65 | 258 KB | 99.13% |
| VTracer 1.0.0-alpha.4, best of 174 settings | 10,207 | 419 | 253 KB | 96.67% |
| Inlay, as the app exports | 13,633 | 57 | 308 KB | 97.77% |
| Inlay, with noisy images smoothed by themselves (below) | 10,432 | 58 | 245 KB | 98.04% |
| Inlay, with `smoothShading` and `speckle: 16` | 7,855 | 59 | 197 KB | 97.89% |
| VTracer, defaults | 117,391 | 10,782 | 3.03 MB | 96.66% |

What the numbers say, and what the plan to close them starts from:

- *JPEG noise is most of the extra points.* Ringing leaves slivers of
  in-between color along edges; each is a shape, and each end of it a junction
  that forces a node on the edge it touches. Smoothing the shading first and a
  larger speckle take off 42% of the points and no accuracy.
- *Their files are drawn with arcs.* 3,075 arcs, 2,177 cubics, 1,388 lines and
  624 quadratics, with 75 rectangles, ellipses and circles. Inlay's are 8,591
  cubics and 3,456 lines (the 294 arcs are SVGO's, which finds a few).
- *The accuracy gap is where edges sit, not how tightly they are followed.*
  Every missed pixel is on an edge, and at this tolerance a hard edge a quarter
  of a pixel off misses. With the noise settled as above and shapes stacked,
  tolerance 0.25 instead of 1 reaches only 98.3%, at 12,537 points.
- *The test is theirs.* Quality 45 is harsher than most images people bring,
  the drawings are flat (no gradients, no photos, no scans), and pixel match at
  32 levels rewards removing noise over following detail. It is still a fair
  measure of the thing it measures, and the only one with a strong tool's
  outputs published beside it.

**Noisy images are smoothed by themselves (Dec 2026).** The first step from
those numbers. `noiseLevel` measures how much of an image's flat color
flickers: it looks only where a 5 × 5 px window is nearly flat and counts the
pixels that stand off from the two either side of them in every direction, so
a gradient and the edge of a pale fill don't count. Fourteen fixtures rendered
from vectors measure 0.0014 at most, the same as JPEGs 0.002 to 0.013, the
benchmark's eight 0.01 to 0.04, photos 0.04 and up. At 0.005 or more, Logo,
Illustration and Outline art now run `smoothShading` before picking colors
unless told not to; Poster, Pixel art and the ink looks don't, and an image
under the line traces exactly as before.

Two things had to change for that to be safe on our own fixtures, where
smoothing as it was (strength 30, the RGB distance two colors may be apart and
still be averaged) lost pale fills 21 levels from the white beside them:

- *Unasked, it smooths at half strength, 15.* On the benchmark 15 takes 23% of
  the points off and 30 takes 28%; 20 and up began to lose the pale fills.
  Asked for (`smoothShading: true`, the app's switch turned on by hand), it is
  30 as before, for paintings.
- *Faint shading is judged on the image as it came.* A pale fill is told from
  a barely-there gradient by how hard its edge steps, and smoothing softens
  that edge; most of the loss was this test reading the smoothed pixels.

On the benchmark that is 13,633 to 10,432 anchor points and 97.77% to 98.04%,
most of it the still life (94.43% to 96.14%); the coffee icon and the lighthouse
scene are 0.04 and 0.13 points further off. `npm run score` holds: the same
regions and lines found on every fixture, wrong pixels within 0.02 points
either way for each fixture's own looks, nodes down 3 to 8% on the badge and
the outline illustration. The emblem traces a little less symmetric before
Mirror (0.22% to 0.32% past 24 levels).
It costs about a second per megapixel on the first trace of an image; the
smoothed pixels are remembered, so slider changes after that don't pay again.
The benchmark's clean originals are themselves grainy (they came from an image
model: 0.01 to 0.05), so `--clean` traces them smoothed too. A larger speckle
would take the count to about 7,900, but it costs line art and small details
their accuracy, so it stays a setting.

In the app the Prepare switch is now *Smooth noise and shading*. It shows on
when the tracer smoothed by itself and says so; turning it off holds for that
image, and turning it on asks for full strength.

Target size leaned on that noise: a bigger speck filter always saved bytes, so
the search never stalled. On a smoothed trace the sample badge had no single
move that saved anything (one color fewer added 21 bytes before the next took
hundreds off), and the search gave up 0.1 KB over. It now counts fewer colors
from the number the trace drew, not the look's cap, and when no move saves it
goes on from the smallest.

**The background is written whole (Dec 2026).** Cut out, every edge is in the
file twice, once for the shape on each side, and the background is the worst
of it: a path with a hole for every shape on it. Now, in Logo, Illustration and
Outline art, the one shape whose outline holds all the others is written
without those holes and painted first; the others are cut out as before and
still tile, so nothing shows through and nothing else overlaps. A hole with
transparency in it stays. `wholeBackground: false` (now `shapes: 'tiled'`) cut the background out
too, for a base layer that must have the holes.

On the benchmark that is 10,432 to 9,785 anchor points at the same 98.04%.
Stacked would reach 9,384: the rest is shapes nested inside other shapes (a
badge's letters in its disc), which stay cut out because a cutter weeds them.
Our own fixtures draw the same pixels with 30 to 45% fewer nodes where the
art sits on a plain background (the outline illustration 313 to 213).

**Where the points are, and curve pieces joined back (Dec 2026).** Counting
each node of the benchmark traces once however many shapes share it, there are
about 5,600: fewer than PerfectVector's 7,751. Cut out writes most of them
twice, which is the gap. Of those nodes, 65% sit mid-edge on a smooth curve,
20% are mid-edge corners, 7% are junctions an edge passes straight through, 7%
junctions where it turns; segments under 1.5 px (corner junk) are 1.5%. The
still life alone is 45% of everything: 418 small shapes at about ten nodes
each.

So the fitter's part is the nodes on smooth curves. Schneider's fit splits a
stretch at its worst point and recurses, which is greedy from the top: it
often cuts where a cut a little further along would have left one piece.
After splitting, each pair of neighbors is now tried as one cubic under the
same tolerance and the same quarter-turn limit, and joined when it fits. A
parabola goes from three cubics to two, a sine wave from seven to five, with
the same worst distance from the outline. On the benchmark: 9,785 to 9,115
anchor points, 98.04% to 98.00% (line art 95.54% to 95.35%: a joined curve
uses more of the tolerance). Requiring a joined curve to be no worse than its
pieces kept 98.04% but only reached 9,530; the tolerance is the setting people
choose, so joins are allowed all of it. On our own fixtures, nodes fall 2 to
10% and wrong pixels move by 0.03 points at most.

What did not pay: letting a joined curve turn further than a quarter turn
(175° saved 3%, since those pieces then fail on tolerance), and junctions an
edge passes straight through, which are nearly all in the still life (about
360 nodes) and need the three edges refitted together.

**True arcs on round stretches (Dec 2026).** The plan was an arc stage that would save a fifth of the points. Measured
inside the fitter on the benchmark, it doesn't: when each arc must leave and
arrive along its neighbors' directions (so no kink shows), one arc replaces
two or more cubics for only 2 to 6% of curve pieces. A cubic bends more freely
than an arc, so one cubic often covers what takes several arcs. The earlier
19 to 28% estimate refitted finished outlines with kinks allowed and extra
tolerance on top.

What arcs are good for is exactness. About a fifth of the cubics the fit
draws are round within tolerance, each a little off round in its own way.
After the join pass, wherever a circle's arc from one node to a later one
stays within tolerance of the outline and within 2° of the directions the
curves either side were fitted with (a run's own ends, at corners and
junctions, are free), those pieces become that arc: one cubic per quarter
turn with the standard arc handles, off a true circle by under 0.03% of its
radius. The export's SVGO pass saves such cubics as `A` commands. Bends under
15° stay as they were, and an arc never takes more pieces than the cubics it
replaces.

On the benchmark: 9,115 to 9,033 anchor points at the same 98.00%, and 777
`A` commands in the exported files where there were 159. On our own clean
fixtures it does more, because round things there are round: the sample badge
goes from 160 to 146 nodes in Logo and from 0.55% to 0.49% wrong pixels, the
overlap fixture from 0.17% to 0.12%, and no fixture is worse by more than 0.01
points.

`--set` passes trace options to every image and `--look` forces one look, for
trying a change; `--out` keeps the SVGs. Like `score`, it is a referee for
tracer and fitter changes, not a test: it needs the network once, so CI
doesn't run it.

**A score for gradients (Dec 2026).** The benchmark above has no gradient in
it, so gradient work needs its own referee. `npm run score` now traces six
fixtures drawn for it (`scripts/fixtures/gradients*.svg`): three gradients on
white (also saved at JPEG q45), gradients under dark outlines, behind
lettering, through three and four stops, a shadow and a glow that fade into
what is behind them, and a glossy icon. Each fixture marks the shapes that are
one gradient with `data-shade`. Three measures beside wrong pixels:

- *Gradients*: how many of those shapes the trace draws as one shape with a
  gradient fill. The drawn shape's visible part must lie 90% inside one traced
  gradient shape and make up 60% of it. Both are found by repainting one fill
  flat magenta and seeing where it shows, so shapes in front are accounted for.
- *Fills*: gradient fills in the trace. More than were drawn is a shade cut
  into pieces.
- *Shade off*: RMS color difference (RGB levels) between trace and art inside
  the drawn shades, 3 px clear of their edges. Flat bands over a shade score
  high here even where few pixels count as wrong.

Where things stood when the score was added (gradients found of drawn):

| Fixture | Logo | Logo, gradients on | Illustration | Poster | Poster, gradients on |
| --- | --- | --- | --- | --- | --- |
| On white | 0/3 | 2/3 | 2/3 | 0/3 | 1/3 |
| On white, JPEG q45 | 0/3 | 2/3 | 2/3 | 0/3 | 1/3 |
| Under outlines | 0/3 | 3/3 | 3/3 | 0/3 | 3/3 |
| Behind lettering | 0/2 | 1/2 | 1/2 | 0/2 | 2/2 |
| Multi-stop | 0/2 | 1/2 | 1/2 | 0/2 | 0/2 |
| Shadow and glow | 0/2 | 0/2 | 0/2 | 0/2 | 0/2 |
| Glossy icon | 0/2 | 1/2 | 1/2 | 0/2 | 0/2 |

Logo and Poster have gradients off, so they band every shade (Logo is 18 to
32% wrong pixels on these). Illustration, the one look with gradients on,
finds 10 of 17. Nothing finds a fade that has no edge of its own, and the
four-stop tile is never one shape.

**Logo and Poster find shading by themselves (Dec 2026).** Both had gradients
off: Logo because it is the look for cutters, Poster because bands are its
look. On the gradient fixtures that cost Logo 18 to 32% wrong pixels, since a
shaded logo traced flat is useless for anything. Turning gradients on for
every image would be safe for the fits (forced on, the flat-art benchmark
comes out identical), but a look that says flat should not surprise anyone
with a gradient, so the image is measured first.

`shadeLevel` (`shade.ts`) is the share of the image that is softly shaded.
Read through 3 × 3 means, a pixel counts when its color changes by 1.5 to 60
levels across 12 px, evenly (the middle no more than 30% of the change off
the two sides' mean), and the four points 6 px either side change the same
way (within about 30°) at a similar rate. Noise fails the last test, edges
the second. Measured: 0.0003 at most on thirty-odd flat images (our fixtures
as JPEG and PNG, the eight benchmark JPEGs), 0.11 to 0.53 on the seven
gradient drawings, 0.03 to 0.12 on three photos. With `gradients` left out,
Logo and Poster draw gradients at 0.01 or more (`SHADED`), and the result
says so (`shaded`), which is how the app shows its Gradients switch as on by
itself. A choice made on the switch holds (`autoGradients` off) until another
image is opened, as with smoothing.

Logo and Poster now score as their gradients-on rows did in the table above
(Logo 10 of 17 found, wrong pixels 0.7 to 2.7% except the glossy icon at
12.3%), every other fixture and the benchmark trace exactly as before, and
Poster on the three photos moves from 9.16 to 9.14 mean error. What is still
missing is the fitting itself: fades with no edge, four-stop gradients, and
shades cut by lettering or by a small palette.

**One gradient cut into pieces (Dec 2026).** The orange pill in the gradient
fixture came back as a flat band, a gradient and another flat band, the
lettering card lost its left end, and the four-stop tile lost a corner. The
image was smooth at every one of those seams. Two bands were joined when the
*mean* step across their boundary was soft, and the boundary of two bands that
meet at the shade's rim runs along the rim for a stretch (a notch a pixel
deep, or the side of a letter), where the step is the whole way to the
background. A third of the cracks stepping by 300 levels outweigh the rest
stepping by 2. Counting the cracks that are soft one by one sees through that,
but it also joins a highlight whose edge is soft on one side to the ball it
lies on, and then no gradient fits and the ball loses its own. So the groups
are made three times, widest first (`SHARES` in `gradient.ts`: 30% of the
cracks soft, 60%, then the mean alone, as before), and regions no gradient
drew fall through to the next. Every gate on the fit is unchanged.

Gradients found of drawn, after (before): Logo 14 of 17 (10), Illustration 14
(10), Poster 11 (7). Wrong pixels on the pill fixture in Logo 1.66% to 0.35%,
lettering 1.88% to 0.39%, four-stop 2.15% to 0.37%. Flat fixtures unchanged;
the benchmark moves from 9,033 to 8,908 anchors at 98.01%; Poster on the
photos 9.14 to 9.13. Still open: fades with no edge (the shadow and the glow,
and the glossy icon's tile, whose fit the ball's shadow spoils), and Poster's
many bands on the four-stop tile and the glossy icon.

**A fade with no edge (Dec 2026).** A lamp's glow on a dark panel, or a shadow
on the page, fades into a flat color, so its outer band is softly joined to
the panel or the page itself, and no gradient draws a whole page with a card
on it: the group failed and the fade stayed in bands. Now, after the three
groupings above, whatever is left is grouped three times more without the
flat regions. Flat is measured as the share of a region's pixels more than 12
levels from its color: 0.01 to 0.03 for the page, the panel and a flat card
as JPEG, 0.47 and up for every band of a fade. (RMS against the region's
color did not separate them: the page with a shadow on it was 6.1, a JPEG's
flat card 5.9.) The gradient's shape ends where the palette's last band
ended, so its last stop is close to the flat color but not equal to it, and a
faint rim can show.

On the shadow-and-glow fixture the glow is one radial gradient in Logo and
Illustration (wrong pixels 8.14% to 4.56% and 5.14% to 2.15%), and Poster's
glossy ball becomes one (2.13% to 1.86%). The score still says 0 of 2 found,
because the traced glow stops short of the drawn one and the lamp sits on it.
The shadow is not found: it is an oval, and the radial fit is a circle's.
Nothing else in the score, the benchmark or the photos moved (photos 9.13 to
9.12).

**Oval fades (Dec 2026).** A shadow under an object is an oval, and the radial
fit was a circle's, so the shadow stayed in bands. `fitOval` fits the color's
main component as a + σ·√(A·du² + 2B·du·dv + C·dv²) about a center: started
from the quadratic that fits it (its lowest point is the center), refined by
Gauss–Newton with the step halved while it makes things worse. The gradient
is written as a circle of the long radius with a `gradientTransform` that
squashes it across the long axis, which is how SVG draws an oval one; the
app's canvas, PDF and EPS export already carried a transform on gradients
(for shapes that were moved or mirrored), so only its reader had to learn the
matrix. An oval replaces the round fit when it is at least a fifth closer,
its short axis is 12% to 87% of its long one, and its long radius is no more
than 3 times the pixels' RMS distance from their middle. Without that last
limit an oval far larger than the region, with five stops, drew the soft edge
between a face and its shadow as a gradient (the painted-art test).

Shadow-and-glow fixture, wrong pixels: Logo 4.56% to 2.18%, Illustration
2.15% to 0.75%, Poster 1.77% to 1.51%; nodes in Logo 115 to 55. Nothing else
in the score, the benchmark or the photos moved. The score still says 0 of 2
found there: the traced fades stop where the palette's last band ended, and
the drawn ones run on, invisibly, to their own edge.

**Something lying on a shade (Dec 2026).** The glossy icon's tile never came
back as a gradient: the soft shadow under the ball is joined to the tile's
bands however the seam is read, the tile's gradient draws that shadow far
worse than its own flat color does, and one such band used to reject the
whole group. Now the band drawn worst is left out and the rest fitted again,
up to four times (`LEFT_OUT`), as long as what is left out stays under a
fifth of the group's pixels (`LEFT_SHARE`). Leaving out every worse band at
once, with no limit, cut the shadow-and-glow drawing into six gradients where
there are two; one at a time under the limit does not.

Glossy icon, wrong pixels: Logo 12.29% to 3.51% (both gradients found, nodes
126 to 61), Illustration 10.74% to 2.00%, Poster 1.61% to 0.60% (nodes 1,129
to 192). Poster on the shaded drawing goes from 828 nodes to 121 at 0.45% to
0.56%. Benchmark 8,908 to 8,893 anchors at 98.02%; photos 9.12 to 9.09. Still
open: Poster's bands on the four-stop tile (1,351 nodes).

**What the gradient search costs.** The changes above had slowed Poster on
the three test photos from 1,208 ms a trace to 2,120 (`score:photos`, the
gradients row, in the cloud sandbox): six groupings instead of one, each
fitting every group, and an oval fit on top. Three things brought it back to
1,236 ms, with the score unchanged by them: a group
of the same regions that already failed is not fitted again, and a grouping
with nothing new skips its pass over the pixels; a group of 1,200 sampled
pixels or more is first fitted on a quarter of them and dropped if that is
30% past the limits (most groups in a photo are no gradient at all); and the
oval is searched for on at most 800 pixels, its stops then fitted on all.

**Stops where the color turns.** A gradient's stops were evenly spaced, two
to five of them. A brand gradient's are not (our four-stop tile has them at
0, 35, 70 and 100%), so each turn fell between two stops and was drawn about
ten levels wrong on both sides of it. Logo's wide bands hid that; Poster's 25
narrow ones did not: some band was always drawn worse than its own flat
color, and the tile stayed in bands (1,351 nodes). Now each inner stop moves,
by a step that halves down to 1%, to where the pixels are drawn best, and
stays there only if that cuts the squared error by a fifth. Stops never come
closer than 20% of the gradient's length: closer, and two stops draw a hard
edge as a steep fade, which is how a face was smeared into the shadow beside
it in a test. How many stops, and where, is settled on the pixels binned in
64 steps along the gradient, and the pixels themselves are fitted once
rather than once for each count, so the search is a little faster than it
was (`score:photos`, gradients row: 1,371 ms before and 1,223 after, same
session). On the four-stop fixture Poster goes from 1,351 nodes and 29 paths
to 46 and 5, and the shade is 0.5 to 0.6 levels off in every look, from 2.6
to 3.2. Nothing else in `npm run score` moves but the glossy icon's shade
(1.7 to 1.2 in Logo); photos go from 9.09 to 9.07.

**A stale trace stops (Dec 2026, #371).** The worker ran each trace straight
through, and the client only replaced the request waiting behind it, so every
slider change at the 3200 px cap waited out a whole stale trace: 9 to 30 s.
`traceAsync` could be aborted, but only between stages, and on a 3200 × 2133
photo (Node, this sandbox) its stages ran unbroken for up to 14.2 s (finding
regions, Illustration; 6.9 s in Poster), 7.0 s (labelling), 5.7 s (smoothing
before the palette) and 2.6 s (building Pixel's 89,000 shapes). Now the long
stages are generators that pause every row or so (`packages/inlay/src/pause.ts`),
and the synchronous `trace` runs the same generators straight through, so the
answers are byte for byte the same. The generators are kept thin: the loops
over pixels are plain functions they call a row or a span of 65,536 pixels at a
time. V8 runs a long loop inside a generator slower than the same loop in a
plain function (10–40% in a micro-benchmark; with the loops in the generators
themselves, a review measured Logo 18% slower, `quantizePalette` 50%), and with
the loops moved out the synchronous presets are as fast as before. Fitting pauses every 32 edges instead of
256. Aborted at moments spread through each trace, Poster, Illustration and
Pixel on that photo and Illustration on a 3200 px drawing stopped in a median
of 10 to 13 ms; the longest wait was 216 ms. A flood fill (settling close
pairs, measuring a pair's real pieces, joining a photo's lines) keeps its place
between calls, so a large region pauses part way through, and faint shades,
fringe splitting and the end of faint strokes pause too. The longest stretches
left without a pause are about 0.2 to 0.3 s each (same-shade joins, a pass of
speck merging, a stem's settling). A pause hands the thread back with
`setImmediate` or a message to itself, not `setTimeout(0)`, which browsers hold
to 4 ms after five nested calls: a third of each 12 ms slice. The worker runs
traces and symmetry searches (`detectSymmetryAsync`, 5.8 s at 3200 px) with an
abort signal; the client sends `cancel` when a newer trace supersedes one
running (or any trace a symmetry search), resolves the stale request with null
at once, and starts the newer one when the worker says it has stopped. A worker
that hasn't within 1.5 s (`STOP_GRACE`) of saying it started the trace is
replaced, which costs its cached smoothing and deblurring, so that is the
fallback, not the way. The grace counts from the worker's `started` message,
not from the request: a fresh worker may still be loading its code, and a phone
runs the unpaused stretches two or three times slower than this sandbox.

**Memory at the 3200 px cap (Dec 2026, #370).** Peak RSS in Node 22, this
sandbox, three runs each, on a 3200 × 2133 enlargement of
`scripts/fixtures/photos/coffee.jpg` and `scripts/fixtures/painted.svg` drawn
3200 px square:

| Trace | Before | After |
| --- | --- | --- |
| Poster, photo | 813–913 MB | 474–536 MB |
| Illustration, photo | 1,121–1,270 MB | 651–676 MB |
| Pixel, photo (89,411 paths, 19 MB of SVG) | 1,075–1,113 MB | 1,112–1,174 MB |
| Illustration, drawing | 740–842 MB | 856–861 MB |

Most of it was finding soft shading: each group of regions it tried kept its
inner pixels' indices as a `number[]`, millions of them on a photo, and a band
left out of a group was filtered out per pixel through a `Set` (4.8 s of the
trace). They are now counted first and written into one `Int32Array`, in the
same order, and a band is dropped in place by a mask over the regions, which
also took Illustration on the photo from 34–39 s to 29–32 s. Pixel and the drawing are unchanged within
the noise: their peak is the shapes' outlines and the labels, made and
dropped faster than the collector returns them, and how much of that RSS
shows depends on when it runs. Pixel writes each shape's path as it builds it
now, so its points can go sooner. Between traces, the smoothing and
deblurring kept for the next trace of the same image (each a full copy of the
pixels, 27 MB here, 41 MB at 3200 × 3200) are let go as soon as another image
is traced, not after it has its own: tracing a second photo with both on left
113 MB held instead of 138. The check hashes the image only when something is
kept, and the hash is reused for the caches' own keys. And the app copies the pixels for a request when it starts,
not when it is asked for, so a slider drag no longer copies the image for each
request it replaces before the worker gets to it. A worker tracing at the cap
still needs about half a gigabyte, a gigabyte for Pixel on a photo, so the
pool's cap of four (and one per 2 GB of `deviceMemory`) stays.

**Speed at the 3200 px cap (Dec 2026, #372).** Every change below keeps the SVG
byte for byte: each trace in the table hashed the same before and after, and
`npm run score`, `score:photos` and `score:detail --part card` print the same
apart from times. Node 22, this sandbox (shared with other jobs, so alternate
runs of the old and new code, median of three), on 3200 px renders of the
fixtures (the photos enlarged from `scripts/fixtures/photos/`) and a 1200 px
halftone of 10,000 round dots:

| Trace | Before | After |
| --- | --- | --- |
| Poster, coffee photo | 15.7 s | 15.1 s |
| Poster, cat photo | 14.5 s | 11.9 s |
| Logo, coffee photo | 22.3 s | 19.0 s |
| Logo, cat photo | 19.0 s | 14.6 s |
| Logo + Remove blur, cat photo | 10.0 s | 8.8 s |
| Logo, emblem | 4.3 s | 3.4 s |
| Illustration, emblem | 5.2 s | 4.3 s |
| Logo, icons | 4.2 s | 3.3 s |
| Illustration, icons | 5.0 s | 4.2 s |
| Illustration, soft shading | 15.2 s | 14.0 s |
| Illustration, painted | 9.9 s | 8.9 s |
| Outline art, outline | 7.1 s | 5.8 s |
| Logo, round halftone (1200 px) | 14.7 s | 6.0 s |

What changed. A round dot is tried as each regular polygon at 36 turns
(`regularByArea`), and each try scanned the region again into fresh arrays; the
region is now scanned once (`apartFrom`) and each try fills reused typed arrays.
Zhang–Suen thinning checked every pixel it had reached on every sub-pass; a
pixel kept by both sub-passes with the same neighbors now rests until a
neighbor goes, which took `faintStrokes`' thinning of a photo's candidates from
3.0–4.8 s to 0.7–1.0 s. `faintStrokes` also tests depth and strength first and
thins only the mask's 8-connected groups that hold a piece passing them
(thinning is local to such a group), though on a photo the mask is one big
group. `solidBins` converts a run of one color to OKLab once and skips the ramp
test inside a fill (the same color either side both ways has no slope). The arc
search is skipped when both ends are held and their directions are more than
2 × `ARC_KINK` apart, which no arc can meet (72% of tries on a photo). A shade
group's inner pixels look up a neighbor's group only when it is in another
region, and a ramp's three channels are solved as one least-squares system
(the pivots depend only on the matrix, so each channel's numbers are the same).
`detectSymmetry` scores rotations in a loop of its own on a packed
flag-and-color word per pixel (one cache miss per turned sample, not two):
on seven images at 640, 1600 and 3200 px the answers are the same, and 3200 px
takes 2.4–9 s instead of 6–22 s. Each array of pixels is hashed once a trace.

Not done, because they change the output: subsampling `solidBins`' histogram
(its counts and means pick the palette), and per-region sums for leaving a band
out of a shade (a shade is fitted on an even sample of its pixels, and leaving
a band out changes which pixels are sampled). Pruning rotation centers by a
bound on their score was exact but gave up only 5% of the work. Still large:
`components()` (6–18% of a trace, #361), smoothing before the palette (up to a
third of Logo on a photo), and the shade groups' fitting in Poster.

**Inlay in modules (Dec 2026, #373).** `inlay.ts` had grown to 4,860 lines. It
now holds the options and `traceSteps`, which runs the steps in order, and each
step lives in a module of its own:

| Module | What it does |
| --- | --- |
| `labels.ts` | 1. Label every pixel (`labelPalette`, `labelBinary`, `otsu`), apply your merges, and judge whether the image was saved without loss (`lossless`). |
| `settle.ts` | 2. Clean-up: one shade split between two close colors settles into one (`settleClosePairs`, `settleStems`, `settleLines`), and a JPEG's blended edge pixels go to a side (`splitFringes`, `settleEdges`). |
| `specks.ts` | 2. Clean-up of small pieces: spurs, dashes, diagonal joins, specks and glints, slivers, and the test for a mark that stands out (`standsOut`), with the clean-up's sizes (`sizesAt`). |
| `recolor.ts` | 2. Clean-up by measured shade (`joinSameShade`, `ownShades`). |
| `veins.ts` | 2. A faint stroke inside a flat shape (`faintStrokes`). |
| `regions.ts` | The regions the passes, strokes and fitting read: `components`, each label's pixels, and `thinParts`. |
| `passes.ts` | The clean-up passes in the order they run, with their gates (below). |
| `strokes.ts` | Outline art's lines, as strokes. |
| `chains.ts` | 3. The chains between regions, junction to junction (`findChains`). |
| `subpixel.ts`, `junctions.ts` | Edges read between pixels (`edgePoints`, `staircase`); junctions moved (`moveJunctions`, `bridgeFeet`). |
| `fitting.ts` | 4. Each chain read, fitted once, and fitted again where two cross (`fitSteps`). |
| `assembly.ts` | 5. Outlines from the shared chains, and the shapes cut out, nested or stacked (`shapeSteps`, `layerShapes`). |
| `svg.ts` | The SVG document (`toSvg`). |

Only code moved: every fixture × preset (and *Tiled*), clean, through a JPEG,
at 320 and 640 px, and three photos trace to the same bytes as before, and
`traceAsync` pauses at the same steps. Everything that was exported from
`inlay.ts` still is, so the package's index and the tests import as before.

**The clean-up passes in one list, and regions found once (Dec 2026, #361).**
Every clean-up pass rewrites the labels, and their order and gates (`clean`,
`exact`, `photo`, `strokes`, `faint`) were inline in `traceSteps`, where each
fix of December's (`splitFringes`, `settleEdges`, `settleStems`,
`joinSameShade`, …) went in beside the one it exposed. They are now declared in
order in `passes.ts`, each with when it runs, what it needs from the passes
before it and what it leaves for the ones after, and run by one loop:

| Stage | Pass | Runs when |
| --- | --- | --- |
| label | `settleLines`, then `settleClosePairs` (a photo's pairs) | a photo, not your own palette |
| label | `settleClosePairs`, then `settleStems` | flat art |
| label | `splitFringes` | flat art from a JPEG |
| clean | `joinDashes` | saved without loss |
| clean | `despur` | not pixel art |
| clean | `joinDiagonals` | not pixel art or a photo |
| clean | `keepGlints` | a photo, or flat art (a small mark's core and its blends) |
| clean | `mergeSpecks` (then `closeInkGaps` and specks again, line art closing gaps) | always |
| clean | `mergeSlivers` | flat art (palette mode, not a photo or pixel art) |
| clean | `joinSameShade` | flat art |
| clean | `settleEdges` | flat art from a JPEG |
| clean | `strokesOf` | Outline art |
| regions | gradients (`shadingSteps`) | gradients on |
| regions | faint shading (`faintShadeSteps`) | flat art, `faint` on |
| regions | `faintStrokes` | flat art from a JPEG, not Outline art, `faint` on |
| regions | thin lines (ridges.ts) | flat art, not Outline art, `faint` on, enlarged at most 4× |
| regions | `ownShades` | flat art, `shades` set |

The label passes run only in palette mode and not on pixel art. Each pass
keeps its pauses (`traceAsync` reports the same steps) and its place for the
stage hook (`score:detail`).

`components()` is 6–18% of a trace (#361), and passes found the same regions
again. They are now kept in a `RegionMap` until a pass changes a label, and a
pass says whether it did (`mergeSpecks`, `keepGlints`, `mergeSlivers`,
`joinSameShade`, `settleEdges` and `faintStrokes` return it; `ownShades` returns
the colors it added, and when it moved labels into a color the palette had already,
adding none, tells the regions itself). `passes.test.ts` checks every read against
regions found afresh. So a
pass that changed nothing hands its regions on: the last round of `mergeSpecks`
to `mergeSlivers`, `joinSameShade` to the regions stage, and the regions
stage's to `faintStrokes` and `ownShades`. On the fixtures at 640 px (clean and
through a JPEG) and the three photos, `components()` runs per trace: Logo 8.4
to 5.4 times, Illustration 9.3 to 5.9, Outline art 10.4 to 8.4, Poster 7.9 to
7.0 (Line art 2.5 and Pixel art 1, as before). Same bytes out.

*What each pass is worth (December 2026, #451).* `node scripts/ablate.mjs`
traces the 45 held-out images and the benchmark's eight with each pass left
out. Match is the mean change in points over all 53 images, and nodes the
change in their total. Fine details counts the features kept on
`score:detail`'s cards and face sheets, of 5,494 with every pass on, run for
the passes the match says least about:

| Pass | Time | Images changed | Match without it | Nodes without it | Fine details without it |
|---|---|---|---|---|---|
| `settleLines` | 1.2% | 12 of 13 | −0.002 | +0.4% | 0 |
| `settleClosePairs (photo)` | 0.6% | 13 of 13 | −0.101 | +19.5% | not run |
| `settleClosePairs` | 2.1% | 13 of 30 | −0.002 | +0.2% | −15 |
| `settleStems` | 1.4% | 12 of 30 | −0.003 | +0.7% | −4 |
| `splitFringes` | 1.3% | 23 of 25 | −0.012 | +0.4% | +13 |
| `joinDashes` | 0.1% | 1 of 5 | +0.000 | +0.0% | −20 |
| `joinTapers` | 4.1% | 19 of 25 | +0.002 | +1.4% | −23 |
| `despur` | 0.8% | 49 of 53 | +0.000 | +1.9% | not run |
| `joinDiagonals` | 7.1% | 25 of 40 | −0.047 | +0.6% | not run |
| `keepGlints` | 1.4% | 23 of 43 | +0.009 | −0.2% | not run |
| `mergeSpecks` | 2.6% | 50 of 53 | +1.092 | +1096.0% | not run |
| `ownPatches` | 0.1% | 5 of 25 | +0.000 | +0.0% | +1 |
| `fadedEnds` | 0.3% | 5 of 25 | +0.002 | +0.2% | −2 |
| `closeInkGaps` | 0.7% | 8 of 10 | +0.048 | +0.9% | not run |
| `mergeSlivers` | 0.7% | 12 of 30 | −0.001 | +1.7% | +13 |
| `joinSameShade` | 1.2% | 6 of 30 | −0.006 | +0.6% | 0 |
| `settleEdges` | 1.1% | 19 of 25 | −0.004 | −0.0% | not run |
| `splitNecks` | 1.1% | 8 of 25 | +0.001 | −0.1% | 0 |
| `shadingSteps` | 5.3% | 12 of 17 | −0.070 | +1.1% | not run |
| `faintShadeSteps` | 0.6% | 5 of 30 | +0.009 | +0.3% | 0 |
| `faintStrokeSteps` | 3.3% | 6 of 25 | −0.000 | −0.1% | −1 |
| `thinLineSteps` | 2.6% | 16 of 30 | −0.000 | −0.1% | −164 |
| `seamLines` | 1.6% | 8 of 25 | +0.003 | −0.4% | 0 |
| `fadedLines` | 0.4% | 7 of 25 | −0.004 | −0.0% | 0 |
| `hairlinesOf` | 8.9% | 10 of 25 | +0.012 | +1.6% | −19 |
| `ownShadeSteps` | 1.1% | 11 of 25 | −0.003 | −0.1% | not run |

No pass was removed. Leaving any of them out changes at least one held-out
picture, and those that move no number were each added for a fault you can
see. The match can even point the wrong way: without `faintShadeSteps` it goes
up, because a barely-there gradient (the rabbit coin's gold) is then drawn as
two flat halves with a hard line between them. So a small number here is a
reason to look at the picture, not to delete the pass.

Three are worth a second look. `joinDiagonals` and `hairlinesOf` are 16% of
the time between them. `seamLines` adds nodes on the fire badge at JPEG
quality 45 and takes a little off its match, though the laptop edge it was
written for still needs it. `splitFringes` and `mergeSlivers` each lose 13
fine details, and save more nodes than that is worth.

Not done: a region adjacency graph kept up to date as pixels change label.
The passes rewrite single pixels (a spur, a fringe pixel, part of a speck), so
a region's area, neighbors and shared edges would have to follow every write,
splitting and joining regions; and the passes that count shared edges break
ties in the order they meet them (Map order), so a graph shared between them
would have to keep each one's order to give the same bytes. The regions that
are still found again are found because a label changed.

**Fine detail by default only where it pays (Dec 2026).** The guide turned
*Trace at 2× for fine detail* on for every look but Pixel art, for any image
from 512 px up to 3200 px, and traced every look's card at 2×. Measured per
look, 1× against 2× (the guide's other defaults on, Node, one run each):

| Image | Look | 1× | 2× | Time | Size |
| --- | --- | --- | --- | --- | --- |
| blue-jay (1600 × 893) | Logo | 2.1 s, 26 KB | 7.3 s, 54 KB | 3.4× | 2.0× |
| blue-jay (1600 × 893) | Illustration | 2.4 s, 43 KB | 9.2 s, 88 KB | 3.9× | 2.1× |
| blue-jay (1600 × 893) | Poster | 0.5 s, 48 KB | 1.8 s, 141 KB | 3.6× | 2.9× |
| cardinal (1600 × 893) | Logo | 16.8 s, 482 KB | 15.8 s, 789 KB | 0.9× | 1.6× |
| cardinal (1600 × 893) | Illustration | 18.2 s, 625 KB | 17.8 s, 1001 KB | 1.0× | 1.6× |
| cardinal (1600 × 893) | Poster | 6.9 s, 1701 KB | 19.4 s, 5153 KB | 2.8× | 3.0× |
| night-window (1400 × 1400) | Logo | 10.3 s, 444 KB | 32.6 s, 868 KB | 3.2× | 2.0× |
| night-window (1400 × 1400) | Illustration | 13.0 s, 654 KB | 39.8 s, 1077 KB | 3.1× | 1.6× |
| night-window (1400 × 1400) | Poster | 6.7 s, 1206 KB | 20.2 s, 3214 KB | 3.0× | 2.7× |
| pumpkin-patch (1073 × 1600) | Logo | 7.7 s, 503 KB | 26.1 s, 832 KB | 3.4× | 1.7× |
| pumpkin-patch (1073 × 1600) | Illustration | 9.4 s, 731 KB | 30.2 s, 1296 KB | 3.2× | 1.8× |
| pumpkin-patch (1073 × 1600) | Poster | 2.5 s, 1080 KB | 8.6 s, 3011 KB | 3.4× | 2.8× |
| fox-mascot (1000 × 1000) | Logo | 3.0 s, 28 KB | 11.7 s, 60 KB | 3.9× | 2.2× |
| fox-mascot (1000 × 1000) | Illustration | 3.1 s, 37 KB | 11.7 s, 83 KB | 3.7× | 2.2× |
| fox-mascot (1000 × 1000) | Poster | 1.0 s, 68 KB | 3.0 s, 562 KB | 3.0× | 8.3× |
| bakery-badge (1000 × 1000) | Logo | 2.9 s, 26 KB | 11.0 s, 43 KB | 3.8× | 1.7× |
| bakery-badge (1000 × 1000) | Illustration | 2.8 s, 33 KB | 11.7 s, 70 KB | 4.1× | 2.1× |
| bakery-badge (1000 × 1000) | Poster | 1.0 s, 131 KB | 3.9 s, 752 KB | 3.8× | 5.7× |
| still-life (1000 × 1000) | Logo | 3.1 s, 88 KB | 11.8 s, 167 KB | 3.8× | 1.9× |
| still-life (1000 × 1000) | Illustration | 4.3 s, 124 KB | 18.5 s, 294 KB | 4.3× | 2.4× |
| still-life (1000 × 1000) | Poster | 1.0 s, 234 KB | 3.3 s, 906 KB | 3.4× | 3.9× |
| lighthouse-scene (1000 × 1000) | Logo | 2.2 s, 10 KB | 5.4 s, 17 KB | 2.4× | 1.6× |
| lighthouse-scene (1000 × 1000) | Illustration | 2.7 s, 14 KB | 7.4 s, 37 KB | 2.8× | 2.6× |
| lighthouse-scene (1000 × 1000) | Poster | 0.7 s, 94 KB | 2.4 s, 297 KB | 3.7× | 3.1× |

2× costs 3–4 times the time in every look (the cardinal, whose 1× trace is
already slow, about the same) and 1.6–2.6 times the bytes, Poster 2.7–8.3
times. What it buys, on PerfectVector's benchmark (`score:detail` against
`--scale 2`): Line art's lemon 96.75 to 97.96% within 32 levels and its
thin structures 72.4 to 82.5% (≤4 px), the most of any look; Logo's five
drawings 99.18 to 99.25% on average, with the card keeping 185 / 144 / 126
of 224 against 160 / 132 / 125 (small dots and faces' eyes); Illustration's
two 99.01 to 99.04%, and its card 186 / 154 / 134 against 187 / 148 / 138.
Poster's card keeps 117 / 105 / 114 against 76 / 78 / 57, but on the three
photos it is the 3–8 times the bytes that people see, and at normal size
there is little to tell apart.

So the guide turned it on for Logo and Line art only (`FINE_BY_DEFAULT` in
`lib/guide.ts`) and left it off for Illustration, Outline art and Poster
(Illustration joined them on 17 December 2026, below);
Pixel art is never enlarged, and the switch is in every look as before. Set
by the guide, it is `autoFine`, like `autoSmooth` and `autoGradients`:
picking another look follows that look's default, until the switch is
touched; the full app's own default stays off. Each look's card traces at the
scale choosing it would, from one set of pixels per scale.

Illustration joined the set on 17 December 2026, at Matt's call: a film
poster's face (eyes, brows, the line round a mouth) only came out right at
2×, in about four times the time (11 s to 50 s on a 767 × 1024 poster in the
sandbox). To make the wait read as work, the canvas and the guide now show the
tracer's current stage in a light line (`lib/traceLines.ts`, fed by the
worker's `stage` messages); a screen reader still hears only "Tracing".

**Outline art at 2×, measured (Dec 10, 2026).** Outline art wasn't in the
table above. The same method (the guide's Remove blur and Keep painted
outlines on, Node, one run each; the Logo row for fox-mascot came out at 3.1 s,
29 KB against 10.6 s, 60 KB, matching the table):

| Image | Look | 1× | 2× | Time | Size |
| --- | --- | --- | --- | --- | --- |
| blue-jay (1600 × 893) | Outline art | 3.1 s, 43 KB | 9.7 s, 92 KB | 3.1× | 2.1× |
| cardinal (1600 × 893) | Outline art | 17.1 s, 634 KB | 17.2 s, 1027 KB | 1.0× | 1.6× |
| night-window (1400 × 1400) | Outline art | 11.8 s, 643 KB | 41.5 s, 1150 KB | 3.5× | 1.8× |
| pumpkin-patch (1073 × 1600) | Outline art | 8.3 s, 561 KB | 29.7 s, 965 KB | 3.6× | 1.7× |
| fox-mascot (1000 × 1000) | Outline art | 2.9 s, 38 KB | 10.2 s, 81 KB | 3.5× | 2.1× |
| bakery-badge (1000 × 1000) | Outline art | 2.4 s, 34 KB | 10.0 s, 78 KB | 4.2× | 2.3× |
| still-life (1000 × 1000) | Outline art | 4.1 s, 126 KB | 18.5 s, 342 KB | 4.5× | 2.7× |
| lighthouse-scene (1000 × 1000) | Outline art | 2.4 s, 14 KB | 6.6 s, 37 KB | 2.8× | 2.8× |

The cost is Logo's or a little more: 3–4.5 times the time (the cardinal again
about the same) and 1.6–2.8 times the bytes. The gain isn't there.
`score:detail --preset outline --look outline` (every benchmark image in
Outline art; `--look` is new for this) against the same with `--scale 2`: the
benchmark's mean match 98.62 to 98.60%, thin structures 71.7 to 71.9% (≤4 px)
and 63.7 to 64.3% (≤2 px), for 2.6 times the KB (44.8 to 116.4); the card keeps
171 / 134 / 128 of 224 at 1× and 169 / 135 / 127 at 2× (dots and the leaf gain,
lines, text and the 17 px faces lose about as much). Outline art is built on
Illustration, whose card barely moved either.

So Outline art stays out of `FINE_BY_DEFAULT`. The one image where its 1× is
visibly worse is the pumpkin-patch sample, which opens in Outline art: at 1×
the cider-stand man's eyes are about 1.2 px, under the tracer's 1.5 px dot
floor, and are lost; at 2× all 19 tracked face marks are kept (0.17.1). So
that sample asks for 2× itself (`settings: { recogniseText: true, fineDetail:
true }` in `lib/sample.ts`). In the full app it is applied like its Recognize
text and doesn't follow to the next image; in the guide, `bestSettings`'s
`own` turns it on as if by hand (`autoFine` off), so every look's card and any
look picked after shows the poster at 2×. Every other image pays nothing.

**A blend is labeled by the colors beside it (Dec 10, 2026).** On the
pumpkin-patch sample at 2×, three brows and an eye came out green
(`#455d3f`, `#4a6342`) in Illustration and Outline art: the wagon girl's and
boy's right brows and the cider-stand man's right eye. The stage hook showed
the green was already there at the first labeling, not made by a later merge.
The edge of a dark-brown brow on peach skin, blurred by the enlargement (say
`#765c35`), is about as far from every palette color, so `mixOf` reads it as a
blend of two. It weighs every pair of the palette, and with a dozen colors
nearly anything is a blend of some pair: green and rust explained that pixel
three times better (0.006) than ink and skin (0.018), and its mix fraction put
it at the green end. A blend of A and B labeled C.

`localMixes` (`labels.ts`) reads such a pixel again, in flat art only (not
Poster, not pixel art). One end of the pair must be a color that a pixel within
2 px is plainly labeled (within 0.05 of it; 1.5 px further for each time the
image was enlarged). The other end can be any palette color. It acts only on an
edge (a step of 0.2 to a pixel `scale` px away; soft shading never steps that
far), and only where the pair explains the pixel at least twice as well as the
nearest single color, so a color of its own off the palette keeps what `mixOf`
read. A pixel already labeled either end of the pair keeps its label. Otherwise
it takes the end it holds more of, or, when the other end is no color seen
nearby (a mark too thin to have a plain pixel of its own), the mark's color up
to 0.6 of the way, so a brow blurred to half its ink keeps its width. Each rule
has a test in `labels.test.ts` that fails without it.

Not fixed: on the face sheets' brown skin (`#8d5a3b`), the features' JPEG edge
pixels are *sure* hair (`#4e3831` is within 0.05 of the hair `#4a2c18`), and
hair sits almost on the line from ink to skin, so the pixel is not even read as
a blend. Widening the rule to sure pixels didn't help.

Measured against main (0.17.1, the same tracer as #399's base). `score` and
`score:photos` are unchanged (Poster doesn't run it).

| Measure | main | this |
| --- | --- | --- |
| Marks, pumpkin, kept/right, Logo 1× / 2× | 45/45, 48/48 | 46/46, 50/50 |
| Illustration 1× / 2× | 45/45, 44/41 | 45/45, 48/48 |
| Outline art 1× / 2× | 43/43, 42/39 | 43/43, 46/46 |
| Night-window marks | unchanged | unchanged |
| Faces 1× Logo png / q72 / q45 | 440/426, 399/351, 364/264 | 445/431, 396/347, 369/269 |
| Faces 1× Illustration | 466/451, 431/367, 395/279 | 470/455, 426/362, 393/280 |
| Faces 1× Outline art | 466/451, 401/339, 375/265 | 470/455, 399/337, 377/268 |
| Faces 2× Logo | 592/547, 431/381, 423/374 | 595/550, 434/386, 433/384 |
| Faces 2× Illustration | 618/562, 452/394, 429/378 | 618/562, 454/398, 438/387 |
| Faces 2× Outline art | 620/564, 447/389, 418/367 | 620/564, 449/393, 427/376 |
| Card 1× Logo / Illustration | 189/156/148, 191/156/148 | 189/154/146, 192/160/154 |
| Card 2× Logo / Illustration | 191/152/138, 190/158/140 | 191/156/141, 190/166/142 |
| `score:bench` mean | 98.83 | 98.82 (still-life 98.50 → 98.46) |
| Benchmark, `score:detail` 2× | 99.03, 2172 paths | 99.05, 2138 paths |

Paths: the pumpkin within 1–2.5%; night-window up 1% at 1× in Illustration
and Outline art, 3% in Logo, but 8% in Logo at 2× and 16% in Outline art at 2×
(1549 to 1802). Its labels differ in 0.05% of pixels; the jump is the shading
pass (`shadingSteps`) reading the string lights' glow as one more band of tan,
which flips with any small change to the labels there. The face sheets' JPEG
1× losses (2 to 5 at q72) are 10 px faces at the noise floor. In the
cider-stand crop at 2× one cream sliver beside the man is now drawn as its
pixels: removing the green fringe joined a small orange patch to the orange
beside it, so it is no longer merged as a speck, and the chain beside it
crosses another and falls back to its pixel outline (#375).

**Flagging likely-bad traces (Dec 10, 2026, #405).** `traceWarnings` (the
command line prints it, and the app's batch can show it, #284) has three
checks, each with its limits set from data: `node scripts/warnings-data.mjs`
traced every image `score`, `score:photos` and `score:bench` use (the badge
and 18 SVG fixtures drawn at 640 px and saved as JPEG q72, the three photos,
the benchmark's eight JPEGs) and the app's four samples, 34 images, with all
seven presets through the built package, at full size as the command line
does. Each image was marked with the presets that suit it (the ones the scores
and samples use it with): 60 suited pairings, which must stay quiet, against
178 others, among them the known-bad 16 of a photo (the three and the cardinal)
traced with Logo, Illustration, Outline art or Pixel art.

| Measure | Suited pairings, highest | Other pairings, but Pixel art, highest | Pixel art on art that isn't pixel art |
| --- | --- | --- | --- |
| Shapes a megapixel | 1,933 (cardinal, Poster) | 2,858 (cardinal, Illustration) | 1,824 to 172,617 |
| SVG bytes a pixel | 1.27 (451 × 300 photo, Poster) | 0.82 | 0.41 to 14 |

Shape and byte counts don't tell a photo traced with Logo from one traced with
Poster: Poster on the four photos makes 699 to 1,933 shapes a megapixel, Logo
794 to 2,008, and Poster's files are the larger. What they do catch is a trace
following grain: Pixel art on anything but pixel art. So:

- `many-shapes`: 5,000 a megapixel (an average shape under 200 px), and at
  least 2,000 shapes so a small icon never counts. 2.6 times the suited
  highest; it flags Pixel art on 28 of the 34 images. The six it misses are
  smooth gradient fixtures where Pixel art made 747 to 1,805 shapes.
- `large-svg`: 2 bytes a pixel (half the raw RGBA), and at least 100 KB. 1.6
  times the suited highest; 17 of the Pixel art traces.
- `photo-flat-preset`: `guessPreset` alone was no use, since it calls Poster
  for detailed paintings and gradient art too: gradients-outlined and
  -multistop (31 and 33 colors cover 90%, against a limit of 30), the
  benchmark's still life (95), the pumpkin poster (133) and the night window
  (61), all suited to a flat preset. Grain and soft shading split them:

  | Image | Cover colors | `noiseLevel` | `shadeLevel` |
  | --- | --- | --- | --- |
  | chelsea, coffee, rocket, cardinal (photos) | 36–78 | 0.075–0.194 | 0.028–0.124 |
  | gradients-outlined, gradients-multistop | 31, 33 | 0.015, 0.006 | 0.285, 0.216 |
  | still life (benchmark) | 95 | 0.042 | 0 |
  | pumpkin patch (sample) | 133 | 0.099 | 0 |
  | night window (sample) | 61 | 0.061 | 0.026 |

  A photo here is `guessPreset` saying Poster, `noiseLevel` 0.05 or more and
  `shadeLevel` 0.01 or more; it flags all 16 known-bad pairings. Line art and
  Centerline on a photo aren't flagged: a drawing made from a photo is a
  reasonable thing to want.

Of the 60 suited pairings one warns: the night window with Illustration. It
is a generated painting with a photo's grain (0.061) and a glow's shading, and
the next nearest photo is the rocket at 0.075; a noise limit of 0.07 would
spare it, on a margin too thin to trust. No score, bench or photo fixture
traced with its suited preset warns.

How close the trace is to the image isn't checked: it needs the SVG drawn back
into pixels (`score:bench` uses resvg, a native module), and the package has
no renderer; writing one for its paths, strokes and gradients is a project of
its own.

**JPEG speed (Dec 2026, #437, #438, #439, #440).** Between 0.19.0 and 0.20.1 a
JPEG trace doubled in time: each clean-up pass 0.20.0 added was fast enough
alone, and nothing added them up. Measured on four JPEGs at 1000 px (Node 22,
fastest of two runs turn about, ms):

| Image | 0.19.0 | 0.20.1 | Now |
| --- | --- | --- | --- |
| Mascot, Logo | 2,650 | 6,292 | 2,840 |
| Icons, Logo | 1,954 | 4,192 | 2,108 |
| Still life, Illustration | 4,174 | 9,373 | 5,077 |
| Badge, Logo | 2,256 | 5,912 | 2,854 |

Every SVG is byte for byte what it was, on 214 traces (JPEGs in two presets, at
2× too, and every fixture in every preset, as PNG and as JPEG).

What changed. `hairlinesOf` ran twice, once only to ask how much of the line
work swells; now each color is measured once, and again only where a line
already drawn crosses it. Passes that flooded the regions themselves read them
from the `RegionMap`, which also keeps each region's outline length, and
`components` joins runs of pixels instead of single ones (an image has far
fewer). The noise smoothing skips a window of one color, and has a loop with
nothing to test for the pixels away from the border, transparency and thin
lines. `oklabInto` remembers the colors it converted last. The rest is pixels
inside a fill skipped early, and no arrays made per pixel.

That left it 10 to 25% over 0.19.0: the new passes' own work (hairlines,
tapers, necks, seams, faded ends), which the traces are better for (#451 found
none to remove).

A second round (#439) took that back, mostly from work both versions do, and
the SVGs are again byte for byte the same (441 traces: the held-out images in
every preset). Against 0.19.0 on `speed-check`'s images (fastest of three runs,
ms):

| Image | 0.19.0 | Now |
| --- | --- | --- |
| Truck, JPEG, Logo | 3,336 | 3,376 |
| Truck, JPEG, Illustration | 3,935 | 3,919 |
| Painted, JPEG, Illustration | 1,916 | 1,479 |
| Emblem, JPEG, Logo | 1,280 | 559 |

The noise smoothing is the largest single cost, about a quarter of the truck's
time, and its inner loop is a fifth faster: a pixel is read once as a whole
number instead of three times as bytes, its weights are kept in 64 bits (32-bit
ones were widened at every tap), and the sums say they are whole numbers, so
the engine doesn't check them for overflow. The search for thin lines leaves a
direction once one side rules it out. A curve fit works out each point's cubes
once for its three uses. The rest is sets, strings and closures made per pixel
or per color, now plain arrays and numbers (`joinTapers`, `splitNecks`, the
palette's `weigh`).

`scripts/speed-check.mjs` now times every pull request that touches the tracer.

Tried and dropped: skipping, in the second and third smoothing pass, windows
the last pass left as they were. Rounding keeps moving a level here and there,
so it skipped only 1% more pixels.

*The second round (#439).* Another 6% less over `speed-check`'s six images, with
the same SVGs (441 traces: every held-out image in every preset). `joinTapers`
stamps arrays rather than Sets and remembers the pairs it refused, `components`
reads each pixel once, `joinSpeckDiagonals` stops after a round that joined
nothing, and `Math.hypot`, slow in V8, gives way to `hypot2` and `hypot3`, which
return the same bits. Those six images now take what 0.19.0 took (1% less in
all), but not each one: the truck JPEG is 21% over in Logo and 5% in
Illustration, the painted JPEG 16% under. What is left is spread thinly over
many passes, so the next real gain needs fewer passes or less for them to do.

*Not one shared analysis (#452).* The passes were thought to work out the same
regions and thin parts again and again. Counted on the truck JPEG in Logo, 33
such searches take 159 ms of about 3,500, and only 13 ms of that repeats one
already done: `RegionMap` shares the rest. An object holding every such fact
would save under 1%.

**The guide traces in full only the look you pick (Dec 2026, #444).** It used
to trace every card twice, a 512 px copy and then full size at 2×, in a worker
beside the app's own, so the best guess was traced in full twice over and the
other cards kept both cores busy after it. The picked card now shows the app's
own trace. From opening the image to the best guess in full, on 4 cores:

| Image | Before | Now |
| --- | --- | --- |
| Blue jay, Logo (mean of two runs) | 15.2 s | 11.4 s |
| Pumpkin patch, Illustration (one run) | 76.5 s | 63.1 s |

The first quick card is as fast as it was (about 1 s and 3 s). What is left is
that one trace at 2×. The other looks stay 512 px previews, which undersell a
poster's faces and fine lines until you pick them.

**Automatic symmetry mirrors the shapes, not the pixels (Dec 2026).** The trace
of an image found 98% symmetrical or more is put through the Mirror tool's own
booleans (`useSymmetric`, `mirrorTrace`); between 95% and 98% it is only
offered, since a drawing that far off may be off on purpose. Mirroring the image
before tracing was tried first and doesn't work. On `npm run score`'s fixtures
(Logo, 640 px JPEG q72), share of the drawing that differs from its reflection:

| | Emblem | Pinwheel (turn of 5) |
| --- | --- | --- |
| Traced | 0.30% | 1.18% |
| Image made symmetrical, then traced | 0.41% | 1.31% |
| Traced, then shapes mirrored or turned | 0.00% | 0.00% |

The tracer isn't the same under a reflection (where each edge's nodes land
depends on which way it is walked), so symmetric pixels still give lopsided
edges.

**Tracing one area at 2× needs its own trace (Dec 2026).** A trace at 2× whose
image is sharp only where you want detail, and a 1× copy enlarged everywhere
else, costs as much as 2× everywhere. Pumpkin patch, Outline art, on 4 cores:

| | Nodes | Size | Time |
| --- | --- | --- | --- |
| 1× (1073 × 1600) | 17,499 | 550 KB | 17.1 s |
| 2× | 23,681 | 867 KB | 62.7 s |
| 2×, with a 1× image enlarged | 23,292 | 849 KB | 62.0 s |

The fitter's tolerance is in traced pixels, so an enlarged soft image still
gets twice the nodes per edge. So the painted area is traced on its own, at 2×,
and its shapes are set into the 1× trace (Clean up's Detail brush, `lib/detail.ts`).

Two things the first build got wrong on the poster's hayride riders, kept here
because they're easy to get wrong again. Tracing the area in exactly the trace's
colors (`palette`) turns off the tracer's own clean-up of shades, and a face came
out patched with a shade of its skin; picking as many colors as the shapes round
the area have, then taking each to the nearest of the trace's, doesn't. And
pieces that only touch along the area's edge show a hairline of what's under
them, so the area's shapes are cut to the area grown by 0.75 px (not with
Tiled). The grown area must put its dabs where the area's are: grown dabs spaced
by their own, larger radius dipped 1.2 px inside the area between dabs, and the
paper showed through in dashes.
