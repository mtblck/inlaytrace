---
'inlaytrace': minor
---

Noisy images are smoothed by themselves. With `smoothShading` left out, Logo, Illustration and Outline art now measure the image's noise (JPEG artifacts, the grain of generated images) and smooth it away before picking colors, at half the strength of `smoothShading: true`. Flat areas trace as whole shapes with fewer points: on a public benchmark of eight noisy JPEGs, 23% fewer anchor points and slightly closer to the artwork. Clean images trace exactly as before, and `smoothShading: false` never smooths. New: `noiseLevel(rgba, width, height)`, the measure it uses; a `strength` argument for `smoothShading`; and `smoothed` on the result, true when the image was smoothed. The first trace of a noisy image takes about a second longer per megapixel.
