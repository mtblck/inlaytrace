---
order: 3.5
---

# The SVG editor

Inlay's Edit mode is a small SVG editor for fixing and finishing drawings,
traced or opened as SVG. Three ways in:

- **Edit shapes** at the top left of the canvas ([The workspace](workspace.md)).
  On a phone, *Edit* in the dock switches to it
  ([On a phone](on-a-phone.md)).
- **A tool's key** (V, A, M, G).
- **[inlaytrace.com/svg-editor](https://inlaytrace.com/svg-editor/)** opens
  the app ready for an SVG (`/app/?mode=edit`): the first file you drop opens
  in Edit mode, and an image is traced first.

What you can do there:

- [Colors and background](colours-and-background.md): replace, pick, merge
  and remove colors; add a background.
- [Editing shapes](editing-shapes.md): select, move, scale, rotate, group and
  reorder shapes; layers and names; gradients; edit nodes and curves; simplify.
- [Mirror](mirror.md): keep one half and reflect it, or repeat a slice.
- [Open an SVG](open-an-svg.md): what an imported SVG keeps.
- [Undo and the edit model](undo-and-edits.md): what happens to edits when
  you re-trace.
- [Export](export.md): SVG, PNG, PDF, EPS, DXF, layers and swatches.

It's growing into a simple vector editor that also traces
([ADR 0010](../adr/0010-a-simple-vector-editor-that-also-traces.md)): for now
it fixes traces and opened SVGs, while brushes, soft masks and effects are left to
Figma, Illustrator and Inkscape. *Copy SVG* takes your shapes there.
