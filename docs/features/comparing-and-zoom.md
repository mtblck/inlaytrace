---
order: 2
---

# Comparing and zooming

The bar under the image.

## Views

| View | Shows | Use it to |
| --- | --- | --- |
| **Split** | The original on the left, the SVG on the right, with a handle to drag | Compare detail side by side |
| **Difference** | The SVG blended over the original: black where they match, bright where they don't | Find every place the trace is wrong at a glance |
| **Vector** | The SVG on its own, over a check pattern where it's transparent | See exactly what you'll export, and edit |

While a new image's first trace runs, the image itself is on the canvas with the
tracer's progress over it. It then opens on **Split**. The first time you start editing (open the Edit
tab or click a shape) the view switches to **Vector**, so the original is out of
the way. That happens once per image, and never over a view you picked yourself.

The split handle is a real slider: focus it and use ← → (Shift for bigger
steps), Home and End.

## Overlays

**Paths** draws every shape's outline; **Nodes** draws every node. Each has its
own color picker, remembered in your browser. Neither ever exports.

On very busy traces (a Poster of a photo can have 60,000 nodes) the node overlay
is skipped past 20,000 nodes, with a note; select a shape to see its own nodes.

## Rulers and guides

The **Rulers** dropdown in the header, beside View (a ruler button beside
Split, Difference and Vector on a phone), turns on a ruler along the canvas's
top and left edges, measured from the drawing's top left corner. It is there
in Trace, Edit and Sticker & Cut, not Clean Up, and the choice is remembered
in your browser. **Shift R** turns it on and off too. The dropdown also hides
the guides without losing them, clears them, and sets the unit: pixels,
inches or millimeters (inches and millimeters read at the export's size;
a guide's own label stays in pixels).

- **Make a guide** by dragging out of a ruler: the top ruler gives a horizontal
  guide, the left ruler a vertical one. A click on a ruler puts one on the
  center.
- **Move a guide** by dragging it. Within 6 screen pixels of the drawing's
  center it snaps there (marked on each ruler with a small mustard notch, and
  the guide's label reads *Center*); drag on and it lets go. Elsewhere it lands
  on a whole pixel, or a tenth when zoomed in far enough.
- **Remove a guide** by dropping it back on its ruler, or clear them all with
  the × where the rulers meet.
- **By keyboard**, a ruler is a button (Enter adds a guide on the center) and a
  guide is a slider: arrows move it 1 pixel (Shift for 10), Delete removes it.

Guides stay put on the drawing as you zoom and scroll, and keep their spot when
the same image is traced again at another scale (Fine detail). Opening another
image, or cropping or rotating this one in Clean up, clears them. They reach at
most one drawing's width (or height) past each edge, and never export.

## Zoom

- **Slider** with − and +: logarithmic, √2 per step. Steps stop at *Fit* and at
  *100%* rather than skipping past them.
- **Fit** follows the window; **100%** is one pixel of the original image per
  screen pixel, however large it was traced.
- **Trackpad pinch** over the image zooms around the cursor. So does ⌘/Ctrl +
  scroll wheel. Plain scrolling still scrolls.
- **Keys** with the pointer over the image: ⌘/Ctrl + = and − zoom in and out, 0
  fits, 1 goes to 100%.

**How the point stays put.** Zoom is stored as screen pixels per original pixel.
Each zoom records where the cursor was on the image and scrolls so that point is
under the cursor again. Past fit, the image gets half a window of padding on
each side, so even a point near an edge can stay put (0.1% drift over a 1,100%
pinch in the browser tests). Chrome, Firefox and Edge report pinches as
ctrl+wheel and Safari as gesture events; both are handled.

Nodes, handles and the mirror axis stay the same size on screen at every zoom.
