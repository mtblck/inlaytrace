---
order: 4.5
---

# Open an SVG

Drop, paste or choose an `.svg` and it opens to **edit**, not to trace: its
own shapes become the drawing, straight in Edit mode. Recolor, move,
scale, reshape nodes, group, mirror, then export it like any trace.

## What comes in

- Paths, rectangles (rounded too), circles, ellipses, lines, polylines and
  polygons, inside any nesting of groups and transforms (translate, scale,
  rotate, skew, matrix), which are applied to the shapes.
- Fills and strokes from attributes or inline `style`, inherited from groups.
  Colors by hex, `rgb()` or name. A stroke stays a stroke, its width scaled
  with its transform, with its ends, corners and dashes. Where the first dash
  starts (`stroke-dashoffset`) and how far a sharp corner may reach
  (`stroke-miterlimit`) aren't read: the line starts with a whole dash, and
  corners use SVG's own limit, 4.
- Arcs, converted to curves. Even-odd fills, rewritten as nonzero by turning
  each hole the other way, so they look the same.
- One path that draws several separate areas (a compound path) opens as a
  shape for each area, its holes kept with it, so each selects on its own,
  unless its outlines cross, which would look different apart.
  A path of several stroked lines opens as a line each.
- The viewBox becomes the drawing's size, its corner moved to 0, 0.
- Shapes wholly outside the artboard (the viewBox), which the file never
  shows: Inlay counts them and asks. **Delete them** leaves them out;
  **Keep and grow the artboard** brings them in, the artboard grown to the
  box round everything and the drawing moved into it. The choice is
  remembered when the page reloads.
- A physical size: an SVG whose width is in inches, mm, cm, pt or pc exports
  at that size (grown with the artboard, at the same scale), instead of in
  pixels.
- Layers, groups and names. A `<g>` is a group, groups inside groups too. A
  named group directly in the file (how Illustrator and Affinity write a
  layer) or one Inkscape marks as a layer opens as a layer. Names come from
  Inkscape's label, `data-name`, or the id as Illustrator spells a name
  (`Layer_x20_1` is "Layer 1"); ids a program numbered itself (`path12`) are
  not names. A nameless group holding one thing, or wrapped round the whole
  drawing, is left out, so a click still picks one shape. They show in the
  [Layers list](editing-shapes.md#layers-find-name-hide-and-lock) and are
  written back on export.
- Linear and radial gradient fills, kept as gradients: stops borrowed from
  another gradient, bounding-box or user-space units, and every transform
  they sit under. They move with their shapes when you edit, and export to
  SVG, PDF and EPS as gradients, the same as a traced one. A gradient along a
  line that Inlay exported opens as its one shape and line again.

## What doesn't, and is said so

The Look step lists anything the editor can't keep as it was:

- **Patterns** are drawn in one color, and **gradient strokes** in their
  first stop's color.
- What a gradient can't keep: a **focal point** off center is drawn centered,
  **reflect or repeat** is drawn padded, and more than 16 stops are thinned
  to 16.
- **Transparency** is drawn opaque.
- **Text, images, `<use>` references and embedded HTML** are left out.
- **Clip paths** open as [clip masks](editing-shapes.md#clip-mask-show-shapes-only-inside-another)
  you can move, edit or release. One that crops nothing (a frame as big as the
  artboard, which design programs add to every file) is dropped. One measured
  by its shape's own box, sized in percent, clipped itself, or made of text is
  ignored, with the shapes drawn whole. Released, the clip is a gray shape
  behind what it cropped.
- **Filters** are left out; **masks** (`<mask>`, which fade by brightness) are
  ignored (shapes drawn whole).
- **`<style>` rules** aren't read (inline `style` attributes are).

*Trace it as an image instead* traces the SVG as drawn, like any picture.

## Safety

The file is read as data: its shapes are rebuilt as paths by our own writer
and colors normalized, and then go through the same checks as a trace before
any of it becomes markup. The original is only ever shown as an image, where
browsers run no scripts and load nothing else, so a script inside it never
runs (the browser tests check this).
