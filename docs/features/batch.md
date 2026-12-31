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
- **Download N SVGs (.zip)**, at the end of the strip, gives one SVG per image,
  in the strip's order, named after each (`logo.png` → `logo.svg`; two with the
  same name become `logo.svg` and `logo-2.svg`). The image on screen goes in as
  it is now. An image that couldn't be traced is left out, and the strip says so.
- **×** on an image (it shows on hover or focus) takes it out of the set. With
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
