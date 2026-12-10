---
'inlaytrace': patch
---

Faint thin lines survive smoothing. Logo, Illustration and Outline art smooth a noisy image (a JPEG) before picking colors, and that took out lines a pixel or two wide that are close in color to what they lie on, such as a leaf's pale veins. Smoothing now finds those lines first and evens out their noise only along them, so they are traced, while the noise around them is smoothed as before. On a test card of fine detail saved as JPEG, Illustration keeps 130 and 125 of 224 features at quality 72 and 45 (from 119 and 118), and Logo 114 and 101 (from 99 and 99); PerfectVector's benchmark scores the same. `smoothShading` does the same. Images that aren't smoothed (clean PNGs, photos with Poster) trace as before.
