---
'inlaytrace': minor
---

Small polygons keep their shape. A shape whose sides are shorter than about 9 px, such as a key on a drawn keyboard, a chip or a small tag, had corners too close together to measure, so it came out as a rounded blob. A small closed outline is now also tried as a polygon of three to six sides: each corner goes where its two sides meet, a four-sided shape whose opposite sides nearly agree is drawn as a true parallelogram, and corners are rounded by as much as the outline shows. It is drawn that way when it covers the shape about as closely as the curves did, and every corner turns at least as far as the Corners setting asks. A five- or six-sided result is drawn with four sides when that fits about as closely. Small dots and other round shapes stay curved.

Small shapes joined where a thin gap between them faded are parted again. In a JPEG, the one-pixel gaps between keys fade in places until two keys are labeled as one shape joined by a neck, or touch at a corner; the pixels of that neck still lie toward the gap's color, so where taking them away leaves two solid shapes, they are drawn in the gap's color again, and of two shapes touching only at a corner across a gap, the corner pixel nearer the gap's color takes it. A hairline lightened in places, a thin part drawn in the shape's own color, and anything in a PNG are left as they are.
