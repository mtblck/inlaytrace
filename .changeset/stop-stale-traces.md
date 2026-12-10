---
'inlaytrace': patch
---

`traceAsync` now pauses inside its long stages, not only between them, so an abort lands within a few tens of milliseconds instead of after the stage under way: finding regions alone took 6 to 14 seconds on a 3200 px photo, with no pause in it. On a 3200 × 2133 photo, aborts at points spread through Poster, Illustration and Pixel traces stopped them in 10 to 13 ms as a rule (median), and 216 ms at the most. Its pauses hand the thread back with `setImmediate`, or a message to itself in browsers, rather than `setTimeout`, which browsers slow to 4 ms after a few calls. New export `detectSymmetryAsync(rgba, width, height, { signal, …options })`: `detectSymmetry` with the same pauses and abort signal, since it takes seconds on a large image. The answers are byte for byte what they were.
