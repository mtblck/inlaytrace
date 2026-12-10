---
'inlaytrace': patch
---

Small faces in flat illustrations keep their eyes, brows and mouths, especially when the image is enlarged 2× (`scale: 2`, the app's Fine detail). In Logo, Illustration and Outline art, a small mark is no longer dropped just because hair, a brow or the face's outline lies a pixel or two away. An eye that blurs into in-between colors is now judged as one mark, and it is drawn in the dark color it is a blend of instead of a green or orange from elsewhere in the palette. On the app's pumpkin-patch sample, Illustration at 2× now draws 19 of 19 tracked eyes, brows and mouths, where it drew 10 before, for 2% more shapes. On a card of 224 fine features, Logo keeps 189 / 156 / 146 (PNG / JPEG q72 / q45) where it kept 179 / 144 / 139, and Illustration keeps 191 / 156 / 150 where it kept 187 / 148 / 138. Raising `speckle` still clears dust and small faint text, and photos (Poster) trace as before.
