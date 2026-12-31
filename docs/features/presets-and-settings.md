---
order: 1
---

# Presets and settings

**Look**, the second of the steps in the header. A preset is a starting point: it picks the tracer and sensible
defaults, and every setting can be changed afterwards. Changing anything
re-traces within about 120 ms of the last change.

On a wide screen the Look step's panel shows every preset as a small trace of
your image as Clean up left it, made from a 512 px copy once the image's own
first trace is in (Pixel art from 256 px), with the best guess marked. Logo, Illustration,
Outline art, Line art and Poster show at once; Centerline, Pixel art and Low-poly are
under **More looks**. Under them, **Fine-tune** has Colors, Ignore specks and
Smoothing (Adjust leaves those three out there), and **All settings** has the
Prepare and Adjust rows with every other setting. A phone has the same tiles, under the image.

## Presets

| Preset | For | Tracer | Defaults |
| --- | --- | --- | --- |
| **Logo** | Few flat colors, crisp corners | Inlay | 8 colors, specks 8 px, smoothing 1.5, corners 45° |
| **Illustration** | More colors, smooth curves | Inlay | 24 colors, specks 4 px, smoothing 1, corners 60° |
| **Outline art** | Drawn outlines kept as editable lines | Inlay, with lines as strokes | 24 colors, specks 4 px, smoothing 1, corners 60° |
| **Line art** | Ink drawings and scans, one color | Inlay | Threshold Auto, specks 6 px, smoothing 1.5, corners 45° |
| **Centerline** | Single strokes for plotters and engraving | Inlay (skeleton) | Threshold Auto, specks 4 px, smoothing 1.5, corners 45°, stroke width measured |
| **Poster** | Photos flattened into color bands | Inlay (quantized palette) | 24 colors, specks 8 px, smoothing 1, corners 90°, stacked |
| **Pixel art** | Hard edges, nothing smoothed | Inlay (pixel staircase) | Its exact colors (up to 32); on an image that isn't pixel art (its top colors cover under 90% of it), clustered colors as Poster picks them. No speck filter, up to 4096 px |
| **Low-poly** | Flat triangles, more of them along the edges | Triangles (Delaunay), not traced outlines | 32 colors, about 2,000 triangles. Fine-tune and Adjust show a **Triangles** slider (200 to 10,000) in place of Ignore specks and Smoothing |

**Each image opens on the preset that suits it**, so its first trace is the
right kind: Poster for a photo, Illustration for a drawing in many colors, Line
art for ink on paper, Logo for the rest. The Look step marks it as the best
guess. An image counts as many-colored when it takes more than
30 colors, at 4 bits a channel, to cover 90% of it drawn at 96 px, and grain and
soft shading tell a photo from a drawing.

**A preset you pick is yours.** Pick another one and the next images open on it
too, with your sliders. If one looks like a photo, or (on Logo) a drawing in
many colors, a line suggests Poster or Illustration instead, with a button to
switch. Taking that suggestion, or going back to the preset the app picked, lets
it pick again for the next image.

## Prepare

Optional steps run before tracing, in your browser:

- **Remove the background**: U²-Net finds the subject and everything else
  becomes transparent, so it isn't traced. It works the same in every preset,
  in one of two ways, picked from the image:
  - *A drawing on a flat background* (its edge is one color) is cut along
    that color, so the cut follows the drawing's own edge exactly. The model
    only settles what color can't: an area of the background's color that the
    subject encloses is a gap and goes (between a bird's foot and its branch),
    unless the model is sure it is part of the subject (the white bars on its
    wing).
  - *A photo* is cut along the model's outline, which is soft and 320 px
    across, so expect a rougher edge.

  **Ignore holes**, under it, keeps the subject solid: nothing inside its
  outline is cut away. Use it when a gap that should stay filled goes
  see-through.
- **Upscale 4× with AI** (images under 512 px): Real-ESRGAN rebuilds a small,
  blurry image at four times the size, with sharper edges, and that is traced.
  Upscaling can take half a minute, so the image is traced as it is first, and
  the sharper trace takes its place when it's ready. If the model can't
  download, the first trace stays. If you've edited shapes or colors by then,
  the first trace and your edits stay, and a note under the canvas offers to
  trace the upscaled image instead.
- **Trace at 2× for fine detail** (images 512 px and up, below 3200 px): the
  image is enlarged up to twice its size (3200 px at most), with no blur, before tracing, so 1 px
  lines and small features survive, like the eyes and mouths on a painted
  poster. Not AI. Slower (about 2.5× on an 820 × 1162 poster, 3–4× on most
  images), and the file is bigger (2–3×; 3–8× in Poster). Off by default;
  an image opened after arriving from the site ([Starting from the site](guided-trace.md))
  has it on for Logo, Line art and Illustration, where it
  pays most, and off for Outline art and Poster until
  you turn it on (picking another look follows that look's
  default, until you touch the switch). The pumpkin-patch sample opens with
  it on: in Outline art at 1× the smallest
  faces' eyes, about 1.2 px, are lost.
- **Remove blur** (Logo, Illustration, Outline art): for a soft photo,
  screenshot or enlarged copy of a logo. Blurred, each edge is a ramp, and the
  ramp's middle traces as a band of an in-between color around every shape (a
  pale halo between a navy outline and white paper); thin lines fade into
  their ramps and drop out. This measures how blurred the image is, place by
  place, finds the few flat colors it is made of, and works out the flat
  shapes that, blurred the same way, would look like your image. Those are
  what get traced, so shapes meet edge to edge again and thin trim keeps its
  color. A color fringe around the edges (common in phone photos) is taken
  out on the way. The app suggests it when an image's edges measure soft. Not
  AI. Slower: about 4 s for a megapixel image. Images whose edges are already
  crisp are left as they are. It is for flat color: shading and gradients
  come out as flat areas, line drawings are left as they are, and where the
  blur is very heavy (wider than the details themselves) small details come
  back rounded or not at all.
- **Smooth painted shading** (Logo, Illustration, Outline art): before the
  colors are picked, each pixel is averaged with nearby pixels of a similar
  color only (a bilateral filter), so brush and JPEG noise inside a shadow
  evens out while the edges between colors stay sharp. Without it, a painted
  shadow traces as flecks of the two nearest colors. On a painted film poster
  at 2× it made the arm and neck shadows whole shapes, kept the face lines, and
  cut the file from 3.3 MB to 2.1 MB, for about 4 s more. Thin lines a pixel or
  two wide that are too faint for the filter to keep (a leaf's veins in a JPEG)
  are found first and averaged only along themselves. Not AI. Off by default:
  flat art has no noise to remove.
- **Keep painted outlines** (Logo, Illustration, Outline art): before smoothing
  and picking colors, thin lines darker than both their sides (a black-hat
  filter) are darkened, so a faint painted line labels apart from what it
  parts. Only lines that run a while: short dark marks are texture. On the
  painted poster at 2× it brought back the mouth, eyes, brows and jaw lines,
  for twice the paths (2.1 to 3.6 MB with smoothing). The lines it finds are kept through smoothing and the
  clean-up after labeling, so a dark outline between two dark areas (the
  poster's trousers on a dark background) stays and keeps them apart. One line
  often labels as a few dark shades along its length; its pieces join each
  other (never what the line parts), which took 9–15% off the file on crops of
  the poster, at 1× and 2×. Not AI. Off by default.
- **Recognize text** (experimental): Tesseract finds and reads the text, then
  each block of text is matched to the closest of 108 Google Fonts
  families (467 styles) by drawing the same words in every one and keeping the
  best overlap. The words come out as outlined glyph shapes in that font, at
  the measured size and color, like *Create Outlines* in Illustrator, and the
  tracer draws the rest of the image without them. A block that matches no
  font well (custom lettering, a script logo, text the OCR misread) stays
  traced. Letter-spaced text is matched with its spacing. Text over artwork (a
  poster's title line across the picture) is redrawn too when the OCR is sure of
  it, and only its letters are painted out, each from the picture beside it;
  small capitals are matched as smaller capitals after a full one. Works best on clear text over a flat color, 18 px tall and up: on a
  benchmark of 60 images it picked the right family 57 times and the weight
  54, with the size within about 1%, but small text in a damaged JPEG is often
  a lookalike. The text shapes are ordinary shapes: recolor, edit or delete
  them like any other. Only in the color presets (Logo, Illustration, Outline
  art, Poster): Line art keeps to one ink, and Centerline and Pixel art trace
  text as usual.

The models download from this site the first time (4.4 and 4.9 MB, plus the
3.7 MB runtime; for text, Tesseract's 1 MB engine, its 3 MB English model and
7 MB of fonts), then the browser caches them; the image isn't uploaded. The
traced, compared-against image is the prepared one. The settings are kept
when you change preset.

## Settings

**Colors** (2–64): the cap on palette colors. Fewer means a smaller file. Set
it a little *above* the number of colors you see: anti-aliased edge shades
compete for slots, and with too low a cap two real colors merge into one.
Flat art stops at the colors it has, so the cap only matters on painted art,
where a background with more shades than the cap takes every slot: at 16 on a
painted film poster, skin had no color of its own and split between the white
shirt and a dark tan, in ragged patches. Illustration's 24 gave it skin and its
shadow (about 6% more file).

The palette is the colors the image has most of, so a shape in a shade of its
own that is close to a commoner one used to be drawn in that one: a dark
book cover in the green of the leaves beside it. When the cap leaves room
(the image has fewer colors to pick than *Colors* allows), each flat shape is
measured inside, and shapes clearly off their color get their own, shared by
the shapes of that shade: up to 16 more colors (Logo, Illustration, Outline).
A cap that holds the palette back is taken as a limit and adds none, and
neither do your own colors.

**Grays only** (Poster, Illustration): trace in shades of gray instead of
colors, like Illustrator's Grayscale mode, for laser engraving, one-color
print or a black-and-white photo. Each pixel becomes the gray of its own
lightness (OKLab L) before the palette is picked, so *Colors* becomes
*Grays*: how many shades, white and black included. Two colors of the same
lightness, such as a mid red and a mid green, become one gray. Off with *Use my
colors*, whose colors are traced as they are. Kept when you change preset.
In the package it's the `grayscale` option.

**Use my colors** (Logo, Illustration, Outline art, Poster): trace with only
colors you choose, such as vinyl stock, embroidery threads, screen-print inks
or brand colors. Paste hex codes into the box (commas, spaces, semicolons or
new lines; the `#` is optional) and press *Add*, or use the eyedropper beside
it to add a color from the image. Each pixel takes the nearest of your
colors, and anti-aliased edge pixels that mix two of them are split between
the two, so shapes are found with your colors, not traced in the image's and
recolored afterwards (which is what *Replace* and *Merge* do). While it's on,
*Colors* is hidden, gradients are off (their stops come from the image),
*Target size* doesn't try fewer colors, and text set as type takes the
nearest of your colors too. Up to 64. The list is kept when you change preset
or open another image, and switching it off keeps it for next time.

**Ink is** (Line art, Centerline): *Dark on light* or *Light on dark*. Line art keeps one
side and makes the rest transparent; *Light on dark* inverts first. It's chosen
automatically when the image's border is dark, which turns a white logo on black
into black shapes on transparent in one step.

**Lines only** (Line art, Centerline): keeps only the drawn lines: ink darker
than both of its sides. A shadow, a dark mug or a green leaf is darker than
the paper but not darker than both sides, so it's left out instead of coming
out as solid black. It's on when you pick Line art or Centerline for an image
in color, and off for black-and-white ink, where solid blacks (tattoo flash, a
stamp) are usually meant. The line width is measured from the image, one
width for the whole image: a line much bolder than the rest (a thick outer
contour around fine detail) can drop out with the dark areas, and lines closer
together than their own width can merge into an area and drop out in places.
Turn it off for those.

**Ink threshold** (Line art, Centerline): which gray counts as ink. *Auto* (the
default) splits ink from paper by the image's own shades, so colored ink
works as well as black. *Manual* sets the level yourself (1–254). *Uneven
light* compares each pixel with its surroundings instead, for photos of paper.

**Stroke width** (Centerline, Auto or 0.5–24 px): Centerline draws each line
of ink as one stroke down its middle, rather than the outline around it, which
is what a pen plotter, a laser engraving a single line, or a cutting plotter
with a pen wants. *Auto* uses the width measured from the ink (shown beside
it); set it to your pen or bit and the strokes keep their path. Widths are in
the traced image's pixels, like every other setting. Where lines cross or
branch, strokes that carry straight on stay one stroke, so the pen lifts less.
Strokes can be recolored, moved, scaled (their width scales with them) and
node-edited like shapes; *Mirror* works on filled shapes only, so it's off for
them. A 2048 px drawing with thick ink traces in about 1.5 s.

**Close small gaps** (Line art, Centerline and Outline art; on by default):
joins a line across a break of a few pixels before tracing, so an outline
that came out in pieces (a JPEG, a faint stretch of pen, a stroke stopping just
short of the one it meets) is one line again, and a *Fill* inside it stays
inside. Only gaps up to about one and a half times the line's width, and 5.5 px
at most, are closed, so dashed lines and gaps drawn on purpose stay open; turn
it off to keep every gap as drawn.

**Ignore specks** (0–32 px): regions smaller than this many pixels squared merge
into their surroundings. Raise it for noisy scans or JPEG speckle. In Logo,
Illustration and Outline art it is in the image's own pixels when *Fine detail*
enlarges it (up to 2×, for an image 512 px and up), so it clears the same
specks as at the image's own size; in Poster and Line art, and for an image
under 512 px (always enlarged to 1024 px, up to 8×, and softened), it is in the
pixels traced. A small mark that clearly stands out from the one color
around it (a dot, the eye in a small face, a hairline, a leaf's vein) is kept
when it is as long as this, or, a dot, from an area that grows faster than
this (2 px at the default 8, 35 px at 25), so raising it still clears faint
small text; a hairline
thinner than a pixel is joined up first, so it is not cleaned away in dashes.
In Logo, Illustration and Outline art the outline, hair or brow a pixel or two
from an eye doesn't stop it counting as a mark, and an eye that blurs into
in-between colors (a dark eye on skin that would come out orange or green) is
drawn in the dark color it is a blend of.
In Logo and Illustration such a line is then drawn at the width the image shows,
a shape on the one it crosses (not with Outline art or gradients, or when the
image is enlarged more than 4×).
In Logo, Illustration and Outline art, small shapes far from every color
around them (letters) are also kept from an eighth of that size up, so small
text survives the default; raise it further to clear them too, or for dark
dust on a scan. Poster keeps such spots too (the glint in an eye), unless
they are a blend of the colors on either side.

**Smoothing** (0–3): how loosely the outline is followed. It sets the fitting
tolerance: 0.25 + 0.5 × smoothing px, so the Logo default of 1.5 is 1 px, and
the slider shows that tolerance (±1.00 px). Higher means fewer nodes and a
smaller file.

**Corners** (0–180°): bends sharper than this stay corners; gentler ones become
curves. See [Curve fitting](../how-it-works/curve-fitting.md) for how a corner
is told apart from a tight curve.

**Exact shapes** (Logo, Illustration, Outline art, Line art; on by default): an outline
that is a circle, an ellipse, a rectangle, a rounded rectangle or a regular
polygon is drawn as that exact shape, with true right angles and equal sides,
instead of curves fitted to its pixels. Only outlines that follow the shape
closely all the way round count, and only those with a single color round
them (a circle overlapping another shape stays fitted). Turn it off to keep
every outline as traced.

**Outline art's lines**: Outline art is Illustration, except that the
outlines of a flat illustration become single lines of even width down their
middle (stroked paths with round ends), instead of thin filled rings, and the
fills either side meet under each line's middle, so nothing shows through if
you move or thin a line. A color counts as lines when it stands out from the
paper and at least 30% of it is in thin, long parts (up to 8 px wide); an
outline that runs into a solid area of the same ink still counts. Its
anti-aliased edges and any darker shade a lossy save left along it join the
line. Each connected piece is then measured, and only the long ones (eight
times as long as wide) near the color's usual width become lines, at that
width: small lettering (under 2.5 px), short marks, dots and a heading in the
same ink stay shapes, since a centerline can't follow letters well. The widths
grow with the image when it was upscaled for tracing. On the outline test
illustration it is as accurate as Illustration (2.06% of pixels wrong against
2.01%) with a quarter fewer nodes and a 30% smaller file. The lines can be recolored, moved and node-edited like
Centerline's strokes, and as with Centerline, *Mirror* is off.

**Shapes** (Logo, Illustration, Outline art and Poster): *Cut out*, the
default in every look but Poster, traces each edge once and shares it with the shapes
either side, so neighbors fit exactly. In Logo, Illustration and Outline art a
shape painted on another is written whole beneath it (the background under
everything, a leaf under its veins), so no seam shows through, which also suits
layered vinyl and print. *Tiled* (those three looks) cuts every shape out, so
none overlaps another: for pieces cut on their own, such as inlay, marquetry
and knockout screen print. Cut out, a JPEG's hairlines (the white lines between a low-poly drawing's facets, a
thin rule across a panel) are strokes laid over the shapes, which meet under them; Tiled keeps each line a shape
in a gap of its own. In Poster, *Cut out* is tiled. *Stacked* draws each shape whole, one on another: in flat
art a shape partly hidden behind another is completed (a disc behind a bar
stays a disc); in Poster larger shapes come first, and each shape reaches
under the neighbors drawn after it, so no hairline seam shows. Poster stacks
by default: cut out, its photos come out about 15% less accurate (for files a
quarter smaller).

**Gradients** (the color looks but Pixel art): soft shading, which a
palette would split into bands of flat tints, is traced as one shape filled
with a linear or radial gradient (round or oval), when the gradient fits it far better than
a flat color. Illustration and Outline art start with it on. Logo and Poster
turn it on by themselves when the image has soft shading, and the switch then
says so; flat art measures as having none and traces flat as before. A
choice you make on the switch holds until you open another image. On a test drawing of a shaded sky, hill and ball that took the
error from 32.5% of pixels wrong to 0.19%, with 6 shapes instead of 20.
A shaded shape's color in the palette is its average: replacing that color
fills the shape flat in the new one. Gradients work cut out or stacked;
turn them off for a cutter, which can only cut flat color (the
Cricut, laser and screen printing setups do). Your own colors turn them off.

## Target size

Under the settings, *Target size*: type a size in KB and press *Find
settings*. The app traces the image again and again, starting from the current
settings, and each time takes whichever change costs the least accuracy for
the bytes it saves: smoother curves (+0.5 smoothing), a bigger speck filter, or
one color fewer (bigger steps while the file is far over). It stops once the
file fits, or after 30 traces. Then it says what it chose and what it cost, and
nothing changes until you press *Use these settings*.

Size is the optimized SVG, exactly as exported. Accuracy is the average
difference per color channel (0–255) between the trace, drawn back, and your
image. The search runs in workers of its own, so the preview keeps tracing
while it works; *Stop* ends it. Each step's candidates (smoother, fewer specks,
fewer colors) are traced side by side, one per worker, and weighed in the same
order as before, so the search picks the same settings, sooner: about a third
less time on a four-core laptop.

On the sample badge (4.3 KB), asking for 3.9 KB raised smoothing from 1.5 to 2:
3.9 KB, average error 2.5 → 2.6. On a 600 px photo with Poster (145 KB), asking
for 60 KB took 16 traces and 10 s: 52 KB with 15 colors, specks 24 px and
smoothing 3, error 10.7 → 13.7. When nothing fits, it offers the smallest trace
it found.

## Small and large images

Images under 512 px are always upscaled to 1024 px (up to 8×), smoothed and
softened by a blur of half the factor, before tracing, whatever *Fine detail*
says; *Fine detail* concerns larger images. Images over
2048 px are traced at 2048 px. In between, *Trace at 2× for fine detail*
enlarges them up to 2×, capped at 3200 px; with it on, images over 3200 px are
traced at 3200 px instead of 2048. The panel says when it happens. See
[The pipeline](../how-it-works/pipeline.md).

## Changing settings after editing

Color edits survive a re-trace. Shape edits (nodes, deletes, mirror) can't, so
once you've made one, changing a trace setting asks first. See
[Undo and the edit model](undo-and-edits.md).
