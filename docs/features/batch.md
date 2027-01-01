---
order: 7.5
---

# Several images

Drop or choose several images at once, or press **Add images** under the
image's name, and they open as a **set**: the same three steps as one image,
with a strip of all of them under the canvas.

- **The first is on screen**, an ordinary image: clean it up, pick its look,
  edit its shapes, all as usual. An image already open joins the set first.
- **The others are traced in the background**, each in the look Inlay guesses
  for it (as one image opened alone would be), and the strip shows each trace
  as it arrives. Click one to put it on screen. The one you left keeps its look,
  its settings and its edits, and comes back as it was.
- **Use this look for all**, in Look, copies the look and settings on screen to
  every other image in the set, and traces them again. Images whose shapes or
  colors you edited ask first, since a new look throws those edits away; Clean
  up's changes are kept.
- **The Make card is the set's.** Pick one in Make and every image gets its
  settings (Laser cut's tidy, tiled pieces; Pen plotter's single lines), traced
  again where they change; images whose shapes or colors you edited ask first.
  The card stays picked as you move between images.
- **Download, at the end of the strip**, gives the card's file for every image
  in one zip, in the strip's order, named after each image: *Download 4 SVGs*
  on Print or web (`logo.png` → `logo.svg`; two with the same name become
  `logo.svg` and `logo-2.svg`), *Download 4 cut files* on Laser cut, a folder of
  layers per image on Cricut and Screen print, and so on, with the card's
  options (kerf, stencil bridges, wrap size, 3D print heights) and the export
  size. The image on screen goes in as it is now. Engrave and Plotter shading
  work from each image itself, so they don't wait for the traces. An image whose
  file couldn't be made is left out, and the strip says which and why.
- **Check this** marks an image whose trace may want a look before you use it:
  a photo traced in Logo, Outline art or Line art (Poster may suit it better), far
  more shapes than its look should make (likely noise), or, on Laser cut and
  Cricut, parts too thin to cut (counted as the files are made, at the card's
  *Thinnest part* width). Marked images still go in the zip; the line at the
  top of the strip names them, and each name opens that image.
- **The tick** on each image leaves it out of the download when you untick it.
  It stays in the set, and Download counts only the ticked ones.
- **All images**, at the strip's right, shows every image large in place of the
  canvas, marked ones first (in the order they had when it opened), each with
  its tick and why it's marked. Click one to open it; **Escape** or **Back to
  this image** returns to the canvas. The drawing's keyboard shortcuts are off
  while it's open.
- **On a phone** the strip is one row of small pictures under the canvas, the
  one on screen outlined and the ones to check marked with a dot; tap one to
  open it. A line over it counts the images to check and any that couldn't be
  traced; their names and reasons are in All images. Its **All** button opens
  All images over the whole screen, two to a row, with each image's tick and
  ×, **Add images** and Download all at the foot, and **Done** to go back.
- **×** on an image (it shows on hover or focus, and always in a phone's All images) takes it out of the set. With
  one image left, the set ends and that image stays on screen.

A set holds up to 100 images. SVG files are left out (they're already vectors:
open one on its own to edit it), and so is anything that isn't an image, with a
line in the strip saying how many. Opening an image from outside the set (a
paste, a sample, Start over) ends the set.

The background traces run on tracing workers of the set's own, one per
processor core less one (up to four, fewer on a phone short of memory), so the
image on screen stays quick. Only those images' pixels are held while they
trace; the rest of the set is its files and their SVGs. The workers are put
away once every image is traced. Everything stays on this device.

The AI steps (*Prepare*: upscaling, background removal) run only on the image
on screen, so a background trace can differ from the one you get once you open
that image. A reload brings back the image on screen, not the rest of the set.
