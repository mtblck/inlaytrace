---
order: 40
---

# Roadmap

Suggested improvements, drawn from the [comparison with other tools](how-it-differs.md),
the [research](research.md) and testing. Ordered by how much each would help
against how much it costs. Every item has a ticket on the board once work on it starts.

## Done: make the editor feel like an editor

The tracer was ahead of the field and the editor was the gap. These shipped
together; see [Editing shapes](features/editing-shapes.md) and
[Keyboard shortcuts](features/keyboard-shortcuts.md).

| Item | What shipped | Ticket |
| --- | --- | --- |
| **Scale and move shapes** | A Select tool with a bounding box: drag to move (⇧ one axis), square handles to scale (⇧ in proportion, ⌥ from the center), typed X/Y/W/H, arrow nudges. | [#21](https://github.com/mtblck/inlaytrace/issues/21) |
| **Drag to select** | A marquee for the shapes it touches (⌘ for only those wholly inside) and, with Direct select, nodes. ⇧ adds, ⌥ removes; ⇧-click toggles; several nodes drag together. | [#22](https://github.com/mtblck/inlaytrace/issues/22) |
| **Lasso tools** | Lasso (Q) picks every shape with a node inside a freehand loop, each on its own rather than its whole group; Node lasso (⇧Q) picks nodes of one shape. They share Select's slot in the rail with Direct select: hold it to pick. | |
| **Pencil** | N: draw freehand, with a smoothness setting; drawn along the selected path it redraws that stretch or carries a line on, as in Illustrator. | |
| **Smooth** | Drag along a wobbly outline and that stretch is evened out, with the neighbor that shares it; in the Pencil's slot, or ⌥ with the Pencil. | |
| **Width** | ⇧W: drag out from a line to make it wider there, on both sides or one, as in Illustrator; width points slide and take numbers ([ADR 0021](adr/0021-a-line-of-varying-width-is-a-filled-shape.md)). | |
| **Type on a path** | In the Text tool's slot: click a line or a shape's edge and the words follow a copy of it, staying text you can retype, slide and flip ([ADR 0022](adr/0022-words-on-a-path-follow-a-copy-of-it.md)). | |
| **Transform again** | ⌘D repeats the last move, scale, turn, flip or copy on the selection, as in Illustrator. | |
| **Scissors** | C, in the Eraser's slot: a click cuts a line there, at a node or between two; two clicks on a filled shape's outline part it straight across. | |
| **Magic wand** | Y, in the same slot: a click picks every shape in a similar color, with a tolerance, as in Illustrator. | |
| **Smooth nodes** | Dragging one handle of a smooth node swings its partner round to stay in line. ⌥ (or ⌘ on a Mac) breaks the pair; corners stay independent. | [#23](https://github.com/mtblck/inlaytrace/issues/23) |
| **Shortcuts and a shortcuts panel** | V, A, M for tools, arrows to nudge, ⌘A, and a panel on `?`. | [#24](https://github.com/mtblck/inlaytrace/issues/24) |
| **Fix the Smoothing "Off" label** | Flat-art presets show the tolerance (±0.25 px at the bottom). Since Poster moved to Inlay (#53) it shows one too. | [#26](https://github.com/mtblck/inlaytrace/issues/26) |

## Done: close the gaps with the paid tools

See [Editing shapes](features/editing-shapes.md), [Colors and background](features/colours-and-background.md) and [Export](features/export.md).

| Item | What shipped | Ticket |
| --- | --- | --- |
| **Add node, convert node** | Click the outline with the Pen or *Add node*, or double-click it with Direct select, to add a node (the curve is split exactly); click a node with the Pen or *Delete node* to remove it; *Smooth* and *Sharpen* on the selected nodes. | [#27](https://github.com/mtblck/inlaytrace/issues/27) |
| **Merge colors** | *Merge* on a color re-traces with one fewer, so the edge between them goes; *Unmerge* takes it back. Logo and Illustration. | [#28](https://github.com/mtblck/inlaytrace/issues/28) |
| **Eyedropper** | A pipette on every color and the background picks from the original image; *Pick from screen* in Chrome and Edge. | [#29](https://github.com/mtblck/inlaytrace/issues/29) |
| **Corner sharpen and round** | *Sharpen* drops a node's handles; *Round corner* replaces a corner with an arc of a chosen radius. | [#30](https://github.com/mtblck/inlaytrace/issues/30) |
| **Simplify selection** | Re-fits the selected shapes with the tracer's own fitter at a chosen tolerance, showing the node count first, and never collapses a thin shape. | [#31](https://github.com/mtblck/inlaytrace/issues/31) |
| **Rotate** | A handle above the box (⇧ snaps to 15°), quarter turns, or a typed angle. | [#32](https://github.com/mtblck/inlaytrace/issues/32) |
| **Export size and PNG** | Width and height in px, mm, in or pt for every export; PNG at 1–4× or 72–600 dpi. | [#33](https://github.com/mtblck/inlaytrace/issues/33) |
| **PDF and EPS export** | Built in the browser as real vector paths, one page at the export size. | [#34](https://github.com/mtblck/inlaytrace/issues/34) |
| **Session save** | Image, settings and edits kept in this browser's IndexedDB; *Start over* clears them. | [#35](https://github.com/mtblck/inlaytrace/issues/35) |

## Done: bigger bets

| Item | What shipped | Ticket |
| --- | --- | --- |
| **Offline install** | A manifest and a service worker: installable, and offline after one visit; the AI models cached on first use. See [Install and offline](features/install-and-offline.md). | [#45](https://github.com/mtblck/inlaytrace/issues/45) |
| **Several images** | Drop or choose several images, and they open as a set in the same three steps: a strip under the canvas, each image traced in the background in its own look, the Make card picked for all of them, and one zip of their files. See [Several images](features/batch.md). | [#44](https://github.com/mtblck/inlaytrace/issues/44) |
| **SVG import** | Drop an .svg and its shapes open in the editor (groups, transforms, arcs, even-odd fills and gradients handled); text and the like are listed, not dropped silently. See [Open an SVG](features/open-an-svg.md). | [#43](https://github.com/mtblck/inlaytrace/issues/43) |
| **Groups and layer order** | Group and ungroup (a group selects as one and exports as a `<g>`), and forward, backward, to front and to back, with shortcuts. See [Editing shapes](features/editing-shapes.md#groups-and-paint-order). | [#41](https://github.com/mtblck/inlaytrace/issues/41) |
| **Background removal and upscaling** | *Prepare*: U²-Net (Apache 2.0) removes the background, Real-ESRGAN (BSD 3-Clause) upscales small images 4×, both in the browser with ONNX Runtime (MIT), the models from this site on first use. Only that worker may run WebAssembly. See [Presets and settings](features/presets-and-settings.md#prepare). | [#39](https://github.com/mtblck/inlaytrace/issues/39) |
| **Target file size** | *Target size* under the settings: type a size and the app searches the settings (smoothing, specks, colors), taking the cheapest step in accuracy each time, then shows what it chose before applying it. See [Presets and settings](features/presets-and-settings.md#target-size). | [#40](https://github.com/mtblck/inlaytrace/issues/40) |
| **Centerline tracing** | A *Centerline* preset: single strokes down the middle of the ink (a skeleton, pruned and joined through crossings, fitted like outlines), with the width measured or set. On a pen drawing, 6 strokes for the 6 drawn, width within 1%. Our own code; AutoTrace is GPL. See [Presets and settings](features/presets-and-settings.md). | [#38](https://github.com/mtblck/inlaytrace/issues/38) |
| **Shape fitting** | *Exact shapes* (on for Logo, Illustration and Line art) draws an outline that is a circle, ellipse, (rounded) rectangle, regular polygon or regular star (3 to 8 points) as that shape exactly; on the sample badge, 0.70% → 0.54% wrong pixels. See [Presets and settings](features/presets-and-settings.md). | [#37](https://github.com/mtblck/inlaytrace/issues/37) |
| **Symmetry detection** | The Mirror tool opens set up for the mirror axis or turn the image has (95%+ match), and gains *Turn*: keep one slice and repeat it around a center. See [Mirror](features/mirror.md). | [#36](https://github.com/mtblck/inlaytrace/issues/36) |
| **DXF export** | *DXF* in the Export dialog: R12, one layer per color, outlines as closed polylines and strokes as open ones, curves as true arcs within 0.05 px, at the export size and unit. See [Export](features/export.md#size-and-other-formats). | [#42](https://github.com/mtblck/inlaytrace/issues/42) |
| **Laser cut file** | *Laser cut* in the Export dialog, as SVG or DXF: outlines only, red cut and blue score hairlines, each shared edge once, or with a kerf each piece grown by half of it so inlay pieces fit. See [Export](features/export.md#size-and-other-formats). | |
| **Cutting checks and stencils** | *Too thin to cut* circles parts a blade or laser can't cut, and the *Stencil* card bridges the middles of letters like O and A so they stay in the sheet. See [The workspace](features/workspace.md). | |
| **Trace to your own colors** | *Use my colors* (Logo, Illustration, Outline art, Poster): paste hex codes or pick them from the image, and every shape is traced in one of them. Kept across presets and images. See [Presets and settings](features/presets-and-settings.md#settings). | [#191](https://github.com/mtblck/inlaytrace/issues/191) |
| **Swatch export** | *Swatches* in the Export dialog: the colors as drawn as `.ase`, `.gpl` or CSS custom properties. See [Export](features/export.md#size-and-other-formats). | [#192](https://github.com/mtblck/inlaytrace/issues/192) |
| **Edit mode** | A mode for fixing a trace, beside Trace and Clean up: a tool rail with select, nodes, pen and shapes, eraser and knife, boolean ops (Unite, Subtract, Intersect, Divide) and a shapes panel. Scoped by [ADR 0005](adr/0005-editor-scope.md). See [Editing shapes](features/editing-shapes.md). | [#197](https://github.com/mtblck/inlaytrace/issues/197) |
| **Clean up mode** | Fix the image before tracing: crop, straighten, rotate, flip, brush, eraser, levels and threshold, as an op list replayed on the original, and the cleaned PNG. Phase 2 (#204, #205, #206, #208) waits in the backlog until Phase 1 has been used. See [Clean up](features/clean-up.md). | [#214](https://github.com/mtblck/inlaytrace/issues/214) |

## Next: bigger bets

| Item | Why | Ticket |
| --- | --- | --- |
| **HD mode** (shelved) | A paid, opt-in server-side trace, clearly marked as leaving the device. Built as a beta, then taken out of the app in November 2026 so Inlay stays free ([ADR 0004](adr/0004-free-with-tips.md)); the server code is dormant. [Plan](hd-mode.md). | [#46](https://github.com/mtblck/inlaytrace/issues/46) |
| **A simple vector editor that also traces** (after 1.0) | Open an image to trace it, an SVG to edit it, or a blank page to draw, for people tweaking a logo or icon, makers with cutting machines, and developers. Simple by default, with a medium-scale editor's tools when asked ([ADR 0010](adr/0010-a-simple-vector-editor-that-also-traces.md)). Opacity, gradients, layers, the pen, shapes, text and clip masks have shipped ([Editing shapes](features/editing-shapes.md)). Still to come, in order: a fidelity score over real SVGs; a document that keeps what it can't edit; a gap audit against those users' tasks; then a blank page and tracing into a drawing; the copy and buttons last. | None yet |

## Not planned

- **Uploading images by default.** Local is the point; HD mode would be opt-in.
- **GPL/AGPL code** (Potrace, AutoTrace, `@imgly/*`). The repo is MIT.
