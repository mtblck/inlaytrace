---
'inlaytrace': patch
---

Logo and Illustration keep small flat shading on grainy or lossy art, such as a thin darker band in hair or the inside of a mouth, which used to be dropped as the anti-aliased edge between its neighbors. A soft edge's blend no longer crowds out a real fill close to it (a face traced pale gray at 2×). Stacked shapes keep a hole when a shape painted before them is anywhere inside it, not only along its edge, so a white eye inside a dark rim is no longer painted over.

`keepOutlines` no longer takes a print's grain or stipple for lines: a line must also be deeper than the light specks around it. Fills stay clean, small shading keeps its color, and traces of grainy art with it on are much smaller.

`peakPalette` takes a `scale` option (how many times the image was enlarged), and `trace` passes its own `scale` on to it.
