---
'inlaytrace': patch
---

Large traces are faster, and the SVG is byte for byte what it was. A halftone of round dots traces in well under half the time (Logo on 10,000 dots at 1200 px: 14.7 s to 6.0 s), Logo, Illustration and Outline art at 3200 px take 7–23% less time on photos and flat art (Poster 4–18% on photos), and `detectSymmetry` runs about 2.5 times faster on large images.
