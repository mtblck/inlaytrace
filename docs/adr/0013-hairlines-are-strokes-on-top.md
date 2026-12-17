---
public: false
---

# 0013: A hairline in a JPEG is a stroke drawn on top

- **Status:** Accepted
- **Date:** 2026-12-16
- **PR:** [#420](https://github.com/mtblck/inlaytrace/pull/420)

## Context

Inlay traces every color boundary once and writes shapes that tile, so a thin
line was a cut-out shape like any other: two edges, each fitted from pixel
steps. On a line one or two pixels wide in a JPEG (the white lines between the
facets of a low-poly stag) that gave lines that swelled, pinched and broke,
with white gaps between the line and the shapes beside it. Vectorizer.AI draws
the same lines sharp and even.

Two ways to fix it were tried. Placing both edges from one middle and one width
(`bands.ts`) helped and moved the stag from 97.94% to 98.19% of pixels within
tolerance, but Matt judged the result "a mess compared to vectorizer": per-edge
fixes on a cut-out hairline do not reach that look. The other way is what
Vectorizer.AI does: one center path with one width, stroked over shapes that
meet under it. That breaks the rule that nothing overlaps.

## Decision

In a JPEG traced as flat art, a line under about two pixels wide that is
lighter or darker than the shapes on both sides is written as a stroke down its
middle with one measured width, and the shapes beside it meet under the stroke
on its middle (`hairlinesOf` in `strokes.ts`, `underStrokes` in `fitting.ts`).
A thin line alone on one shape is a stroke too. Matt chose this in the thread
on December 16.

`shapes: 'tiled'` keeps thin lines as cut-out shapes, because Tiled promises
that nothing overlaps. Lossless art, Line art and Poster are unchanged.

## Consequences

- The stag traces at 98.27% with 113 shapes and under 700 nodes, against
  Vectorizer.AI's 98.24%; the hairline junction fixture needs fewer nodes.
- Cut out output now has strokes in it, which
  [0009](0009-shapes-whole-under-what-is-painted-on-them.md) did not: the
  shapes under a stroke still tile, and the stroke lies over their shared edge.
  Anything that reads the output as fills only (a cutter, the laser cut file of
  [0014](0014-laser-cut-file-is-red-cuts-and-blue-scores.md)) has to decide
  what a stroke means.
- A stroke has one width, so a line that truly tapers is not a hairline:
  tapers are followed to a point as shapes (`tapers.ts`).
- Lettering and long winding lines are left as shapes; only light lines are
  followed through pixels that took a neighbor's color, since doing the same
  for dark lines took eyes into face outlines on the detail score.
- Revisit if people who cut ask for hairlines as shapes in Cut out as well:
  that would be a setting, and Tiled already does it.
