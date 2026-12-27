---
order: 10
---

# How it works

From a dropped file to an SVG you can edit, in five steps. Each child page goes
into one part in depth.

1. **Load and prepare** the image: decode it, downscale big ones, upscale small
   ones. → [The pipeline](how-it-works/pipeline.md)
2. **Find the colors.** Flat art's real colors are sharp peaks in its
   histogram; those become the palette. → [Palettes](how-it-works/palettes.md)
3. **Trace.** Every preset uses **Inlay**, our own shared-edge tracer, which
   traces every boundary between two colors once, so the pieces fit together
   like inlaid wood, and writes a shape whole under the shapes painted on it,
   so no seam shows through. → [Inlay](how-it-works/inlay.md)
4. **Fit curves.** Each boundary becomes the fewest straight lines and curves
   that follow it, with sharp corners kept sharp; Pixel art keeps its exact
   pixel staircase instead. → [Curve fitting](how-it-works/curve-fitting.md)
5. **Optimize** with SVGO in the background, so the numbers shown are the
   numbers you download.

Throughout, quality is measured rather than judged by eye.
→ [Measuring quality](how-it-works/measuring-quality.md)

## Why classical tracing, not AI

The research before any code was written ([Research](research.md)) found that
no downloadable model beats a good classical tracer at the tracing itself. The
learned models (StarVector, OmniSVG) need a 16 GB GPU and 10–80 seconds per
image, and on illustrations they lost to VTracer outright. AI earns its place
*around* the tracer, and that is where Inlay uses it: optional models that run
in the browser remove a background, upscale a small logo and read text so it can
be set in a font. The tracer itself has no AI in it.
