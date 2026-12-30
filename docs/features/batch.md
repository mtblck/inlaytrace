---
order: 7.5
---

# Batch

Drop several images at once, or choose several, and *Trace N images* opens:

1. It lists the images. **Trace all** traces each with the preset and settings
   you have now (whatever the Look step shows), optimizes it as a download
   would be, and shows its size as it goes.
2. **Download zip** gives one SVG per image, named after it (`logo.png` →
   `logo.svg`; two files with the same name become `logo.svg` and
   `logo-2.svg`).

The image on screen isn't touched: the batch has tracing workers of its own,
one per processor core less one (up to four, fewer on a phone short of
memory), and traces that many images at
once, so it holds only that many images' pixels at a time. On a four-core
laptop a batch takes about half the time it did one image after another. The
zip lists the SVGs in the order you chose the images, whatever order they
finish in. The dialog stays open while it
runs (closing it stops the batch), and **Stop** ends it early. SVG files in the batch are skipped (they're
already vectors; open one on its own to edit it), and an image that fails is
marked with the reason, without stopping the rest.

The AI steps (*Prepare*) and edits aren't applied in a batch: it's the trace
settings only.
