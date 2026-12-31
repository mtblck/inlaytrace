---
'inlaytrace': minor
---

A `lowpoly` preset draws an image as flat triangles: about `triangles` of them (default 2000), more where the image has detail, in `colors` clustered colors or your own `palette`, and in grays with `grayscale`; the command line takes `--triangles`. `PresetName` and a preset's `kind` gain `'lowpoly'`. The triangles overlap by a fraction of a pixel so no seams show. `inlaytrace/experimental` adds `plot`, which draws a photo as pen strokes for a plotter (crosshatching, a spiral, or one continuous line), and `plotSpacing`, the line spacing `plot` will actually use.
