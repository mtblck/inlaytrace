---
'inlaytrace': patch
---

Flat art saved as a JPEG no longer leaves a sliver of the image's edge in no shape. Where a color boundary met the image's edge, the step that carries a shape's outline through a thin stroke landing on it could take that meeting point for a stroke's foot and move it off the edge, leaving a transparent wedge there (80 px² along the bottom of a 640 px photo traced with Logo). Points on the image's edge now stay on it.
