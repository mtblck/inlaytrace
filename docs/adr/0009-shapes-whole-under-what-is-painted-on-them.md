---
public: false
---

# 0009: Write each shape whole under the shapes painted on it

- **Status:** Accepted
- **Date:** 2026-12-10
- **PR:** [#378](https://github.com/mtblck/inlaytrace/pull/378), for issue [#359](https://github.com/mtblck/inlaytrace/issues/359)

## Context

Cut out, every shape was its own region with a hole or notch for each shape
beside or inside it, so the shapes tiled exactly: "no gaps, no overlaps", the
claim the README and site led with. Only the background was written whole
(`wholeBackground`). But a thin shape and the notch cut for it in its host are
anti-aliased separately, so along both its edges the color painted beneath
shows through, and a 1–2 px shape is all edge: a 1 px vein cut out of its
leaf rendered at (143,173) where the same vein on a whole leaf is (90,130).
On PerfectVector's benchmark that seam bleed cost the still life about 10
points of its thin-detail match.

Measured at 1× on the benchmark (match %, mean of 8 / still life; thin ≤4 px
match, mean):

| Variant | Mean | Still life | Thin ≤4 px | Exact? |
|---|---|---|---|---|
| As shipped | 98.61 | 97.72 | 69.8 | tiles |
| A1 islands: shapes in a hole painted on a whole host | 98.72 | 97.82 | 72.5 | nested |
| A2 underlap: every shape reaches under the neighbors painted after it | 98.79 | 98.33 | 73.7 | partial overlaps |
| **Nested: each shape whole under the shapes painted on it** | **98.83** | **98.51** | **74.1** | nested |
| `layers: true` (flat-art stacking) | — | 97.72 | — | layers |
| PerfectVector | 99.13 | 98.24 | 78.8 | — |

A2 gave the gain but ended the claim: two side-by-side shapes overlap. A1
kept it but most of the loss is at thin shapes that touch their host's edge
(a vein running to the leaf's rim), not true islands. `layers: true` gained
nothing: on the still life only 105 of 1,585 outline chains got a completion
(votes at the junctions decide few edges, and the 95% covered check rejects
most of the rest), so almost every edge stayed a cut-out seam.

## Decision

Cut out (`wholeBackground`, on in Logo, Illustration and Outline art), each
shape is painted on the neighbor it shares the most edge with among those
painted before it (larger outlines first), and its path is its own region plus
everything painted on it, without the holes those sit in. Two paths are nested
or side by side along one shared edge, never partly overlapping; the visible
shapes still tile, and every edge is still fitted once and shared.
`wholeBackground: false`, the app's new *Tiled*, cuts every shape out to tile
with no overlaps. Pixel art, Poster's cut out, line art and stacked shapes are
unchanged.

## Consequences

- Benchmark mean 98.61 → 98.83 and still life 97.72 → 98.51 (past
  PerfectVector's 98.24), with 12% smaller files; Chromium renders the still
  life 97.67 → 98.44. Our own fixtures need 9–42% fewer nodes at the same error (within 0.01 point either way).
- The claim changes from "no overlaps" to "nested or side by side, never
  partly overlapping"; "each edge is fitted once and shared" and "fit together
  exactly" stay. An edge can now be written in more than two paths (a host's
  path runs along the far side of what is painted on it).
- Paint order now matters in cut-out traces: sending a shape behind its host
  hides it, and removing a color shows the shape it sat on, not a hole.
- A layered-vinyl or screen-print zip gets a full trap under every color
  printed on another. Pieces cut to butt (inlay, marquetry, knockouts) need
  *Tiled*; the DXF button says so. The December note that nested letters
  stay cut out "because a cutter weeds them" no longer holds by default.
- Revisit if a cutting workflow needs tiling by default, or if the host
  choice (most shared edge) shows seams where a different host would hide them.
