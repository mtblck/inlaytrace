---
'inlaytrace': patch
---

The image's corners are always covered. Where a color boundary met the image's edge a pixel or three from a corner, the outline that ran along the edge and round the corner was fitted as a curve, which cut the corner off and left a small transparent wedge there (up to 12 px² on a 640 px photo, mostly in Poster). Outlines along the image's edge are now written straight, through its corners.
