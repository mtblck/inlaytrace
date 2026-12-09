---
'inlaytrace': minor
---

Edges between two colors in a JPEG are smoother. A JPEG stores color at half resolution, which leaves a fringe of in-between pixels along an edge (brown where green meets orange). Each of those pixels now goes to the side it matches in brightness, where before a whole piece of fringe went to one side and the edge stepped in and out. Traces of JPEGs come out with fewer nodes (about 3% on PerfectVector's benchmark at the same score). Images saved without loss and photos (Poster) trace as before.
