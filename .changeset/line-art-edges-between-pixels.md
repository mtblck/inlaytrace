---
'inlaytrace': minor
---

Line art's ink is now placed between pixels too, read from how dark each pixel at a stroke's edge is against the paper, and its curves are fitted more closely. Strokes used to sit on the pixel grid, a little too wide or too thin. On PerfectVector's public benchmark the line art goes from 95.36% of pixels matching to 96.33%, for about 28% more nodes on that image, and the whole benchmark from 98.22% to 98.34%. Sticker cut lines are traced the same way. Also fixed: two straight sides whose corner was too slight to find are now joined where they cross, which sharpens some corners in every look.
