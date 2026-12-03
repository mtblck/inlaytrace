---
"inlaytrace": minor
---

New `sticker(result, options)` and `stickerSvg(result, options)`: a solid backing behind a trace, so it prints and cuts as one sticker. The backing follows the art's outline grown by a margin (holes filled, tight inside corners rounded off so a blade can follow them, then traced into one smooth path), or is the smallest circle, upright oval, square or rectangle round it, with rounded corners if asked. Options give the margin, colour and corners, and a cut line with bleed: the backing reaches past the cut so a cut that lands a little off never shows a sliver of the background. A background shape is left out, and a sheet of objects gets a backing each.
