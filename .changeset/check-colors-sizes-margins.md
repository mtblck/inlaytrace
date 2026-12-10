---
'inlaytrace': minor
---

Bad input now throws a clear error instead of tracing something wrong. A `palette` or `merge` color that isn't hex (`'red'`, `'rgb(…)'`, `'#ffff'`) used to turn into NaN deep in the trace, and now throws "Not a color" with the form to use; the short form `'#fff'` is read as `'#ffffff'`, and upper case is fine. A `width` or `height` that isn't a whole number of at least 1 (`2.5`, `0`, `NaN`) is refused, in the deprecated `trace(rgba, width, height, options)` form too, which now checks the size and colors the way the image form does. A `scale` that isn't a number above 0 (`NaN`, `0`) is refused too; `NaN` used to switch the clean-up off. `sticker` and `stickerSvg` throw when `margin`, `roundOff`, `corners`, `bleed` or `cutOffset` is `NaN` or infinite. Traces of valid input come out as before.
