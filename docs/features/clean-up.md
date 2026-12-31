---
order: 0.5
---

# Clean up

**Image**, the first of the steps (in the header, or the dock on a phone), fixes the image before it is traced. A border, a crooked scan or gray
paper each trace badly; fixing them in the image is quicker than fixing the
shapes they become. It's there for images (PNG, JPG, WebP, AVIF, HEIC, TIFF, GIF, BMP), not for
an SVG opened to edit.

The canvas shows the cleaned image, with the current trace as a faint outline
over it while the two still line up. Nothing is traced while you work: leaving
Clean up (for Trace or Edit) traces the cleaned image once. If the drawing has
shape edits, it asks first, because the new trace replaces them; Undo brings
them back.

## Fix in image (F)

Some problems are easiest to spot in the trace: a ragged edge, a gap, a shape
that came out the wrong color. Select the shapes in Edit and press **Fix in
image** in the panel (or F): Clean up opens zoomed on them, with their outline
picked out over the image, so you can fix the pixels they came from. Leaving
Clean up traces again, as it always does, and asks first if the drawing has
shape edits.

## Crop (C)

Drag a box on the image, then drag its edges or corners (or type X, Y, W and
H) and press **Crop** or Enter. Esc cancels. Cutting away a scanner edge, a
frame or a watermark keeps it out of the trace, and a smaller image traces
faster.

## Straighten (L), rotate and flip

- **Straighten:** drag along something that should be level or upright (a
  horizon, a border, a line of text). The image turns by the angle between
  your line and the nearest level or upright. The new corners are filled with
  the image's background color, so they trace as nothing rather than as a
  frame.
- **⟲ 90° and ⟳ 90°** turn by quarter turns, exactly. Type an angle and press
  **Rotate** to turn by any amount, clockwise.
- **Flip ↔ and Flip ↕** mirror the image left to right or top to bottom.

## Brush (B) and eraser (E)

- **Brush:** paint to close a gap in an outline, fill a hole or join a broken
  letter (a hard brush), or to even out a blotchy fill or a gradient that
  splits into two inks (a soft one). Pick its color from the image (*Pick
  from image*, or ⌥/Alt-click with the brush), from the trace's own colors,
  or with the color picker, so a fix lands in the right ink.
- **Eraser:** paints the image's background color (the commonest color
  around its edge), not transparency, so dust, stray marks and signatures
  trace as nothing. On a transparent image it erases to transparent.
- **Size and hardness** are sliders in the panel; **[ and ]** make the brush
  smaller and bigger, **Shift [ and Shift ]** softer and harder. A pen or
  Apple Pencil's pressure sets the width as you draw.
- Each stroke is one undo step.

## Despeckle (D) and heal (J)

Two more brushes, with the same size, hardness and pressure as the brush:

- **Despeckle:** paint over JPEG noise and specks. Where you paint, the image
  is smoothed with the tracer's own edge-preserving filter (the one behind
  *Smooth shading*), then every patch of one color smaller than a quarter of
  the brush merges into the color it shares the most edge with. It's
  *Ignore specks* for one area: raising that for the whole image would wipe
  out small detail elsewhere. Shapes bigger than that stay.
- **Heal:** paint over a mark (a stain, a watermark, a stray pen line) to
  fill it in from the pixels around it, a ring at a time from the outside in.
  Each pixel takes the color of a neighbor, not an average of them, so a
  flat color stays flat and an edge that runs through the mark carries on
  sharp rather than blurring into a band the trace would pick up.

While you paint, the stroke shows as a tint; the fix is worked out when you
let go.

## Keep (K) and Remove (R): fixing background removal

*Remove the background* (in Trace) finds the subject with an AI model,
U²-Net, which sometimes takes a pale edge or a thin part of the subject, or
leaves a shadow behind. Once it's on, two more brushes in Clean up paint over
its mask instead of running it again:

- **Keep** paints back in what it took but should have kept.
- **Remove** takes away what it left but should have taken.

With either brush, the image shows what's removed as a tint. The strokes are
part of the clean-up list, so Undo and the session carry them, and they're
laid over the mask each time background removal runs, through any crop, turn
or flip you make afterwards, so changing the image doesn't lose them. If you
change the image's pixels, leave Clean up once to remove the background again
before painting its mask. Painting the mask never runs the model again.

## Detail (T) and Less detail (Y): more detail in one area

*Trace at 2×* (in Prepare) keeps small features, but over the whole image: on
the pumpkin patch poster in Outline art it took 63 s instead of 17 s on 4 cores, and made the file half
again as big. When only a face or a line of small text needs it, paint over
that part with **Detail** instead. The tint shows the area; **Less detail**
takes part of it back.

When you leave Clean up, the trace shows as usual, then the painted area is
traced again on its own at twice the size (*Tracing the painted area at 2×…*
under the canvas) and its shapes replace the trace's there. For the hayride
riders on the poster that took under 3 s. The area is traced with as many
colors as the shapes around it have, and each is taken to the nearest of the
trace's, so colors match across the edge, and a shape that crosses it stays one
shape.

Paint a little past what needs the detail: where the edge of the area crosses
an outline, the two traces can meet with a small step. With *Cut out* and
*Stacked*, the area's shapes reach 0.75 px over the ones around them, so no
hairline shows along the edge; with *Tiled* they meet exactly, so nothing
overlaps. It is traced at up to 2×, and at most 3200 px across: a bigger area is traced
at less, and one too big for 1.25× says so (paint a smaller one). The strokes are part of the clean-up list like
Keep and Remove, so Undo and the session carry them. On a tablet they're on the
tool rail; a phone's dock doesn't have them yet.

## Fill (G) and the magic wand (W)

- **Fill:** click the image to fill the area you click in the brush color: a
  blotchy background made one color, a speckled fill made flat, a letter's
  inside filled in. ⌥/Alt-click picks the color, as with the brush.
- **Magic wand:** click to select an area of one color, shown tinted with its
  edge drawn; ⇧ Shift-click adds another. Then **Fill** it in the brush
  color, or **Clear** it to the background color (as the eraser does), so a
  watermark, a stamp or a colored backdrop traces as nothing. Delete clears,
  Esc deselects.
- **Tolerance** is how far a color may stray from the one you clicked and
  still count: 0 takes that exact color, more takes in a JPEG's noise and
  the soft pixels along an edge. With **Touching only** off, the click takes
  that color everywhere in the image, not just the area it's in. Both apply
  to the wand's selection as you change them.
- Each fill, and each fill or clear of a selection, is one undo step.

To paint detail, zoom in: pinch, ⌘/Ctrl + the wheel (or a trackpad pinch),
⌘/Ctrl + and −, or the zoom buttons over the image; *Fit* or ⌘/Ctrl 0 goes
back to the whole image. Two fingers, the wheel, Space-drag or a
middle-button drag pans. On a phone, the brush's size, hardness and color sit
in a bar along the bottom of the image, so they're at hand while you paint.

## Levels and threshold

- **Levels:** the *black point* turns everything that dark or darker black,
  which brings faded ink back; the *white point* turns everything that light
  or lighter white, so gray paper becomes clean white; *midtones* brighten or
  darken the grays between.
- **Threshold** (*Black and white only*) makes every pixel black or white by
  its brightness, at the level you set: the one-click fix for line art.

Both preview live, and each slider drag is one undo step.

## Before and after, and the cleaned PNG

*Show original* swaps in the image as you opened it, to compare.
*Download PNG*, pinned at the foot of the panel (in the *Cleaned image* row on a phone), saves the cleaned image. *Undo all clean-up* goes back to the
original, as one undoable step.

## How it works

Clean-up is a list of operations (crop, rotate, flip, levels, threshold,
brush, eraser, despeckle and heal strokes, fills, and Keep and Remove
strokes)
stored with your edits, so Undo and Redo step through it like any other edit,
and it is saved with the session, so a reload brings it back
(`apps/app/src/lib/cleanup.ts`). Replaying the list onto the original makes
the cleaned image, which becomes the image the tracer, the presets and the
AI steps (*Remove background*, *Upscale*, *Recognize text*) take; none of
them change. The original file is never touched.

The replay is plain pixel arithmetic (`apps/app/src/lib/cleanupPixels.ts`),
so it is exact and tested without a browser. It works at the original's size,
up to 2048 px on the long edge. Quarter turns and flips move pixels; any
other angle samples bilinearly onto a canvas grown to fit; a crop is stored in
fractions of the image, so it doesn't depend on that size. Levels and
threshold are adjustments, at most one of each, edited in place as the sliders
move. A stroke is stored as the points you drew (in fractions of the image,
with pen pressure) plus the brush's size and hardness, and replays as round
dabs stamped along them into a coverage mask, so overlapping dabs don't build
up; drawing uses the same code a segment at a time, so what you see while
painting is what's traced. A new stroke replays only itself, on top of the
last result. Keep and Remove strokes change no pixels: the replay skips them, and
they're carried point by point through the crops, turns and flips after them
onto background removal's mask (`maskStrokes`). A fill is stored as the points clicked, the tolerance and
whether only touching pixels count, and finds its area again on replay from
the pixels as they are at that step, so it fills exactly what you saw
selected. The mode's code loads the first time you open it.
