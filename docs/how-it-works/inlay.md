---
order: 3
---

# Inlay

Inlay is our shared-edge tracer, behind every preset
(`packages/inlay/src/inlay.ts`). Like inlaid wood, every piece is cut to fit its
neighbors exactly. It replaced VTracer for flat art in October 2026, for
pixel art soon after, and for photos (Poster) last, once it had a quantized
palette and stacked shapes ([VTracer](vtracer.md) has the numbers).

## Why we wrote our own

VTracer, as it was in October 2026 (1.0.0-alpha.4), smoothed each outline into
curves without knowing where the corners are. On the sample badge that turned
straight mountain slopes into slow S-bends and peaks into rounded bumps with two
nodes a pixel apart. None of its settings gave straight lines *and* sharp
corners.

The obvious fix, refitting each traced shape, opened a worse problem: hairline
gaps. In cut-out mode every edge between two colors was then traced twice, once per
shape, and two independent fits land a fraction of a pixel apart, so the
background shows through. The answer was to trace each edge **once**.

## The steps

### 1. Label every pixel

Each pixel gets the nearest [palette](palettes.md) color in OKLab (Line art:
ink or paper, by one threshold for the whole image, the image's own Otsu split
by default, or a local-mean one for photos of paper).
Transparent pixels are left out.

A pixel that sits clearly between two colors (anti-aliasing, JPEG ringing)
takes the closest color **among its neighbors** rather than the closest
overall. Otherwise an edge between red and blue grows a one-pixel purple
sliver along its whole length.

Two exceptions in flat art (not Poster). A pixel far from every palette color
(over 0.05) is first read as a mix of the two colors whose blend explains it,
so a gray letter's pale edge counts as gray and white, not as a light blue.
With many colors, though, some unrelated pair can explain a blend better than
the two colors it actually sits between: the edge of a dark brow on skin fits a
mix of the jacket green and the hair's rust more closely than a mix of ink and
skin, and the brow came out green. So, outside Poster and pixel art, such a
pixel on an edge (a step of 0.2 or more to a neighbor) is read again as a blend
of a color that a pixel within 2 px of it plainly is (1.5 px further for each
time the image was enlarged), and any palette color. If that pair explains it
at least twice as well as the nearest single color, the pixel takes whichever
end of the pair it holds more of. When the other end is no color seen nearby (a
mark too thin to have a plain pixel of its own, such as an eye or a brow), it
takes the mark's color up to 60% of the way to the color around it, so a mark
blurred to half its ink keeps its size. It keeps its own color if that is one
of the pair.
A blend of A and B is then labeled A or B, not a third color C. And
a pixel whose neighbors are all one color isn't an edge between two: it's a
stroke too thin to have sure pixels of its own (1.5 px text), and keeps its
color rather than taking the paper's.

### 2. Clean the map

- **Spurs:** a pixel whose eight neighbors are at least seven of one other
  color takes that color. JPEG noise leaves exactly these single-pixel spurs
  and nicks where colors meet, and fitted they became bumps and notches.
- **Specks:** regions smaller than *Ignore specks*² pixels merge into the
  nearest color among their neighbors, smallest first (on photos, Poster,
  the color they share most edge with, of those about as near as the nearest). Lossy compression splits a thin
  stroke into two shades of its ink, and by shared edge each piece joined the
  paper it mostly touches, so the stroke dissolved. In flat art a speck at
  least 0.25 from every color around it (a letter, a dot) is a shape and
  stays, from an eighth of the speck size up (at least 6 px), so raising the
  setting still clears it. On photos the same holds from 0.2, for a spot that
  touches no transparency and isn't a blend of two of its neighbors, and a
  speck-sized group of specks is first gathered into its core's color: the
  glint in an eye is a core in a ring of blend, and went speck by speck.
  Flat art gathers a small mark's core and its blends the same way (an eye
  1–2 px wide, blurred by a JPEG or an enlargement into the palette's
  mid-tones), and a mark is judged beside the outline or hair a pixel or two
  away as if they weren't there; one labeled a mid-tone is drawn in the ink
  it is a blend of.
- **Shades of one color:** two palette colors that are nearly the same and
  blotched into each other, region by region, become whichever is nearer the
  region's mean (noise splits one shade between them). On photos (Poster)
  only clusters under 0.035 apart, and a thin line blotched with a chain of
  them, as a drawing's outline is with several near-blacks, takes one color
  end to end. Colors that meet along a clean edge stay apart.
- **Gaps** (Line art, and Outline art's lines; `closeGaps`): the ink is
  thinned to its skeleton, and each line end's direction and width are
  measured a few widths back from it. Two ends that point at each other
  across a gap join, and an end that points at other ink close by reaches it
  (a T that stops short), painted at the line's width, shortest gap first.
  A join must cross exactly one gap (ink, paper, ink), no wider than 1.6 line
  widths and 5.5 px: a JPEG's or a faint pen's breaks are a few pixels on any
  line, where dashes, and gaps of a width on a heavy line, are drawn. After
  Fourey, Tschumperlé and Revoy (VMV 2018, GIMP's line art fill), on the
  skeleton rather than the ink's border.
- **Slivers** (flat art): regions under 2 px wide on average merge into a
  neighbor within 0.12 of their color in OKLab, so a letter stem dark at its
  edges and lighter down its middle becomes one shape, not a spike-prone
  strip inside another. A hairline of a color of its own has no neighbor
  that close and stays.
- **Thin lines** (flat art, the picture's own palette): a pixel takes the
  color that covers most of it, so a line under a pixel wide, which covers
  most of none, has no label at all, or one in dashes. But it still changes
  every pixel it crosses, and by an amount that says what it is: across a
  line of width *w* and color *C* on a flat color *B*, the pixels' differences
  from *B* add up to *w* × (*C* − *B*), whatever the line's angle and
  wherever it falls on the grid. So after the clean-up the tracer reads the
  image again (as it was given, before any smoothing), row by row and column
  by column, for a short bump with the same flat color either side; links
  the bumps into lines; and for each long, steady one finds the palette
  color the bump points toward and, from the sum, its width. The pixels down
  its middle take that color, and the line is then drawn at the width
  measured, not the pixel's: its middle fitted once, and its outline that
  curve moved half the width to each side. It is still a filled shape on the
  shape it crosses (step 5), and that outline is the one edge both use, so
  *Tiled* cuts a hole of exactly its shape. In a JPEG a line must be a color the
  palette has and stand clear of the ringing beside an edge; in an image saved
  without loss a line of a color with no shape of its own (a red hairline)
  is drawn one pixel wide in the blend that shows. Not with your own palette,
  on gradients, in Outline art, whose lines are strokes already, or in an
  image enlarged more than 4× (a very small one), where the blur between
  two marks reads as a line.

### 3. Walk the boundaries

Regions are 4-connected components of one color. The tracer walks the cracks
between differently labeled pixels. Where three or more regions meet (or two
meet diagonally) is a **junction**; each boundary between two junctions is one
**chain**, with one region on each side. Boundaries with no junction (an island
inside one color) are closed loops.

### 4. Fit each chain once

Every chain becomes lines and curves exactly once, by the
[curve fitter](curve-fitting.md). Nothing about the fit depends on which side
it's viewed from.

In a clean image (nearly every pixel inside a shape exactly its palette
color, as in a PNG export), the fitter gets points between pixels instead of
the pixel-edge staircase: the anti-aliased pixels either side of an edge say
how much of each color they hold, which puts the edge to within a tenth of a
pixel. JPEGs and photos skip this, since their noise would move edges.

A line within 1° of horizontal, vertical or 45° is then made exactly that,
turning about its middle (or about the chain's end, which stays put so the
edge is still shared), and the nodes beside it move to where the snapped lines
meet.

With `exactShapes` on, a closed chain (one neighbor all the way round) is first
checked against exact shapes (`packages/inlay/src/shapes.ts`). The pixel
region's area, centroid and second moments give the candidate directly: an
ellipse with semi-axes a and b has variances a²/4 and b²/4 along its axes, a
w × h rectangle w²/12 and h²/12, and a rounded rectangle's corner radius is
what its corners lose from the bounding box's area. A regular polygon's size
comes from its area and its turn from the corners the fitter found. The
candidate is kept only if the midpoints of the outline's pixel edges lie within
0.3 px of it (RMS) and 0.85 px at worst; otherwise the chain is fitted as
usual. Because the chain is shared, both neighbors get the same exact shape.

### 5. Build the shapes

Each region's outline is its chains joined end to end, reversing the ones it
sees from the other side. Where a region touches itself at a corner, the walk
turns left, which keeps diagonal neighbors as separate shapes. Holes are
wound the opposite way, so the default fill rule cuts them. Each region is one
`<path>`, largest first.

Cut out (`shapes: 'cutout'`, the default in Logo, Illustration and Outline
art), each shape is then written whole under the shapes painted on it.
Shapes are painted largest outline first, and each is painted on the neighbor
it shares the most edge with among those painted before it. Its path is its
own region plus everything painted on it, however deep, without the holes those
sit in: the background is one shape under everything, and a leaf runs on whole
under its veins. Two paths are then either nested or side by side along one
shared edge, never partly overlapping, and the visible shapes still tile.

Why: a thin shape and the notch cut for it in its host are anti-aliased
separately, so along both its edges the color painted beneath shows through,
and a 1–2 px shape is all edge (a 1 px vein cut out of its leaf rendered as a
blend of the vein and the white under the leaf). Written whole, the host is
solid under the vein, and each edge is drawn once over solid color. On
PerfectVector's benchmark (`npm run score:bench`) it took the mean match from
98.61% to 98.83% and the still life from 97.72% to 98.51%, past PerfectVector's
98.24%, with 12% smaller files ([ADR 0009](../adr/0009-shapes-whole-under-what-is-painted-on-them.md)).

With `shapes: 'layers'` (Poster's default, and *Stacked* in the app), shapes
become layers instead. Where the boundary between two shapes ends at a third, the
shape whose outline carries straight on is in front and the one whose outline
turns there is behind. Each hidden run of a back shape's outline is completed
as the circle or corner its visible part implies, or a smooth curve, and kept
only if it stays under the shapes in front. Shapes are painted back to front.

**Result:** neighboring shapes share the *same* fitted edge, with no gaps.
A shape painted on another lies wholly on it; with `shapes: 'tiled'`
every shape is cut out and they tile with no overlaps at all, which is what a
cutter that cuts each piece on its own needs. A unit test traces a three-color
image and checks the shapes' areas add up to the whole image to within 0.2%.

## Numbers

On the sample badge, scored at 4× against the clean art
(see [Measuring quality](measuring-quality.md)):

| | Wrong pixels | Nodes | Size |
| --- | --- | --- | --- |
| VTracer (previous Logo settings) | 0.86% | 259 | 7.3 KB |
| Shared edges, first version | 0.74% | 167 | 5.0 KB |
| Corners by their sides, round ends | 0.70% | 177 | 5.4 KB |
| + exact shapes | 0.54% | 175 | 5.4 KB |
| Current (December 2026) | 0.47% | 135 | 3.9 KB |

VTracer 1.0.0 is measured in [VTracer](vtracer.md).

## Limits

- A line one pixel wide survives the spur cleanup but loses up to two pixels at
  each end, because an end pixel looks exactly like a spur. Small images are
  upscaled first, so this rarely matters.
- Soft shading is put back together as gradient fills where a gradient fits; where none does (a fade with no edge of its own, or with Gradients off) it becomes bands, one region per palette color. Use Poster for photos.

## Pixel art

Pixel art skips the clean-up and the fitting (`pixels: true`):

- **Palette:** the image's exact colors, most-used first
  (`exactPalette` in `packages/inlay/src/palette.ts`). Histogram peaks would drop a
  one-pixel eye for being rare and fold two close shades into one.
- **No despur:** a lone pixel is deliberate.
- **No fitting:** each boundary is its exact pixel staircase, with straight
  runs joined into single lines (`staircase`). Every node sits on a pixel
  corner, with no handles.

On a 16 × 16 test sprite (7 colors, two close skin shades, a one-pixel eye)
Inlay draws every pixel exactly and VTracer's pixel mode gets 4 wrong
(`apps/app/src/engine/pixel.test.ts` prints both). Inlay used 240
nodes against VTracer's 278 and about the same bytes, with 31 paths against 25,
because its shapes are cut out to tile rather than stacked. On a 1024 px
sprite it took 0.2 s against 0.85 s; on a 1024 px photo picked as pixel art
(a worst case), 6.5 s and 12 MB against 27 s and 20 MB.
(`apps/app/src/engine/pixel.test.ts` checks the sprite on every run.)

