---
'inlaytrace': minor
---

`illustration` and `outline` now cut their shapes out by default (`layers: false`), as `logo` already did, so each edge is traced once and shared by the shapes either side; pass `layers: true` for the old output. `poster` still stacks. Gradients no longer need `layers`: `illustration` and `outline` draw soft shading as gradients cut out too (pass `gradients: false` for flat color, as a cutter wants).
