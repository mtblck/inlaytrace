---
order: 4
---

# Editing shapes

**Edit shapes**, at the top left of the canvas in Look and Make (on a phone,
*Edit* in the dock). Its tools are in the tool rail on the left, with their names (*Icons only* at its foot narrows it;
in the dock, on a phone: see [On a phone](on-a-phone.md)): *Select* (V) for whole
shapes and groups, *Direct select* (A) for one shape, even inside a group, and its nodes and curves, *Lasso* (Q), *Node lasso* (⇧Q) and *Magic wand* (Y), *Mirror* (O), *Fill* (K), *Pen* (P) with *Add node* (+) and *Delete node* (−), *Pencil* (N) with *Smooth*, *Width* (⇧W), *Shape* (M), *Text* (T) with *Type on a path*, *Eraser* (⇧E), *Scissors* (C) and *Knife*. *Undo* and *Redo* are at the canvas's top left, *Done editing* at its top right. The panel (beside the canvas; below it on a phone)
shows the chosen tool's settings, then the layers and colors. Selecting a shape from the canvas starts Edit shapes; *Done editing*
goes back to the step you came from, deselects and puts the tool back to Select.

Select, Direct select, the two lassos and the Magic wand share one slot at the top of the rail. It shows the one
in hand (or the last one used); hold the button down, right-click it, or press ⌥ + ↓ (Alt + ↓) on it to list all
five, and let go over one (or click it) to pick it. A small triangle in the slot's corner marks it.
Their keys pick them directly.

## Select: pick, move and scale shapes

- **Click** a shape to select it. A dashed box goes around it with eight square
  handles.
- **⇧-click** adds a shape to the selection, or takes it out.
- **Drag on empty canvas** (or start in the margin around the image) to draw a
  marquee: it selects every shape it touches, any of whose nodes or edges it
  covers, as in Illustrator and Figma. Hold ⌘/Ctrl as you let go to take only
  shapes wholly inside it (the box draws solid instead of dashed). ⇧ adds to
  the selection, ⌥ removes from it. A traced shape runs on whole under what is
  painted on it, so a marquee that sweeps up a whole speck on the sand takes the
  speck but not the sand. Reach into the sand's own
  edge and it comes too. ⌘/Ctrl + A selects every shape.
- **Drag a selected shape** to move the selection. ⇧ keeps the move to one
  axis. Pressing one shape of several and letting go without dragging selects
  just that one.
- **Drag a square handle** to scale. The opposite corner or edge stays put;
  ⇧ keeps proportions; ⌥ scales from the center. Dragging past the opposite
  edge flips the selection, as in other editors.
- **Arrow keys** nudge by 1 px of the trace, ⇧ + arrows by 10 px.
- **X, Y, W, H** in the panel are the selection's bounds in pixels of the trace.
  Type a value to move or resize; *Keep proportions* links W and H. Each field
  is one undo step however many digits you type.
- **Rotate** by dragging the round handle above the box (⇧ snaps to 15°), with
  *↺ 90°* and *↻ 90°*, or by typing an angle (clockwise; negative turns
  counterclockwise). Rotation is about the center of the selection's box, and the
  box stays square to the page: it is the bounds of the rotated shapes.
  Quarter turns are exact, so four of them put every point back.
- **Flip** with *↔ Flip horizontal* and *↕ Flip vertical* under Rotate (⇧H and
  ⇧V, or the right-click menu): the selection is mirrored across the middle of
  its box, so it stays where it was. Flip a design before cutting it from
  heat-transfer vinyl, which is cut from the back.
- **Simplify** re-fits the selected shapes with fewer nodes, using the tracer's
  own fitter at the tolerance on the slider. The button says how many nodes
  you'll have before you press it. It works edge by edge: an edge a shape
  shares with a neighbor is re-fitted once and changes in both, so they still
  meet exactly (see *Shared edges* below). The nodes where three shapes meet
  stay put.
- **Double-click** a shape to edit its nodes.

## Copy, paste and duplicate

- **⌘C** (Ctrl+C) copies the selected shapes, **⌘X** cuts them and **⌘V**
  pastes them, selected, a step down and to the right of the originals (each
  paste one more step on); **⇧⌘V** pastes them in place, and a cut pastes
  where it was. The copy is written to the clipboard as SVG too, so it pastes
  into Figma, Illustrator, Inkscape or a code editor.
- **SVG copied elsewhere** (from one of those, or a file's code) pastes into
  the drawing as shapes, in the middle, scaled down to fit if it's bigger. Its
  colors are its own, so none joins a color you removed. Outside Edit shapes,
  pasting SVG code opens it as a new file, as before.
- ***Duplicate*** in the panel or the right-click menu makes a copy a step down
  and to the right, selected. **⌘D** does too while there's nothing to
  [transform again](#transform-again-d).
- **⌥-drag** (Alt-drag) a selected shape and let go with ⌥ held to drop a copy
  there; the shapes you dragged stay where they were.

A copy is painted just above what it was copied from. A group you copy whole
comes as a new group with the same name; one shape copied out of a group (with
Direct select) joins that group. Copies sit in their originals' layer. Each
cut, paste or duplicate is one undo step. Copy and paste need a keyboard (or the
browser's Edit menu); *Duplicate* works by touch too.

### Transform again (⌘D)

⌘D repeats the last thing you did to whole shapes, as in Illustrator: a move, a
scale, a turn, a flip, a typed size or a copy. So:

- ⌥-drag a shape to drop a copy, then press ⌘D for a row of copies, evenly spaced.
- Turn a shape 15°, then ⌘D for 15° more.
- Nudge or scale one shape, select another and press ⌘D to do the same to it. A
  turn or a scale is then taken about the same place in its box: its middle, or
  the corner that stayed put.

Each press is one undo step. By touch, *Transform again* is in the panel, above
*Duplicate*, once there's something to repeat. Moving nodes isn't repeated, and
opening or tracing another image starts afresh.

The box is the exact bounds of the drawn outline, not of the curve handles
(which usually reach past the curve), so it sits tight on the shape.

## Groups and paint order

With shapes selected, *Arrange* in the Edit panel:

- **Group** (⌘G) makes the selection one group: clicking any of its shapes
  with Select selects them all (Direct select picks just the one you click), and a marquee that catches one catches the group. The
  members move together to where the topmost of them was painted, so the
  picture only changes where one sat between two others. Grouping a group
  with other shapes keeps it as a group inside the new one. **Ungroup**
  (⇧⌘G) undoes one level, so the groups inside come out whole. A group
  exports as a `<g>` around its paths. Group and Ungroup are also buttons in
  the Layers list.
- **Break apart** makes each separate area of the selected shapes a shape of
  its own (its holes stay with it), in the same color and place in the paint
  order. It's on when a selected shape has more than one area, as Unite or
  the eraser can leave. Exports keep each shape its own `<path>`: the
  optimizer no longer merges neighbors of one color, which made a shape and
  another far away select together when the file was opened again.
- **Forward** and **Back** (⌘] and ⌘[) move the selection one step up or down
  the paint order, past one shape or one whole group; **To front** and **To
  back** (⇧⌘] and ⇧⌘[) move it to the top or bottom. In cut-out traces a
  shape painted on another runs on whole under it, so sending the top one back
  hides it; side by side, order only shows once shapes are moved onto each
  other. In stacked ones (Shapes set to *Stacked*) it decides what's on top.

Both are shape edits: one undo step each, and they detach the drawing from
the trace like any other.

### Group by object

**Group by object**, at the foot of the Select panel, groups the whole drawing
at once: each set of shapes that touch (sharing an edge, crossing, or one
inside another) becomes one group, so a sheet of icons or stickers comes apart
into pieces you can click, move and export one at a time. Pieces closer than a
quarter of their size, like the letters of a word or the dot of an *i*, count
as one object, so a logo stays whole. A shape as big as the drawing is the
background and stays out of every group, and so do hidden colors. Shapes you
grouped yourself stay together. The panel says how many objects it found;
doing it again changes nothing. It's one undo step.

## Align, distribute and snap

With shapes selected, *Align* in the Edit panel lines them up on the
selection's bounds: **Left**, **Center** and **Right** side to side, **Top**,
**Middle** and **Bottom** up and down. A group counts as one item and keeps
its shape. With one shape or one group selected, it lines up with the drawing
instead, so **Center** then **Middle** centers it on the page. **Space
across** and **Space down** (three or more items) make the gaps between them
even; the two at the ends stay where they are. Each is one undo step.

*Snap*, in the Select, Lasso, Magic wand and Direct select panels, makes drags land exactly:

- **To nodes** (on at first): a node or handle dragged within 6 screen pixels
  of another shape's node lands on it, and a ring shows where. Moving shapes
  snaps the same way, by whichever of their nodes is nearest a node of the
  shapes standing still, so redrawn pieces meet their neighbors with no gap.
- **To edges and centers** (on at first) are smart guides: a shape you move
  lines up with the shapes around it, its edges with theirs and its center with
  theirs, and with the edges and center of the drawing and your ruler guides. A
  line shows each one it meets. The sides of a selection you resize line up the
  same way. A dragged node comes level with its neighbors on the outline, the
  drawing's edges and center, and ruler guides. A group counts as one shape,
  unless you're moving something inside it. A copy you ⌥-drag lines up with its
  original too. In a drawing of more than 12 shapes, the 12 nearest count. Landing on a node
  comes first.
- **To whole pixels**: a dragged node lands on a whole pixel of the trace, and
  moved shapes keep the top-left of their box on one. With this on, they line up
  only with edges and centers that keep them there.

Hold ⌘ (Ctrl on Windows and Linux) while dragging to turn snapping off for
that drag. (On a Mac, ⌘ on a smooth node's handle also bends that handle alone; to keep the pair together
unsnapped, untick *To nodes* instead.) The settings are remembered on this device. Resizing lines sides up
with edges and ruler guides, not with centers, nodes or whole pixels, and not
with ⇧ held; rotating and the arrow keys don't snap.

## Combine: unite, subtract, intersect, divide

With two or more filled shapes selected, *Combine* in the Edit panel joins or
cuts them, the usual fixes for a trace: fold a speck into the shape beside
it, cut a shape out of the background, join two halves.

- **Unite** makes one shape of their combined area.
- **Subtract** cuts the shapes in front out of the one at the back. A shape
  that sits wholly inside leaves a hole.
- **Intersect** keeps only the area every shape covers. If they don't all
  overlap it says so and changes nothing.
- **Divide** splits the selection at every edge into pieces that don't
  overlap, each in the color that was on top there, so each can be
  recolored, moved or deleted on its own.

The back shape is the lowest in paint order. Unite and Intersect leave one
shape in its color, gradient and group, painted where the topmost selected
shape was (as Group does), so nothing that was above a selected shape ends up
under it; Subtract leaves the back shape where it was. Divide makes one piece
per separate area. The result is selected. If nothing would change (shapes
that don't overlap), it says so and leaves the drawing alone. Lines (Centerline and Outline art strokes) have no inside, so they can't
be combined. One undo step each, and they detach the drawing from the trace.

Point at a Combine button before pressing it and the canvas shows what it
would do; move away and the drawing is back as it was. Break apart, Tidy, Simplify,
Offset path, Outline stroke and Join ends show theirs the same way, and so does each command in the right-click menu.

## Clip mask: show shapes only inside another

Select the shapes to crop and the shape to crop them to, which has to be on
top, and press *Use top as mask* under Combine (or in the right-click menu).
The top shape stops being drawn, and the others show only inside it. Nothing is
cut: *Release mask* brings back the whole shapes, and the mask as a shape.

- The mask and what it crops are one group. **Select** moves, scales and
  rotates them together, and its box goes round what shows.
- To move the artwork under the mask, or the mask over it, pick one of them:
  **Direct select** (A) picks a shape that shows, and **Layers** has the mask as
  *Clip mask*. Direct select then moves the mask's own nodes.
- The top of the selection can be a group, such as the separate letters of a
  word: all of its shapes crop together. A masked group can be cropped again by
  another shape, but can't be the mask itself until its own is released.
- Lock the mask in Layers and Select moves the artwork under it. It has no eye,
  since it isn't drawn: it's hidden when everything it crops is.
- Ungroup, or deleting everything it crops, ends a mask too. Rub out a whole mask
  with the Eraser and what it cropped goes with it.
- **Downloads have the cropped shapes, not the mask**, since many cutting
  machines skip SVG clip paths and would cut the whole shape. A cropped line
  becomes an area, except in DXF and laser cut files, which keep it a line.
  Opened again, such a file has no mask to release; the drawing in your browser
  keeps it.
- Fill works out its areas from the whole shapes, cropped parts included.

## Tidy: a clean circle, rectangle or star

A traced shape that was meant to be a circle often comes out a little lumpy.
*Tidy* in the Edit panel redraws the selected shape as the clean shape it's
closest to: a **circle**, an **ellipse**, a **rectangle**, a regular
**polygon** or a **star**, with the polygon's and star's number of points
counted from the outline. With one shape selected the closest is marked, and
pointing at each shows it first. With several, *Tidy each into its closest
shape* does every one. The size and angle come from the shape's area and how
it spreads (so a bump pulls the fit only as much as it adds), and a rectangle
or ellipse within 3° of level is drawn level. Only the outer outline changes:
holes and separate pieces stay as they were. A tidied shape no longer shares
its edge with a neighbor exactly, so in a *Tiled* trace a sliver can open
beside it. One undo step.

## Offset path: a border, or a bigger layer under it

*Offset path* in the Edit panel draws the selection's outline again, moved out
by the distance you type (in pixels of the trace), or in with a minus:

- **Round corners** rounds the corners it opens out; off, they run to a point
  (one sharper than about 29° is cut flat). Going in, corners stay corners.
- **Keep the original** leaves the shapes as they are and adds the offset as a
  shape of its own, selected: behind them going out, in front of them going in.
  It starts in the same color, so give it another in *Fill and stroke*. Off, the
  shapes themselves grow or shrink; one too small to shrink that far stays as it is.
- **One outline around them all** (two or more shapes) joins them first: a border
  around a whole word or sticker. Off, each shape gets its own.

Use it for a weeding border around vinyl, a backing a little bigger than the
layer on it, or a cut line outside a print. Holes shrink as a shape grows, and
a small one closes. A line's offset is its stroke, that much wider on
each side, as a filled shape. Very
detailed shapes show no preview: press *Offset* to see it.

## Cut, join and close lines

A line (a shape drawn as a stroke: *Outline only*, a Pen line left open, or a
trace of lines) can be opened and joined at its nodes. A filled shape is filled
as if closed either way, so part those with the [Scissors or the Knife](#eraser-e-scissors-c-and-knife-rub-out-and-cut).

- **Scissors** (C): click a line to cut it there, at a node or anywhere between two.
- **Cut line**: with Direct select, pick one or more nodes and press *Cut line*.
  Each piece becomes a line of its own. A closed line cut at one node stays one
  line, open there; drag either end away.
- **Join ends** (⌘J): with Select, one open line closes (the button says *Close
  line*), and several become one line, joined where their ends are nearest, in
  the front one's color and width. With Direct select, pick the two ends of a
  line, or of two lines in one shape, to join just those, or one node to close
  the line it's on.

Ends that touch become one node; others are joined with a straight line. Each
is one undo step.

## The right-click menu

Right-click a shape (or press the Menu key or ⇧F10 with shapes selected) for
the selection's commands: Combine, *Use top as mask* and *Release mask*, Break apart, Tidy, Outline stroke and Join ends (on lines), Transform again, Duplicate, Flip
horizontal, Flip vertical, Group, Bring to front, Send to back, Edit nodes and
Delete. A shape that isn't selected is selected
first. Pointing at a command, or moving to it with the arrow keys, shows its
result on the canvas; Enter or a click does it, and Esc closes the menu.

## Shape builder (⇧M): drag to merge or delete

The Shape builder joins or removes traced pieces by dragging over them, the
quickest way to fold a face that was traced in three tones into one. Drag
across the shapes to merge and the ones you cross light up; let go and they
become one shape, in the color of the first shape you crossed, painted where
the lowest of them was. Lines are passed over, since they can't be merged.
Hold ⌥ (Alt), or set the panel to *Delete*, and the shapes you cross are
deleted instead; a click deletes the one under it. Locked shapes are passed
over. From the keyboard, select the shapes and use Delete, or Unite, which
joins them too but keeps the back shape's color and paints the result where
the front one was.

## Fill and stroke

With shapes selected (Select tool), *Fill and stroke* sets their own style:

- **Fill:** a color of their own. They leave their color in the Colors
  list for one of the new color, so recoloring the old one no longer changes
  them. A gradient fill becomes flat. (If the color you pick is one you've
  replaced or removed in the Colors list, they get the nearest color that
  isn't, one step of blue away, so they don't vanish or turn another color.)
- **Outline only** draws them as a stroke in their color instead of filling
  them, at the *stroke width* you set; untick it to fill them again.
- On a line, its **Ends** (round, flat or square), its **Corners** (round, sharp
  or beveled) and **Dashes**: none, dashed or dotted, with the length of a dash
  and of the gap in pixels. Dashes grow and shrink with the line when you resize
  it or change its width. They export as drawn to SVG, PNG, PDF and EPS; DXF and the
  laser cut file draw a line with no width, as separate dashes (a dotted line whole).
  A dot is all end, so *Dotted* makes flat ends round, and *Flat* turns dots
  into short dashes.
- **Outline stroke**, on a line, turns it into a filled shape as wide as its
  stroke, with its ends, corners and dashes as drawn. A cutting machine cuts along a line but
  around a shape, so do this to lines meant to be as thick as they look. Filled,
  they can be combined, offset and given a gradient like any other shape.
- **Close line** or **Join ends**, on open lines: see *Cut, join and close lines*
  above.
- **Opacity** makes them see-through, in the SVG and PNG too. PDF, EPS and
  DXF draw them solid.

A value the selection doesn't share shows as *Mixed*; changing it sets them
all. Each change is one undo step (a slider's drag is one), and it detaches
the drawing from the trace.

## Fill (K): color in a line drawing

The *Fill* tool works like a paint bucket. Pick a color (or one of the
drawing's own) and click:

- **On a shape:** it takes the color, as a color of its own (see *Fill and
  stroke* above).
- **Between shapes:** the area they enclose there (the paper inside an outline
  traced as Line art, a gap in a coloring-book page, or the background round
  everything) becomes a new shape in that color, at the back, so the lines stay
  on top. Its edges are cut from the lines themselves, so there's no gap or
  overlap, and it exports like any other shape (SVG, PDF, EPS, DXF and the
  layers zip).

Hidden shapes don't stop a fill (it runs on under them); locked ones do, and
keep their own color. Line art closes breaks of a few pixels when it traces
(*Close small gaps*); a wider break in a hand-drawn line lets the fill run
through to the next area, so close it first, or fill the larger area and cut
it with *Combine*. Lines traced as strokes (Centerline) have no inside, so Fill is off
for those traces. Each fill is one undo step and detaches the drawing from the
trace.

Fill works from the keyboard too. With the tool on, Tab to the image: a
crosshair appears in the middle. The arrow keys move it (8 screen pixels a
step, 40 with Shift) and Enter or Space fills under it. The eyedropper works
the same way while it's armed.

## Pen (P) and Shape (M): draw new shapes

The *Pen* draws a path node by node. Click to put down a corner, or drag to
pull out a curve: the handle follows the pointer and its partner mirrors it, so
the node is smooth. Click the first node again to close the path into a filled
shape, or press Enter or Esc to end it open, as a line. Backspace takes back the
last node.

The *Shape* tool draws a rectangle (with rounded corners if you give it a
*Corner radius*), an ellipse, a regular polygon (3 to 24 *Sides*, a corner at
the top) or a straight line. Drag from corner to corner. Hold ⇧ for a square, a
circle or a line at a multiple of 45°, and ⌥ to draw from the center out.

New shapes are drawn in the tool's color, which is shared with *Fill*: type
one, click a swatch from the drawing, or *Pick* one from the original image.
Lines take the *Line width* set in the panel. A new shape goes just above the
selected one (or on top of everything with nothing selected) and becomes the
selection, so the next one lands above it. Each is one undo step, and is made
of the same nodes and curves as a traced shape, so *Nodes* reshapes it and every
export draws it.

On a phone or tablet, where there's no Enter key, the panel has *Finish line*
and *Cancel* while the Pen has nodes down.

## Pencil (N): draw freehand

Drag, and your line becomes a path of a few smooth curves when you let go. End it
near where you began (within 15 pixels on screen) and it closes into a filled
shape; otherwise it's a line, in the same color and *Line width* as the Pen's.
*Smoothness* runs from 1, which keeps to your hand, to 5, which irons out the
most and leaves the fewest nodes. It goes by the size you see, so zoom in to
draw detail.

With a path selected (the one you just drew is), the Pencil works on it, as in
Illustrator:

- **Start and end on its outline** to redraw the stretch between.
- **Start at a line's loose end** to carry it on; finish at its other end to
  close it.

Start anywhere else and you get a new path. To draw over a selected shape without
changing it, untick *Redraw the selected path* in the panel. On an edge shared
with one neighbor the neighbor changes too; a stretch that runs along several
neighbors, or a locked one, changes only the shape you drew on.
*Move shared edges with neighbors* turns that off, as it does for nodes. Each line is one undo step.

Without a pointer, Tab to the image, press Space to start, draw with the arrow
keys and press Space again to end; Esc drops it.

## Smooth: even out a wobbly outline

*Smooth* shares the Pencil's slot; with the Pencil in hand, hold ⌥ and drag to
use it (and with Smooth in hand, ⌥ draws). Drag along an outline and that stretch is evened out, usually with fewer nodes.
The rest stays as it was, and the two run on into each other without a kink. Go
over it again to even it out more, corners included.

*Strength* (1 to 5) is how much one stroke evens out. It goes by what you see:
zoom in to work on small detail, out for a long wobble. A selected shape comes
first; otherwise Smooth takes the outline under the start of your drag and
selects its shape.

With *Move shared edges with neighbors* ticked, the neighbor's side of the edge changes too, so no gap opens. The
places where three shapes meet stay put, and so does an edge shared with a locked
shape. To even out whole shapes at once, use *Simplify* in the panel.

Without a pointer it works as the Pencil does: Space to start, the arrow keys to go
along the outline, and Space to end.

## Width (⇧W): a line that's thick here and thin there

*Width* works on lines: one drawn with the Pen, the Pencil or Shape, or a traced
centerline. Point at a line and a diamond shows on it, with a handle out to each side.

- **Drag out** from the line to widen it there, or back towards it to narrow it,
  down to nothing for a tapered end. Hold ⌥ to change one side alone. The width runs smoothly to the next point, or to the line's own
  width at its ends.
- **Each drag leaves a width point**, a filled diamond. Drag it by the diamond to
  slide it along the line (with ⌥, a copy), or by its sides to change it.
- **Click a point** to pick it: the panel has its width as numbers, for both sides or each. Delete or *Remove
  point* takes it out, and a click on the selected line adds one.
- ***Make even*** takes them all out: a plain line again, as wide as it was.

It looks the same in every file, because the line becomes a filled shape of the area it
covers. It still knows its line, so you can change its widths again after moving, scaling
or recoloring it. Once you change its outline another way (its nodes, the
Eraser, *Combine*), it's an ordinary filled shape. Dashes are dropped.

Without a pointer, Tab to the image, move the crosshair to the line, press Space, move away from
the line to widen it and press Space again; Esc drops it.

## Add and remove nodes on a path: Pen (P), Add node (+), Delete node (−)

These work as Illustrator's Pen, Add Anchor Point and Delete Anchor Point tools
do. The last two share the Pen's slot in the tool rail: hold it, right-click it
or press ⌥ ↓ on it for the list. On a phone they're in *Draw*.

- **The Pen on the selected shape.** Its nodes show. Over its outline the Pen
  shows a plus, and a click adds a node there; over a node it shows a minus, and a
  click removes it. Anywhere else it draws, and while a path is under way it only
  draws. Hold ⇧ to start a new path right on the selected shape. The open ends
  of a line aren't removed: a click there starts a new path from that end.
- **Add node** adds a node to the outline you click, and **Delete node** removes the
  node you click, on any shape, selected or not (the shape becomes the selection),
  where its outline shows: one covered by another shape is left alone.
  Hold ⌥ to swap one for the other.

An added node splits the curve exactly, so nothing moves until you drag it with
*Direct select*. A removed one leaves the curve re-fitted across the gap; between
straight sides the gap closes straight, so a square without a corner is a
triangle. On an edge shared with a neighbor both happen in the two shapes, and a
node where shapes meet stays (see *Delete* below). Untick *Move shared edges with
neighbors* in the panel to change one side only. Each click is one undo step.

Without a pointer, Tab to the image, move the crosshair with the arrow keys and
press Space on the outline or the node.

## Text (T): set words

Click where the text should start (or press *Add text* in the panel for some in
the middle). A word appears, selected, and the *Text* panel takes your typing:
type over it, ⏎ for a new line. There you also pick:

- the **Font**, from 108 families, and its **Weight**, where it has more than one
- the **Size** in pixels, the **Letter spacing** (a percentage of the size) and
  the **Line height** (1.2 is 1.2 times the size)
- whether the lines **Align** left, centered or right, at the place you clicked

Text is drawn as outlines, in the color the Pen and Shape tools use, so every
export shows it the same with no font needed. Letters that overlap, as a script
font's do, are welded into one outline, so a cutting machine cuts around the
word and not through its joins. Like any shape, it can be moved, scaled, turned,
filled with a gradient or drawn as an outline.

It stays text: select it, double-click it, or click it with the Text tool to
change the words. That lasts through moving, scaling, turning, flipping and
copying, and comes back with your saved session. Once you change its outlines
(a node, the Eraser, Combine, *Break apart*) it's a plain shape; Undo makes it
text again. A file you export holds the outlines, not the words as text, so open
that again and it's shapes. The start of the words is the shape's name, though,
which an SVG keeps as its `id`; rename the shape in Layers to change it.

The fonts are the ones *Recognize text* uses, free for any work, cut down to
plain Latin letters and the usual Western European accents (no œ or Ÿ); the
panel says if yours has a character the font doesn't. Each is fetched from this site when you pick it
(about 15 KB), and what you type never leaves your device.

## Type on a path: words round a circle or along a curve

*Type on a path* is in the Text tool's slot in the rail; hold *Text* down for it (on a
phone, it's in *Draw*). Point at a line, or at the edge of a shape, and a caret shows where the words
would start. Click, and type them in the panel, which has the same font, size and
spacing as for any text.

- **The words follow a copy of the line.** What you clicked keeps its look, and you can move or
  delete it without the words changing. (Illustrator uses up the line itself.)
- **Slide them** with the round handle beside the line, or *Position* in the panel. With *Align* on Center
  or Right, that's where their middle or end is.
- **Flip them** by dragging the handle across the line, or with *Flip to the other side*: on
  a circle, from around the outside to inside it, which puts words along the bottom the right way up.
- ***Distance*** is how far the letters stand off the line. They start just clear of it.

Each letter is turned to the line but never bent, as with Illustrator's Rainbow effect. Words
longer than an open line run straight on past its end. Around a closed shape there's only so
much room, so letters that don't fit are left out and the panel says how many: make the text
smaller, or space it tighter.

Like other text, it can be typed in again after it's moved, scaled, turned or flipped,
until you change its outlines another way. To pick it with the Text tool, click on a letter or close to one: round a
shape, the space inside the words is free for more text.

Without a pointer, Tab to the image, move the crosshair to a line and press Space. Then
Tab to the handle: the arrow keys slide the words (⇧ for bigger steps) and Enter flips them.

## Eraser (⇧E), Scissors (C) and Knife: rub out and cut

The vector twins of Clean up's eraser: they change the shapes themselves, so
nothing is traced again. They share a slot in the rail; hold it down for the others.

The *Eraser* is a round brush (*Eraser width* in the panel). Drag over shapes to
rub out what it covers. The edge it leaves is cut cleanly: anything thinner than
half a pixel along it goes too, so there are no hairline slivers. A shape rubbed
out entirely is deleted.

The *Scissors* cut an outline where you click it, at a node or anywhere between
two, as in Illustrator. A line comes apart there; a closed one opens, and a second
cut parts it. A filled shape has no loose ends to show, so its first cut is only
marked: click the same outline again and the shape comes apart straight between
the two, each hole going with the piece around it. Cut a hole's outline and what
juts into the hole comes away. Esc, or a click on the first cut, drops it. Both
cuts have to be on one outline, with nothing but the shape between them; for
anything else there's the Knife. The selected shapes' outlines come first, then any
that shows. Afterwards one piece is selected, ready to drag away with *Select*.

The *Knife* cuts along a straight line (⇧ keeps it to 45°). Each shape the line
goes right through comes apart into pieces that keep its color, group and place
in the paint order, and meet exactly along the cut. It cuts through holes (a
ring cut across makes two halves), and a compound shape loses only the parts the
line crosses. A cut that stops inside a shape leaves it whole.

A cut across just one strand of a loop, such as one side of a ring or one of
the dark outlines in a trace that wrap around many shapes, can't part it: the
strand still joins up the other way round. The Knife leaves a hairline slit
there instead (0.02 px, too thin to see), and says so. Cut the same strand
again further along and the piece between the two cuts comes free as its own
shape.

The Eraser and the Knife work on the selected shapes if there are any, and otherwise on every
visible, unlocked shape. Lines (strokes) are left alone, since they have no
inside, and both tools are off for traces made mostly of lines (a stray line in a filled trace is passed over). Each drag is one undo
step.

## Gradient (G): shade a shape

Select a filled shape with the **Gradient** tool, then drag across it: the
gradient runs from where you press to where you let go. Its line stays on the
drawing with a handle at each end (hollow at the start, solid at the end) to
adjust (Along has no handles: draw the line again). The tool's row in the panel has:

- **Linear**, **Radial** or **Along**, and **Reverse**. Along makes the
  colors follow a line you draw (see below).
- **The stop bar.** Click it to add a stop (16 at most), in the color the
  gradient already has there. Drag a stop, or use the arrow keys (⇧ for
  bigger steps), to move it between its neighbors; Delete removes it.
- The picked stop's **color** and place, **Remove stop** and **Remove
  gradient**. **Add a gradient** starts a flat shape off with its own color
  fading across its width.

Beside the style, a linear gradient's **angle** turns the line about its
middle. Changes apply to every selected shape, and one drag is
one undo step. SVG, PDF and EPS keep gradients; DXF and cutting machines
don't. Stops are solid colors, and outline-only shapes can't take a gradient.
A gradient on a shape that was skewed or stretched unevenly is replaced by the
nearest plain one when you edit it.

### Along a line

With **Along** picked, a drag across the shape draws a line, curving as you
draw it, and the stops run along that line from where you started to where you
let go. Each point of the shape takes the color of the line where the line is
nearest, and past the line's ends its end colors carry on. Draw again to
replace the line; switching to Linear or Radial keeps its two ends (and
switching back gives a straight line between them). An opened SVG keeps this
gradient on up to 200 shapes; past that, a shape is drawn in its average
color, and the Look step says so.

SVG has no gradient like this, so the export draws it with parts every program
reads: the shape as a clipping path, and under it short bands along the line
(one every few pixels, up to about 120), each filled with an ordinary linear
gradient. Illustrator,
Inkscape, browsers and PDF viewers show it as Inlay does, and opening the SVG
in Inlay again gives back the one shape with its line. PDF and EPS draw the
same bands as shadings. Where the line doubles back on itself (an S drawn
tightly across the shape), the color changes sharply at the points that are
equally near two parts of the line, since each takes its nearest part's color.

## Layers: find, name, hide and lock

The *Layers* list in the Edit panel is the drawing as a tree, the front at
the top: layers, the groups in them (and in each other), and every shape. A
layer holds shapes and groups without selecting as one: a click on the
drawing picks a shape or its outermost group, never its whole layer. Layers
come from an [opened SVG](open-an-svg.md); a trace starts with none.

- **Click a row** to select its shape, or everything in its group or layer.
  **⇧-click** selects every row from the last one you clicked to this one;
  **⌘/Ctrl-click** adds or drops one row. Open a group to pick one shape
  inside it on its own. A selected shape's outline shows on the drawing under
  any tool, and the list scrolls to what you pick there.
- **Double-click a name** (or press F2) to rename a layer, group or shape.
  Names export as ids, spelled the way Illustrator spells them, so they read
  back as names there, in Affinity and in Inkscape.
- **List by Color** instead lists every shape by color (as the Colors list
  groups them), in paint order or biggest first: it finds shapes too small to
  click. The choice is remembered.
- A long list shows a page at a time.

- **The eye hides** a shape from the canvas while you work on what's behind it.
- **The padlock locks** it: still drawn, but clicks and marquees go through it,
  so it can't be moved by accident.
- The buttons on a layer's, group's or color's row hide or lock all of it;
  *Show all* and *Unlock all* undo the lot. One shape of a group can be hidden
  or locked on its own.

Hidden and locked are editing state only: both still export, as usual. They
undo like any edit and are saved with the session. They're kept by shape, so,
like a shape edit, the first one detaches the drawing from the trace.

## Lasso and Node lasso: pick by drawing a loop

- **Lasso** (Q): draw a loop freehand. Every shape with at least one node
  inside it is selected, each on its own, never widened to its group, so you
  can take the lettering out of a group that also holds the drawing's outlines.
  It starts over shapes as well as over empty canvas; a click picks one shape,
  ⇧ adds and ⌥ removes, and a selected shape drags, scales and rotates in
  its box as with Select. A long outline with one node inside the loop comes
  too: ⇧-click it to take it out, or draw round it. With ⇧ or ⌥ held, a loop
  can start on a selected shape too.
- **Node lasso** (⇧Q): draw a loop round nodes to pick them without picking
  the whole shape, then drag, delete or smooth them as with Direct select.
  It works on one shape at a time: the one being edited, if the loop holds any
  of its nodes, or else the shape it holds the most nodes of. ⇧ adds and ⌥
  removes nodes. Only nodes already picked move; a drag from beside any other
  draws the loop.

The lassos are in a wide screen's rail; a phone's dock doesn't have them yet.

## Magic wand (Y): pick by color

Click a shape and every shape in a similar color is selected, wherever it is in
the drawing and whatever group it's in, as with Illustrator's Magic Wand.

- **Tolerance**, in the panel (on a phone, in the bar under the canvas), is how far a color can be from the one you click: on a
  scale of 0 to 255, no more than that much more or less red, green or blue. 0 takes
  only that exact color; it starts at 32. Change it after a click and the
  selection grows or shrinks to match.
- **⇧-click** adds another color to the selection, or takes it out if the shape
  was already selected. **⌥-click** takes a color out. A click on empty canvas
  deselects, and a drag draws a box round shapes, as with Select.
- A line counts by its color like any shape, and a gradient by the color it's
  listed under in *Colors*. Hidden and locked shapes are left out.

The selection then works as with Select: drag it, scale it, restyle it or delete it.
To pick exactly one of the drawing's colors, the button beside it in *Colors* does that too.

## Direct select: move nodes and bend curves

The hollow arrow in Select's slot, like Illustrator's Direct Selection. Click a
shape to show its nodes. It picks that shape alone, even inside a group (an
opened SVG's groups, or ones you made), where Select picks the whole group; a
group's row in the Layers list still selects everything in it. Then click a
node to show its handles: the node's own two,
and the facing handle of each neighbor, which together shape the curves through
it. Handles of nodes you haven't selected stay hidden, so a traced outline's
hundreds of handles don't bury its nodes.

- **Squares are nodes.** Drag one to move it; its handles move with it. ⇧-click
  adds nodes to the selection, and dragging any selected node moves them all.
- **⇧-click another shape** to add it to the selection (its outline shows),
  and ⇧-click a selected one to take it out. Nodes are edited on the first. While
  nodes are picked, a ⇧-click on that shape's own body changes nothing (it was
  likely meant for a node): Esc drops the nodes first.
- **Drag on the shape or empty canvas** to draw a marquee round nodes. ⇧ adds,
  ⌥ removes, ⌘/Ctrl + A selects every node of the shape.
- **Dots are handles.** Drag one to bend the curve on that side; the node
  selection stays as it is. On a *smooth*
  node (its two handles in line, within 10°) the other handle swings round to
  stay opposite, keeping its own length, so the curve stays smooth through the
  node. Hold ⌥ (Alt), or ⌘ on a Mac, to bend one handle on its own; the
  node is a corner from then on. A corner's handles always move
  independently.
- **Double-click the outline** to add a node there. The curve is split
  exactly, so the shape doesn't move, and the new node is selected. On a shared
  edge the neighbor gets the same node. *Add node* (+) does it with one click.
- **Smooth** gives the selected nodes two handles in line (pointing from the
  previous node towards the next), so the curve passes through without a kink.
- **Sharpen** drops their handles, making sharp points.
- **Round corner** replaces each selected corner with an arc that starts the
  given radius along each side (at most 45% of a side, so neighboring corners
  never overlap), shaped like a circular arc for that turn. Smooth nodes and
  the open ends of a line are left alone.
- **Arrow keys** nudge the selected nodes.

### Shared edges

Inlay traces each boundary between two colors once, so neighboring shapes
share the very same edge, and they meet with no gap (a shape painted on
another has the edge to itself: the one beneath runs on under it). Editing keeps it that
way: moving a node or bending a handle on a shared edge moves the neighbor's
copy too, and a node where three shapes meet moves in all three. Smooth,
Sharpen, Delete and the arrow keys follow the same rule. Locked shapes keep their edge.

To reshape one side only (pulling a shape away from its neighbor on
purpose), untick *Move shared edges with neighbors* in the Direct select panel. It
also turns off edge-by-edge Simplify.

A press only becomes a drag after 3 px of movement, so clicking a node selects
it without nudging it. The node keeps its offset from the pointer instead of
jumping to it. A whole drag is one undo step.

Nodes, handles and their invisible hit targets are drawn in layers: hit targets
underneath, visible handles above them, visible nodes on top. A neighbor's
larger target can never take the press from the node under your pointer.
Everything stays the same size on screen at any zoom. On a touchscreen each
node and handle answers to a fingertip about 40 px across, and the tool bar at
the foot of the canvas has *Delete node*, *Smooth* and *Sharpen* for the nodes
you've tapped.

## Fix in image (F)

When a shape is wrong because the image is (a speck, a gap in an outline, a
blotchy fill), fixing the pixels is often quicker than fixing the shape.
Select it and press **Fix in image** in the panel, or F: Clean up opens
zoomed on it, with its outline picked out, and leaving Clean up traces again.
See [Clean up](clean-up.md).

## Delete

Delete or Backspace (or the button in the panel) removes what's selected:

- With Direct select and nodes selected, those nodes, without breaking the
  outline (like Illustrator's Delete Anchor Point). The curve between the
  nodes either side is re-fitted to run where the old curves ran: those nodes
  keep their handles' directions, so a smooth one stays smooth and a corner
  stays a corner, and only the handles' lengths change. Between straight sides
  the gap closes straight. A run of selected
  nodes is replaced by one curve. An open line's end node just goes. A subpath
  left with one node, or with two and a straight line between them, disappears (it
  would have no area), and a shape left with none is deleted.
- On an edge shared with a neighbor, the neighbor loses the same node and gets
  the same curve, so they still meet. A node where the neighbor changes (three
  shapes meet there, or the shared edge ends) stays, with a note in the panel:
  deleting it would open a gap. Untick *Move shared edges with neighbors* to
  delete it anyway.
- Otherwise, the selected shapes.

## How it works

Editing converts each path to absolute M/L/C/Z nodes with explicit handles
(`apps/app/src/lib/pathdata.ts`). Numbers are written to three decimals and the writer is
idempotent, so touching one node never nudges the rest of the drawing. The
first shape edit copies the trace into an editable document; see
[Undo and the edit model](undo-and-edits.md).

Moving, scaling and rotating (`apps/app/src/lib/transform.ts`) are one affine matrix
applied to every point and handle. Adding, smoothing, sharpening, rounding and
simplifying are in `apps/app/src/lib/nodeops.ts`: adding splits the cubic with
de Casteljau's construction; rounding cuts each side at the radius and joins
the cuts with a cubic whose handles are (4/3)·tan(φ/4) of the arc's radius for
a turn of φ; simplifying samples the outline about a pixel apart and runs it
back through `fitChain`. Combine uses paper.js's booleans
(`apps/app/src/lib/boolean.ts`), loaded only when first used, like Mirror's,
and writes each result back through the same path writer. Outline stroke and
Offset path work out the area a stroke covers (`lib/strokeOutline.ts`) and join it
to the shape, or take it away, with the same booleans (`lib/outline.ts`). During a drag, each update is applied to the
shapes as they were when the drag began, not to the previous update, so a long
drag never accumulates rounding; the whole drag is one undo step.

Busy traces stay responsive: each shape is a memoized element and path data is
validated once per shape, so on a 2,500-shape trace a node drag takes about
25 ms per move.
