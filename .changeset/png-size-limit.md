---
'inlaytrace': patch
---

The command line reads a PNG only to the size its header gives (one with more data than that goes to sharp, where it's installed), and says so plainly for a PNG over 100 megapixels instead of trying to read it.
