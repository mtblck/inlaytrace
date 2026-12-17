---
'inlaytrace': minor
---

Small polygons keep their shape. A shape whose sides are shorter than about 9 px, such as a key on a drawn keyboard, a chip or a small tag, had corners too close together to measure, so it came out as a rounded blob. A small closed outline is now also tried as a polygon of three to six sides: each corner goes where its two sides meet, a four-sided shape whose opposite sides nearly agree is drawn as a true parallelogram, and corners are rounded by as much as the outline shows. It is drawn that way when it covers the shape about as closely as the curves did, and every corner turns at least as far as the Corners setting asks. A five- or six-sided result is drawn with four sides when that fits about as closely. Small dots and other round shapes stay curved.

Small shapes joined where a thin gap between them faded are parted again. In a JPEG, the one-pixel gaps between keys fade in places until two keys are labeled as one shape joined by a neck, or touch at a corner; the pixels of that neck still lie toward the gap's color, so where taking them away leaves two solid shapes, they are drawn in the gap's color again, and of two shapes touching only at a corner across a gap, the corner pixel nearer the gap's color takes it. A hairline lightened in places, a thin part drawn in the shape's own color, and anything in a PNG are left as they are.

In a JPEG, a small bar such as a port light or a dash is drawn as a slanted rectangle, its length and width taken from its outline, where it covers the shape about as closely as the curves did. A key up to about 160 px around, such as an L-shaped Enter key, is tried as a polygon too, so its inside corner stays sharp.

A dark line one pixel wide at a slant in a JPEG stays one line. Blurred, its two sides are different colors (a trackpad's rim between the case and the pad), so its pixels touched only at corners with no checkerboard to join, and the clean-up erased it dash by dash. Pieces of such a line that meet at a corner, or across one missing pixel, are joined, and kept joined only where they make a line at least 16 px long. A region about a pixel wide has its edges fitted as closely as a found thin line's, so it no longer collapses to nothing. PNGs are left as they were.

A thin outline whose color lies between two others is kept as a color. A blue-gray outline about halfway between navy and a pale gray was left out of the palette as their anti-aliased edge, so a cloud drawn in green on white lost its outline. A blend is where its two colors meet; a color left out that way whose pixels are mostly away from those two (under 30% beside both) is now picked while there is room under the Colors setting.

A long, faint line in a JPEG is drawn whole. The thin-line finder left out a faint rule along a laptop's front because its middle wandered a little more than the JPEG limit allowed (now 0.75 px), and because the line carried on past where the finder lost it; a straight line 40 px or longer is now followed on to where it stops, up to 40 px.

A keyboard's tray stays. In a JPEG, the gray tray between and around a laptop's keys was folded into the case color as a smear along each key's edge; a thin network touching eight or more shapes (and of 200 px or more) is now kept as drawn. Where the tray's rim faded so a key touches the case along a short stretch or at a corner, the rim is closed again so the key is still drawn as one sharp shape, and a JPEG key cap with parallel sides is kept as a parallelogram even where blur has rounded its ends a little more.

A thin line along the seam between two colors is drawn in a JPEG. A gray rule where a laptop's light case meets its green base has a different color on each side, so the thin-line finder (which looks for a line over one color) never saw it, and the labels had it only in dashes. Pixels darker (or lighter) than both sides, lying off the way between them toward a third color of the palette, are now joined into a line about a pixel wide, 20 px or longer, where the labels don't already have that outline and the line runs straight (a curved outline, a face's, is left to the labels).

Auto no longer picks Line art for a drawing shaded in grays. A black stag with gray facets has no color and is mostly dark, so it passed the ink test, and Line art drew its facets solid black. Gray pixels inside the dark, two pixels or more from the paper, at a tenth of the dark pixels or more, now make it Logo (`looksInky` takes the copy's width for this; without it, it reads as before).

Thin lines between shapes in a JPEG (the white lines of a faceted, low-poly drawing) come out even and sharp. A line a pixel or two wide used to have each of its edges fitted from the pixel steps on its own, so it swelled, pinched and broke. Now the line's middle and width are read from the pixels across it, between pixels, and both edges are placed from that one middle; where two such lines meet, the shape between them keeps a sharp corner; and a shape's tip a few pixels from a junction is no longer cut off.

A thin line's faded stretch is the line again. Where a white line a pixel wide thinned or fell between two pixels in a JPEG, those pixels were labelled one of the drawing's grays and drawn as a gray strip in the middle of the line. A thin region whose color lies between the color beside it and a color it touches only at its ends now takes that color, at the width the pixels show.

Hairlines between shapes are drawn as strokes in a JPEG. A line under two pixels wide that is lighter or darker than the shapes on both sides of it (the white lines between the facets of a low-poly drawing) is now one path down its middle with one measured width, and the shapes either side meet under it, as Outline art already does for its outlines. As a shape cut out of its neighbors, its two edges were fitted apart, and it came out thick, wobbly and broken. A lone stroke on one background, a strip beside a gradient and a line wider than that are drawn as before.

A hairline is now followed through the pixels where it runs beside a mid-tone shape and took that shape's color, so a network of lines between facets comes out whole instead of dashed, and two lines that run close together stay two lines.

Exact shapes now include regular stars: a star of 3 to 8 points is drawn with equal points and straight sides, like the circles, rectangles and regular polygons before it.

Straight hairlines are drawn straight, from where they meet to where they meet. The lines between a low-poly drawing's facets used to follow their skeleton, which wanders half a pixel and bends toward every crossing; each that keeps to one line is now that line, the point where lines meet is where they cross, and the short spurs and tiny loops thinning left at crossings are gone.

A thin line alone on one shape (a laptop's front edge, a rule across a panel) is a stroke too, unless the line was already read from the picture with its own middle and width. One line that the palette split into two close colors along its length is one stroke in one color.

`shapes: 'tiled'` keeps thin lines as cut-out shapes: Tiled promises that nothing overlaps, and a stroke lies on the shapes under it.

A small straight bar that other shapes meet (a slot between a body and its edge) is fitted as one slanted rectangle, where its two edges, fitted apart, bulged and pinched.

A dark hairline is followed round a corner. Where a line turns and thins, its corner pixels took the color of the shape beside it and the line came out as two strokes that stopped short; two long pieces of one line are now joined through the dark pixels between them, so a line that comes back beside itself (the front edge of a laptop) is one stroke. Its long straight stretches are written as straight lines and each turn between them as one curve.

The shapes under a hairline's stroke meet on the stroke's middle. Read from the pixels, their shared edge was read off the line's own dark or light pixels, to one side of it, and a sliver of the wrong shape showed beside the stroke.

A small bar with round ends is a pill: when the picture shows the corners of the bar's box empty, its ends are half circles and the shapes that meet it meet it on them; a bar with square ends stays a rectangle.

One hairline that the palette gave two far-apart colors along its length (dark near a shape, paler further on) is one stroke in the color most of it has, when the second piece is a hairline itself, lies on the same shape and carries the first on end to end.

A shape that narrows to a point keeps its point in a JPEG. A whisker's or a brush stroke's last pixels fade into shades between its color and the ground's, and the point came out stopped short and rounded, with its tip left behind as a blob, or twisted where the palette held a second near-black. The taper is now followed through the picture's own pixels to where it runs out, and across the breaks where it dimmed; a last stretch in a second shade of the same ink is folded into it; and where an outline doubles back on itself within a few pixels the fit puts a corner, so the point is sharp instead of a knob. Lossless art is unchanged.

A scalloped edge keeps its scallops. The smoothing that irons out pixel steps measures how tightly an outline bends over a short and a longer stretch and trusts the gentler reading, so a row of teeth or the wavy edge of a stamp, which bends one way and back within the longer stretch, was flattened. Where an outline swings to one side of its own average, to the other and back within a few pixels, the short reading is used and the waves stay; small features of faces gain the most. Poster's stacked bands are smoothed as before. A small bar is only read as a rectangle or a pill when both its long sides are straight, so a row of teeth is no longer drawn as one.

A row of teeth is pointed. Where an outline turns sharply one way, the other and back every few pixels, each crest standing 2 px or more off its neighbors (teeth, a saw edge), every crest gets a corner; a wobble a pixel deep does not. And where two colors run out side by side to one point (a fang half white, half gray), each keeps its own side of the fading tip, so neither hooks round the other's end.

A small shadowed patch wedged between two shapes joins the shape it belongs to. Where a shape dims beside a dark one in a JPEG, a few pixels were named the palette's dark color and left as a dark wedge in the lighter shape's corner; when their average color is clearly nearer a neighbor's than the one they were given, they take the neighbor's.
