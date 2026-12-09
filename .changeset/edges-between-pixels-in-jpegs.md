---
'inlaytrace': minor
---

Edges in a JPEG are now placed between pixels, from the blend of the two colors at the edge, as they already were in a PNG. They used to sit on the pixel grid, up to half a pixel off. On PerfectVector's public benchmark the share of matching pixels goes from 98.02% to 98.22%, for about 4% more nodes, because curves are also fitted more closely to these better-placed points. Photos (Poster) and thin line art trace as before.
