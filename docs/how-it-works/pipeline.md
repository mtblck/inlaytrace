---
order: 1
---

# The pipeline

What happens between dropping a file and seeing the trace.

## 1. Load

The file is decoded in the page (`apps/app/src/lib/image.ts`), and nothing leaves the
browser. Transparency is kept.

| Format | Where it opens |
| --- | --- |
| PNG, JPG, WebP, GIF, BMP | Every browser. |
| AVIF | Every current browser. |
| TIFF | Every browser: the app reads it itself (`tiff.ts`), the first page of the file. Uncompressed, LZW, ZIP, JPEG, PackBits and fax (scans); gray, palette, RGB and CMYK. Up to 100 megapixels, so that reading one doesn't run the tab out of memory. |
| HEIC (iPhone photos) | Safari only. Elsewhere, save it as a JPG first. |

## 2. Resize for tracing

| Image | What happens | Why |
| --- | --- | --- |
| Long edge under 512 px | Upscaled to 1024 px (at most 8×) with smoothing and a blur of half the scale factor | A 146×156 logo has details 2–3 px wide. Traced as-is, every pixel step became a wobble and the anti-aliasing became an extra gray color. Upscaled and softened, the same logo traces to clean curves. |
| 512 px to 2048 px | Traced at its own size, or up to 2× (at most 3200 px, no blur) with *Trace at 2× for fine detail* (on by default for an image opened from the site in Logo, Line art and Illustration, and for the pumpkin-patch sample) | The 640 px sample already traced accurately. On a painted 820 × 1162 poster, faces' 1 px lines were lost as specks at its own size and kept at 2×, for about 2.5× the time and 3× the file. Across eight images it cost 3–4× the time and 2–3× the file in Logo and Illustration (Poster 3–8×), and paid most in Line art. |
| 2048 px to 3200 px | Downscaled to 2048 px, or enlarged to 3200 px with *Trace at 2× for fine detail* | Keeps traces to seconds; fine detail trades time for thin lines. |
| Long edge over 3200 px | Downscaled to 2048 px, or to 3200 px with *Trace at 2× for fine detail* | Pixel art allows 4096 px. |

The panel says when either happens ("upscaled 6.6× to trace", "traced at
2048 × 1536").

## 3. Trace in a worker

The pixels go to a Web Worker (`apps/app/src/engine/worker.ts`), so a long trace never
freezes the page. The worker runs one function, `runTrace` (`apps/app/src/engine/run.ts`),
which the unit tests also call, so the tests and the app can't drift apart:

- **Centerline** → Inlay's skeleton tracer (`packages/inlay/src/centerline.ts`):
  single strokes down the middle of the ink.
- **Logo, Illustration, Outline art, Line art** → [Inlay](inlay.md), our shared-edge
  tracer, with a palette from [histogram peaks](palettes.md) (or ink/paper for
  line art). Logo, Illustration and Outline art cut their shapes out by default (*Cut out*): a shape
  is written whole under the shapes painted on it (ADR 0009). *Stacked* draws
  each shape whole, with the parts hidden behind another completed.
  With *Remove blur*, `deblur` (`packages/inlay/src/deblur.ts`) first works
  out the flat shapes behind a soft image and redraws it crisp, so its edges'
  ramps don't trace as halos.
  With *Smooth painted shading*, the pixels first go through an edge-preserving
  (bilateral) filter, `smoothShading` in `packages/inlay/src/smooth.ts`, so a
  painted shadow's noise doesn't break it into flecks of two colors; faint
  thin lines (`ridges`, same file) are found first and averaged only along
  themselves, so a JPEG's veins survive it. With
  *Keep painted outlines*, `boostLines` (same file) darkens faint drawn lines
  before that, so they don't label as the colors on either side, and marks
  them so smoothing leaves them be and the sliver clean-up folds a piece of
  a line only into another piece of a line.
- **Pixel art** → Inlay with the image's exact colors, keeping every pixel.
- **Poster** → Inlay with a [quantized palette](palettes.md) and stacked shapes.

For line art with **Light on dark**, the worker inverts the pixels first, since
line art always traces the dark side.

**Only the latest request waits.** Dragging a slider fires many trace requests
a second. `TraceClient` (`apps/app/src/engine/client.ts`) keeps at most one waiting
request per channel and replaces it when a newer one arrives, so the preview is
never more than one trace behind the slider.

## 4. Show it

The SVG is parsed and every `d`, `fill` and `transform` is validated against
what the tracers emit before it becomes markup (see
[Privacy and security](../features/privacy-and-security.md)). The canvas then
draws three layers: the original, the vector exactly as it will export, and an
overlay for selection, nodes and the mirror axis or turn.

## 5. Optimize in the background

300 ms after the last change, the worker runs SVGO (`preset-default`,
multipass, two decimals). The Paths, Nodes and Size figures come from that
optimized file, not the raw trace: before this, the panel showed 41 KB for a
file that downloaded at 31 KB. SVGO is about 200 KB gzipped, so it loads on
first use, not with the page.
