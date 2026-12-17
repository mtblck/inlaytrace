---
'inlaytrace': patch
---

Painted outlines in a cartoon or film poster stay smooth and keep their color. A brush line that swells along its length is a shape again, not a stroke of one width drawn in straight pieces (since 0.20.0); `boostLines` darkens a faint line until it is 30 levels below its sides and no further, so a navy outline no longer turns black where it is thin; and a small dot in a picture enlarged before tracing (`scale`) stays round instead of becoming a diamond. `isPhotograph` joins `inlaytrace/experimental`. A picture where more than a tenth of the line work swells gets no hairline strokes at all, so one outline is no longer half stroke and half shape. And the palette adds the ink of thin drawn lines that no picked color is near (`lineInks`), while there is room under the color cap: dark brown face lines between skin and hair are no longer traced in navy, in the hair's brown, or dropped.
