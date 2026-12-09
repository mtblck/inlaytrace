---
'inlaytrace': minor
---

Points where three or more colors meet are now placed between pixels, where the edges that meet there cross. They used to sit on a pixel corner, which left a small kink at the end of every shared edge. On PerfectVector's public benchmark the share of matching pixels goes from 98.40% to 98.44%. Photos (Poster) and line art trace as before.
