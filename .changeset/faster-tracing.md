---
'inlaytrace': patch
---

Tracing is faster, with the same output: about a quarter less time on typical images, and up to twice as fast on some. Color conversion no longer allocates per pixel, region finding skips a second pass, spur cleanup skips pixels that can't change, and distances use a copy of `Math.hypot` that gives the same bits without the built-in's slow call path. Every preset's SVG is byte-for-byte what it was.
