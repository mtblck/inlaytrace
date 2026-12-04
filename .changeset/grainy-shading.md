---
'inlaytrace': patch
---

Logo and Illustration keep small flat shading on grainy or lossy art, such as a thin darker band in hair or the inside of a mouth, which used to be dropped as the anti-aliased edge between its neighbors. A soft edge's blend no longer crowds out a real fill close to it (a face traced pale gray at 2×). Stacked shapes keep a hole when a shape painted before them is anywhere inside it, not only along its edge, so a white eye inside a dark rim is no longer painted over.
