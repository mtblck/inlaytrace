---
'inlaytrace': minor
---

A glow or other round fade that has no edge of its own is drawn as a gradient. A fade into a flat color was joined to the whole flat area it fades into, which no gradient can draw, so it stayed in bands. What no gradient drew is now tried again without the flat areas. On our lamp's glow, wrong pixels drop from 8.1% to 4.6% in Logo and from 5.1% to 2.2% in Illustration. Oval fades such as a shadow under an object still come out as bands.
