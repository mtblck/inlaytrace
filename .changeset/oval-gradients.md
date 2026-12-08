---
'inlaytrace': minor
---

Oval fades, such as the shadow under an object, are drawn as one gradient. The radial fit was a circle's, so an oval shadow stayed in bands; it is now fitted as an oval and written as a radial gradient with a `gradientTransform`. On our shadow-and-glow drawing, wrong pixels drop from 4.6% to 2.2% in Logo and from 2.2% to 0.8% in Illustration, with half the nodes. If you draw `gradient` from the result yourself: `Gradient` has a new optional `transform` (`GradientTransform`, SVG's `matrix(a b c d e f)`), set on oval ones, and without it they come out round. `toSvg` writes it for you.
