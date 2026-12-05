---
'inlaytrace': minor
---

Every preset now cuts its shapes out by default (`layers: false`), so each edge is traced once and shared by the shapes either side. `illustration`, `outline` and `poster` used to stack them; pass `layers: true` for the old output. Gradients no longer need `layers`: `illustration` and `outline` draw soft shading as gradients cut out too (pass `gradients: false` for flat color, as a cutter wants).
