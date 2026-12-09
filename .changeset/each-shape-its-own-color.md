---
'inlaytrace': minor
---

Logo, Illustration and Outline: a flat shape whose own shade is clearly off the nearest color the palette picked is now drawn in the color measured inside it, shared by the shapes of that shade, instead of in a commoner color close to it. A dark book cover no longer takes the green of the leaves beside it, nor a shaded petal the orange of a pot. Up to 16 colors are added this way, and only when the image has fewer colors to pick than `colors` allows: a count that holds the palette back adds none, and neither does your own `palette`. Merged colors (`merge`) work on the new colors as on any other. The new `shades` option of `traceInlay` sets how many may be added.
