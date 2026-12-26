---
'inlaytrace': minor
---

Small shapes come out as what they are. A star, a plus sign or a notched shape under about 20 px had corners too close together to measure, so it was traced as a blob. Its anti-aliased pixels say how much of each the shape covers, so the shapes that could have made them are now drawn, moved until they match, and the closest is kept: on test shapes 6 to 40 px across, edges are about half as far off as before (0.12 to 0.06 px from a PNG, 0.14 to 0.07 from a JPEG at quality 72), and stars about a tenth. It also works on images enlarged before tracing (`scale`).
