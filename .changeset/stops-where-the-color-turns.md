---
'inlaytrace': minor
---

A gradient's stops now sit where the color turns instead of being evenly spaced, so a gradient through several colors (an app icon's yellow to red to purple to blue) is matched closely. On our four-stop test tile the traced shade is 0.5 levels off the art, from 2.7, and Poster draws the tile as one gradient where it used to leave it in 25 bands (1,351 nodes down to 46).
