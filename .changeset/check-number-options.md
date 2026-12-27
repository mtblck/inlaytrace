---
'inlaytrace': patch
---

`trace()` and the command line throw a clear error for a number option that can't mean anything, such as `colors: 0`, a `threshold` of `"128"` or a `tolerance` of 0, instead of tracing an empty drawing and reporting success. On the command line, `--report` is now written when a single image fails too, and its folder is made if it isn't there.
