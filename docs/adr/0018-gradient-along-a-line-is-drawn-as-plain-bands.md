---
public: false
---

# 0018: A gradient along a line is written as plain linear-gradient bands

- **Status:** Accepted
- **Date:** 2026-12-31
- **PR:** https://github.com/mtblck/inlaytrace/pull/527

## Context

Matt asked for a third gradient style, next to linear and radial, where the
colors follow a line drawn across the shape. He chose "along the line" (the
stops run from the line's start to its end) over Vezeria's diffusion curves
(a color on each side of each line, blended between lines). SVG, PDF and EPS
have neither. Vezeria writes such fills as a PNG inside the shape; Inlay's
files go to cutters, print shops and other editors as vectors, so a picture
was ruled out. A mesh of small flat or shaded triangles would be smooth
everywhere but runs to hundreds of kilobytes per shape.

## Decision

We keep the drawn line in the document (`{ type: 'along', points, stops }`,
app-only, never in the `inlaytrace` package) and draw it everywhere from the
same parts (`apps/app/src/lib/alongGradient.ts`, its bands worked out in
`alongBands.ts`, which loads the first time one is drawn): the line sampled every few
pixels (9 to 121 samples), each sample's Voronoi cell within the shape's box
as one band, filled with an ordinary linear gradient along the line there, all
clipped to the shape over its average color. SVG writes them as a `<g>` with a
`clip-path` and `data-inlay-along` / `data-inlay-stops`, which Inlay reads back
as the one shape; PDF and EPS paint the bands as axial shadings inside a clip.

## Consequences

Until `alongBands.ts` has loaded, the canvas draws the shape in its average
color; the export worker waits for it before making any file.
Every program that reads SVG clipping paths and linear gradients shows what
Inlay shows, and the canvas draws the same parts, so the two can't drift. A
shape costs about 25 to 35 KB. Each point takes the color of the nearest part
of the line, so where a line doubles back tightly the color changes sharply
along the points equally near two parts. Other programs see a clipped group of
bands, not one gradient they can edit. A smooth blend between parts of the
line (inverse-distance or diffusion) would need a mesh; revisit if those sharp
changes come up in real use.
