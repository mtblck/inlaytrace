---
'inlaytrace': minor
---

Fewer nodes on smooth curves. After the fitter splits a stretch into cubics, neighboring pieces are joined back wherever one cubic fits both within the same tolerance and quarter-turn limit. Every look draws with 2 to 10% fewer nodes (7% on a public benchmark of noisy JPEGs), and curves stay inside the tolerance you set; a joined curve may use more of it, so thin line art can sit up to the tolerance from the source where it sat closer before.
