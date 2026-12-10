---
'inlaytrace': patch
---

`sticker` leaves out a background only when it shows across the drawing: a filled shape whose part not covered by the opaque shapes painted after it spans at least 95% of the drawing's width and height. It used to go by the shape's written outline, so with shapes written whole under what is painted on them, a sky with the ground painted on it spanned the drawing and was left out, though only its top half showed.
