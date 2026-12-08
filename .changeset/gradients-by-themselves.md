---
'inlaytrace': minor
---

Logo and Poster draw gradients when the image is shaded. With `gradients` left out, the two looks now measure the image's soft shading and trace shades as gradient fills when there is some, where they used to cut every shade into flat bands (a shaded logo came out 18 to 32% wrong pixels; now about 1 to 3%). Flat art measures as having none and traces exactly as before, `gradients: false` never draws a gradient, and your own `palette` still turns them off. New: `shadeLevel(rgba, width, height)`, the measure it uses, and `shaded` on the result, true when gradients were turned on this way.
