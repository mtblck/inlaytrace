---
order: 30
---

# What we do differently

How Inlay compares with the image-to-SVG tools people already use, and
where it deliberately goes its own way. Competitor details were checked on
2026-12-31 from each tool's own site (Illustrator, Inkscape and SVGcode on
2026-10-17), or come from the [research](research.md); some may have changed
since.

## The field

| Tool | Where it runs | Cost to download | Account | Tracing | Editing |
| --- | --- | --- | --- | --- | --- |
| **Inlay** | Your browser; nothing uploaded | Free, no limit, no ads | None | Inlay, our shared-edge tracer, for everything from logos and pixel art to photos, plus centerline strokes | Colors (replace, merge, remove), background, select/move/scale shapes, nodes and handles, pen, shapes, combine, gradients, layers, mirror and turn (detected), undo |
| **Vectorizer.ai** | Their servers (kept 24 h) | $9.99 a month; free preview | To subscribe | Proprietary; symmetry and shape fitting | "Refine result": palette, recolor/merge/remove regions, toggle symmetries, fit shapes, sharpen/round corners. No node editing |
| **Vector Magic** | Their servers, or a desktop app | $9.95 a month; desktop $295 once | To subscribe | Proprietary | Edits the color regions before re-vectorizing |
| **vectorai.cc** | Their servers (deleted after 30 days) | $6.99 a month for 100; $1.29 once for 5 | None to try; not stated to buy | Proprietary | None listed |
| **VKTR** (vktrstudio.com) | Says it runs in your browser; doesn't say whether the image is uploaded | 1 a day with a free account; $0.99 for 2; $8.99 a month or $69.99 a year | For the free download | Proprietary | Editable layers; tools not listed |
| **Illustrator Image Trace** | Desktop | Subscription | Adobe account | Proprietary; presets, color/path/corner/noise controls | Full editor after *Expand* |
| **Inkscape Trace Bitmap** | Desktop | Free (GPL) | None | Potrace; colors as stacked scans | Full editor |
| **SVGcode** | Browser, offline PWA | Free | None | Potrace per posterized color | None (hands off to other editors) |
| **VTracer** | Browser demo, desktop app, command line or library | Free (MIT) | None | VTracer 1.0 | None; its desktop app compares and inspects the result |

None of these sites showed ads when checked, so ads aren't a column; Inlay
has none either ([ADR 0004](adr/0004-free-with-tips.md)).

## What's different here

**A close match with few nodes.** Straight edges are single lines, corners are
single sharp points measured from their two sides, round ends stay round, and
circles are four curves. So the file is both closer to the art and easier to
edit: on our sample badge, 0.47% of pixels wrong with 135 nodes. VTracer 1.0
gets 0.94% with 269 when its curves are simplified, and 0.58% with 2,415 at the
closest of 80 settings we tried.
→ [Curve fitting](how-it-works/curve-fitting.md)

**Free, private and editable together.** The hosted tools that let you refine a
trace charge for downloads or ration them behind an account, and most upload
your image; the free tracers trace but don't edit;
the desktop editors can do anything but are a separate install and a general
drawing program. Here the image never leaves your device, and you can fix the
result: nodes, curves, colors, background, mirror, with undo.

**Colors that are actually in the image.** The palette comes from histogram
peaks rather than a quantizer's averages, which drift (a gold sun came out
peach).
→ [Palettes](how-it-works/palettes.md)

**You can see the error.** A Difference view lights up every pixel where the SVG
and the original disagree, and the stats show the optimized file's real size.
We found no other tool here that maps its own error.

**No gaps between shapes.** Inlay traces each boundary once and both neighbors
use it, so layers register exactly for print and vinyl. That is no longer
unusual: VTracer 1.0's cut-out mode shares its boundaries too. A shape painted
on another is written whole beneath it, so a thin line doesn't show the color
under its host along both edges.
→ [Inlay](how-it-works/inlay.md)

**Measured, not tuned by eye.** Every tracer change is scored against clean art
at 4× (`npm run score`), and the numbers are written down.
→ [Measuring quality](how-it-works/measuring-quality.md)

## What others do that we don't

Everything this comparison found missing (symmetry, shape fitting, centerline
tracing, DXF, offline install) has shipped; see the [roadmap](roadmap.md).

Not yet: a full drawing program (Illustrator, Inkscape: text layout, artboards,
effects). Inlay's Edit mode fixes a trace, with a pen, shapes, text (on a path too), booleans,
clip masks, a pencil, a smoothing brush, lines of varying width, eraser, scissors, knife, gradients and a Layers
panel, and text found in an
image can be set in a font; more editing tools are a possible next step on the [roadmap](roadmap.md).
Until then, export the SVG to one of those.
