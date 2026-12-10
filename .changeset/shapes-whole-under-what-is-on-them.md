---
'inlaytrace': minor
---

Cut out, a shape is written whole under the shapes painted on it. A thin shape cut out of its host used to show the color beneath along both its anti-aliased edges, so a 1 px vein came out half the color under its leaf. Now each shape is painted on the neighbor it shares the most edge with, and its path runs on under everything painted on it: the background under everything, a leaf under its veins. Edges are still fitted once and shared, the visible shapes still tile, and two paths are either nested or side by side, never partly overlapping. On PerfectVector's benchmark the mean match goes from 98.61% to 98.83% and the still life from 97.72% to 98.51%, with 12% smaller files. `wholeBackground` now means this (it used to make only the background whole); `wholeBackground: false` still cuts every shape out to tile with no overlaps, for a cutter that cuts each piece on its own.
