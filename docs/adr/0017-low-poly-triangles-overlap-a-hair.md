---
public: false
---

# 0017: Low-poly's triangles overlap a hair instead of sharing edges

- **Status:** Accepted
- **Date:** 2026-12-31
- **PR:** [#524](https://github.com/mtblck/inlaytrace/pull/524)

## Context

Every traced preset fits each color boundary once and shares it between the
shapes either side, so the visible shapes tile or nest with no partial overlap
(ADR 0009). Low-poly isn't traced: it fills Delaunay triangles with flat
colors, a few thousand of them, and every triangle edge between two colors is
anti-aliased twice, once by each side. Drawn exactly side by side, the
background shows through as a pale hairline along every such edge, which is
the whole look ruined at screen sizes. Merging same-colored triangles fixes it
only inside one color (they are one path already).

## Decision

We grow each triangle 0.3 px out from its middle, so neighbors overlap by a
hair and no seam shows. This is the one preset whose shapes partly overlap.

## Consequences

The invariant tests' gap check holds for Low-poly; their overlap check doesn't
apply to it. A Laser cut file of a Low-poly drawing would cut each edge
between two colors twice, 0.6 px apart, so the Laser cut card warns about it
as it does for stacked shapes. If a cutter use for low-poly comes up, write
its cut file from the ungrown triangles instead.
