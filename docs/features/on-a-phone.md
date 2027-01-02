---
order: 0.4
---

# On a phone

Below 1024 px wide, the app fits the screen. The header stays at the top,
the image sits under it, the panel scrolls beneath the image, and a dock runs
along the foot of the screen. Once an image is open, the top of the panel has
*Split*, *Diff* and *Vector* with *Download* beside them (named for the Make
card, like the header's on a wide screen: *Download SVG*, *Download DXF* and
so on; in Image, *Download PNG* saves the cleaned image), then the path count and size with the *Paths* and *Nodes* overlays;
both rows stay put however far you scroll. (Image has no views, so
*Download PNG* sits beside its stats. The Engrave a photo and Plotter shading cards' views are the photo,
so they have no views or overlays either.)

Under those rows is the step's own panel, as on a wide screen
([The workspace](workspace.md)): which step it is, a first-run tip, the Look
step's tiles or the Make step's cards, and *Back* and *Next* at its foot.

The grip at the top of the panel, just under the image, tucks the panel away:
drag it down and the image takes the screen, with only the grip and the top row
(*Split*, *Diff*, *Vector* and *Download*; in Image, the stats and
*Download PNG*) left above the dock. Switching tools leaves it tucked, with the
tool's settings in the bar on the image (below). Drag the grip up or tap it to
bring the panel back; so do the dock's steps, *Combine*, *Levels*, the tool
bar's *More*, and opening another image.

## The dock

In Look and Make the dock holds the steps: *Image* (Clean up; dimmed for an
opened SVG, which has none), *Look*, *Make* in the middle, *Edit* (Edit shapes)
and *Export*, which opens the Export dialog with every file type and the size.
A new step opens its panel from the top, whether from the dock, *Steps*, or
*Back* and *Next* at the panel's foot.

In Image and Edit shapes the dock holds that step's tools, two on each side,
with *Steps* in the middle. It shows the step you're in: tap it to choose
*Image*, *Look*, *Make* or *Edit shapes*, side by side above the dock.

| Step | Left | Right |
| --- | --- | --- |
| Edit shapes | *Select* (with Magic wand and Mirror), *Direct* (Direct select; its bar has Delete node, Smooth and Sharpen) | *Combine* (jumps to the Combine buttons for the selected shapes), *Draw* (Pen, Add node, Delete node, Pencil, Smooth, Width, Shape, Text, Type on a path, Fill, Gradient, Eraser, Scissors, Knife) |
| Image | *Crop* (and Straighten), *Brush* (and Fill, Heal, Despeckle) | *Erase* (Eraser, Magic wand, Keep, Remove), *Levels* (jumps to Levels and Threshold) |

A button with a small arrow holds more than one tool. Tap it to pick its
tool, then tap it again to list the others. The button then takes the name of
the tool you picked. *Draw* is the exception: none of its tools comes
first, so a tap lists them all, and it keeps the name *Draw*. The lists, like
the steps, are round buttons in a row over the darkened screen. Picking *Shape*
then offers the shapes (Rectangle, Ellipse, Polygon, Line), and picking
*Mirror* its axis (Vertical, Horizontal, Turn); your pick closes the list.

In Edit shapes, the tool you're using puts its settings in a slim bar along the foot
of the image, so they're there even with the panel tucked away: the color and
the corner radius, sides or line width for *Shape*; the color, line width,
*Finish* and *Cancel* for *Pen*; the color for *Fill*; the color, line width and smoothness for
*Pencil*; the strength for *Smooth*; the color for *Type on a path*; the width where you tapped for *Width*; the width for *Eraser*; the
tolerance for *Magic wand*;
what to tap, and then what it did, for *Add node*, *Delete node* and *Scissors*;
and the mirror button for *Mirror*. *More*, at the bar's end, opens the panel
at the rest.

## Touch on the image

The image takes deliberate gestures, so moving around never changes anything:

- **Two fingers** pinch to zoom and slide to pan. Nothing is selected, however
  the fingers land.
- **One finger sliding** pans, unless it starts on something to drag: a
  selected shape or its handles, a node of the shape you're editing, the
  split line or the mirror axis. While drawing (*Pen*, *Pencil*, *Shape*, *Eraser*,
  *Knife*) it draws.
- **A tap** selects the shape or node under it, or clears the selection on
  empty canvas. With *Fill* or the eyedropper, a tap fills or picks.
- **Touch and hold**, then slide, works like a mouse drag: it draws a selection
  box, or moves the shape under your finger.

In Clean up, two fingers pinch and pan too, and drop any stroke the first
finger began.

## The header

In Image, Make and Edit shapes, *Undo* and *Redo* are in the header (on a wide screen
they float over the canvas). The heart opens a menu to tip on
Ko-fi or star the repo, and the ⋯
menu has the theme, the docs, privacy and the source.

## The site

The site's header stays at the top as you scroll, with the docs and the tip
button. On the home page, *Trace an image, free* floats at the foot of the
screen once the hero's own button has scrolled away, and steps aside for the
footer. The three close-ups under *Shapes a designer would draw* become a row
to swipe, with *Source*, *Inlay* and *VTracer* buttons to jump between them.
