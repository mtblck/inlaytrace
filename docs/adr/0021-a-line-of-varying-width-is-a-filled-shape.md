---
public: false
---

# 0021: A line of varying width is a filled shape that remembers its line

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

Illustrator's Width tool (⇧W) makes a line wider or narrower along its way. SVG
strokes have one width, and the SVG 2 proposal for more isn't in any browser.
Two ways to have it:

- Keep a stroke with a width profile in the document, and turn it into an
  outline wherever it's drawn or written. Every reader of a shape (the canvas,
  some eight exporters, the boolean tools, cut and print previews) would need to
  know of it, and one that didn't would quietly draw an even line.
- Turn the line into the area it covers once, when it's changed, and keep the
  line and its widths beside that.

## Decision

We store the area as the shape's path data, filled, with the line, its width and
its width points in `DocPath.varied` (`lib/width.ts`). `varied.of` is a
fingerprint of that path data, as for text (`lib/textShape.ts`): moving, scaling
and turning renew it, and anything else that changes the outline leaves a plain
filled shape.

## Consequences

Every export and every tool works on it with nothing added, and the file looks
the same in any program. The Width tool can change it again, or make it an even
line, until something else edits its outline; then it stays as it looks, and only
Undo brings the widths back. An exported SVG opened again is a filled shape too.
Dashes aren't kept. Scaled more one way than the other, the widths are only
close, and the next change draws them as the tool would. A hook bent
much tighter than the line is wide can lose a little of its inner edge. If browsers
gain strokes of varying width, we'd revisit this for SVG export.
