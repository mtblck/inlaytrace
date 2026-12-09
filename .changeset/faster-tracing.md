---
'inlaytrace': patch
---

Tracing is faster, with the same output: about 15% less time across the benchmark images, and up to 1.7x faster on some. Color conversion no longer allocates per pixel, region finding skips a second pass, spur cleanup skips pixels that can't change, and distances use a copy of `Math.hypot` that gives the same bits without the built-in's slow call path. Every preset's SVG is byte-for-byte what it was.
