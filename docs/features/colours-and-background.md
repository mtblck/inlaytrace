---
order: 3
---

# Colors and background

Edit mode → *Colors*, in the panel. Every color the trace found is listed with how many
shapes use it, most-used first. While every selected shape is one color, that
color's row is highlighted.

## Select a color's shapes

Click a color's hex or shape count to select every shape in it, recolored or
not. ⇧, ⌘ or Ctrl adds them to the selection, or takes them out if they are all
selected already. Hidden and locked shapes are skipped.

## Replace a color

Click a swatch and pick a new color. Every shape in that color changes. A
shape with a gradient is listed under its average color, and replacing that
color fills it flat. The
row shows the original color beside the new one, and *Reset* puts it back. One
session in the color picker is one undo step, however much you drag it around.

## Pick a color from the image

The pipette beside each swatch (and the background's) arms the eyedropper.
Click anywhere on the image and that color, read from the **original**
pixels, replaces the ink, whichever view you're in: you get what the artist
used, not the trace's approximation of it. In Chrome and Edge, *Pick from
screen* in the banner picks from anywhere on your screen instead. Esc or
*Cancel* puts it away. A pick is one undo step.

## Merge two colors

Logo, Illustration and Pixel art. *Merge* on a row, then a swatch under *Into*,
folds that color into the other. Unlike making them the same color, this
re-traces with one color fewer, so the edge between the two disappears and
their shapes become one: fewer paths, and no seam for a cutter to follow.

Because it re-traces, merging asks first if you've edited shapes (like any
trace setting). Merged colors are listed under the colors with *Unmerge*,
which brings one back. Choosing another preset clears merges.

## Remove a color

*Remove* deletes every shape in that color, so those areas become transparent,
or show the background if you've added one. This is the quickest way to drop an
image's background. *Restore* brings a color back; *Restore all* resets every
color edit.

## Background

The last row. *Add* puts a color (white to start) behind every shape; click
the swatch to change it, *Remove* to go back to transparent.

The background only shows where nothing covers it: shapes you deleted, colors
you removed, or transparent areas of the original. It exports as the SVG's first
element, so everything sits on top of it, and as its own layer in the layers zip.
Adding it and changing its color are separate undo steps.

## How it works

Merges are a trace setting (`merge: { from: into }`, traced colors).
Inlay labels every pixel with the full palette first, so
anti-aliased edges are judged against both colors, then relabels merged
colors as their targets (following chains) before any region is built
(`mergeLabels` in `packages/inlay/src/inlay.ts`). Poster's colors are cluster
averages rather than the image's real colors, so it doesn't offer it; Line
art has one color.

The eyedropper reads the original image's pixels once per image into a
full-size buffer (`colourAt` in `apps/app/src/lib/image.ts`) and maps the click from the
canvas to the original's pixel grid, so it works at any zoom and on upscaled
traces.

Color edits don't touch geometry. They're stored by the *traced* color
(`{ recolor: { "#e9a13d": "#123456" }, removed: [...] }`), alongside the
background, and applied when drawing and exporting. So they survive re-tracing,
as long as the tracer still finds that color. See
[Undo and the edit model](undo-and-edits.md).
