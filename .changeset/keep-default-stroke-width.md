---
'inlaytrace': patch
---

`--optimize` keeps attributes at their default value, so a 1 px stroke keeps its `stroke-width="1"`. Without it, some cutting software (Leonardo for Siser) drew those lines as outlines.
