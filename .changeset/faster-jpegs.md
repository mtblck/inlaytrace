---
'inlaytrace': patch
---

JPEGs trace in 40 to 50% less time, with the same SVGs byte for byte. The clean-up passes added in 0.20.0 found an image's regions again and again, and the hairline search measured every line twice; the regions are now kept until a pass changes them, and a line is measured again only where another crosses it.
