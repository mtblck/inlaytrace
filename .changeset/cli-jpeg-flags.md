---
'inlaytrace': minor
---

The command line reads JPEGs by itself: `npx inlaytrace photo.jpg` works with nothing else installed, turns the photo upright, and gives the same pixels sharp does. CMYK and other rare JPEGs still go through sharp.

Every trace option now has a flag. New: `--merge`, `--smoothing`, `--scale`, `--gradients`, `--strokes`, `--close-gaps`, `--smooth-shading`, `--keep-outlines`, `--lines-only`, and `--threshold adaptive`.
