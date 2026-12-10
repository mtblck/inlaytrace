---
'inlaytrace': patch
---

New export `clearCaches()`: tracing remembers the last smoothed image, shade measure and deblurred image between calls (each a copy of the pixels, about 41 MB at 3200 × 3200) so the app can trace the same image again on each slider change. A long-running server can call it to give that memory back between requests. It never changes what a trace returns. Also a little faster and lighter on memory in the places that walked every pixel's neighbors with a new array each time.
