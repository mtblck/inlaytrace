---
'inlaytrace': patch
---

Neighboring shapes no longer overlap where their fitted edges crossed. Near a junction, or along a thin line, two edges fitted on their own could cross or a corner could spike into the next shape, leaving small slivers of overlap on photos (up to 50 px² in a 640 px trace, 75 px² with `wholeBackground: false`) and on flat art (up to 21 px², as on a broken ring or a thin outline in a JPEG), two shapes covering the same spot. Edges that cross are now fitted again, tighter, just where they cross, and the rest of each edge stays as it was. Traces take a few more nodes (about 1% on PerfectVector's benchmark, 12% on its wordmark) and on photos up to about a tenth more time.
