---
'inlaytrace': patch
---

Traces of large photos use less memory. Finding soft shading kept every pixel of every shade it tried as a list of numbers; they are now one typed array, and a band left out of a shade is dropped in place. Peak memory tracing a 3200 × 2133 photo in Node went from 790–910 MB to 420–540 MB with Poster, and from 1.0–1.4 GB to 610–650 MB with Illustration. The smoothing and deblurring remembered for the next trace of the same image are let go when another image is traced, before it is worked on, rather than kept alongside it. Pixel art writes each shape's path as it builds it. The SVG is byte for byte what it was.
