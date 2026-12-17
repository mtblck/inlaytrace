---
public: false
---

# 0014: The laser cut file is red cut lines and blue score lines

- **Status:** Accepted
- **Date:** 2026-12-16
- **PR:** [#420](https://github.com/mtblck/inlaytrace/pull/420)

## Context

People who laser cut had to take the SVG or DXF export and strip the fills,
set hairline strokes and delete doubled lines by hand: where two shapes share
an edge, both outlines carry it, and a laser that follows both burns the line
twice. Matt picked a laser cut export from three suggested features on
December 16.

Laser software (LightBurn, Glowforge, xTool, Epilog's driver) assigns
operations by stroke color or by DXF layer, and treats a very thin stroke as a
vector cut. There is no single standard, but pure red for cutting and pure
blue for scoring or engraving lines is a common convention, and every
one of those programs lets the user remap colors.

## Decision

The app writes a separate **Laser cut** file, as SVG or DXF
(`apps/app/src/lib/cutFile.ts`), named `<name>-cut`:

- Every shape's outline is a cut line in red `#ff0000` (SVG group `Cut`, DXF
  layer `CUT`, color 1). An edge two shapes share is written once, and the
  kept edges are joined end to end.
- Every stroke is a score line in blue `#0000ff` (`Score`, `SCORE`, color 5),
  less any stretch a cut already follows.
- No fills; every line is a hairline of 0.001 in at the export size.
- The page's own rectangle is left out. With a sticker, its edge is the cut
  and the art is scored.

## Consequences

- It works the same in Cut out and Tiled, because both write each shared edge
  identically in the two shapes. Stacked shapes run on under one another, so
  their hidden outlines would be cut: the app says so beside the buttons and
  points to Cut out or Tiled. Clipping stacked outlines would fix that and
  needs boolean operations (paper.js, loaded on demand).
- The hairlines of [0013](0013-hairlines-are-strokes-on-top.md) come out as
  score lines, which is what a line drawn on a piece usually is.
- It is app code only, so the npm package has no cut file. Revisit if package
  users ask.
- The colors are fixed. Revisit with a color choice if people report software
  that needs others and cannot remap.
