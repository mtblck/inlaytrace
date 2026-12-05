---
'inlaytrace': minor
---

New `linesOnly` option for `lineart` and `centerline`: only the lines of a drawing in color, not its dark areas. Line art splits by lightness, so a painted drawing's shadows and dark fills came out as solid ink. With `linesOnly`, ink is what's darker than both of its sides (a black-hat filter), at a radius measured from the image's own line width, and each line is cut at half its depth so it keeps its drawn width. On a painted pot and two mugs, Line art went from three black silhouettes to the outlines alone. The width is one for the whole image, so a line much bolder than the rest can drop out. Off by default; it adds about 0.4 s at 1024 px and 0.8 s at 2048.
