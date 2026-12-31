---
order: 1
---

# Inlay

A browser tool that turns a PNG, JPG, WebP, GIF, BMP or TIFF (and AVIF or HEIC
where the browser reads them) into a clean, editable SVG, and opens SVGs to edit; and
the tracer behind it, published as the `inlaytrace` package. It runs entirely
on your device: the image is never uploaded, and tracing happens in a Web
Worker so the page stays responsive.

**Live:** [inlaytrace.com](https://inlaytrace.com) (the app is at [inlaytrace.com/app](https://inlaytrace.com/app/))
<!-- site:hide -->
· **Code:** `mtblck/inlaytrace` · **Plan:**
[Going public](launch-plan.md)
<!-- /site:hide -->

## What it does

1. **Trace.** Pick what the image is (Logo, Illustration, Outline art, Line art, Centerline, Poster,
   Pixel art, Low-poly). Each preset routes to the tracer and settings that suit it.
2. **Check.** Compare the SVG against the original with a split slider, a
   difference blend that lights up wherever they disagree, or the SVG on its
   own with path and node overlays. Zoom with a slider or a trackpad pinch.
3. **Edit.** Replace or remove colors, add a background, select shapes to move
   and scale them, drag nodes and bend curves, delete nodes or shapes, and
   mirror or turn the drawing to make it exactly symmetrical. Every edit is undoable, and `?` lists the
   keyboard shortcuts.
4. **Export.** One optimized SVG, a copy to the clipboard, a zip with one SVG
   per color for screen printing and vinyl cutting, or PNG, PDF, EPS and DXF.

## Principles

- **Private by construction.** No server step, no cookies for visitors, a strict content
  security policy. See [Privacy and security](features/privacy-and-security.md).
- **Measure, don't eyeball.** Every tracer change is scored by rendering the
  SVG back and comparing it with the clean source art (`npm run score`). The
  numbers in these docs come from that.
- **Show the error.** A converter that looks right at a glance can still be
  quietly wrong. The difference view and overlays make every mistake visible.
- **Shapes a designer would draw.** Straight edges as single lines, corners as
  single sharp points, circles as four curves, and neighboring shapes that
  share their edges exactly.

## The docs

- [How it works](how-it-works.md): the path from pixels to paths, the
  Inlay, curve fitting and how quality is measured.
- [Features](features.md): every feature, how to use it and how it works.
- [What we do differently](how-it-differs.md): how this compares with other
  image-to-SVG tools.
- [Roadmap](roadmap.md): suggested improvements, in priority order.
- [Changelog](../CHANGELOG.md): what changed in each release of the package.
- [Research](research.md): the survey of tracers, AI models and hosted APIs
  done before any code was written.
- [Contributing](https://github.com/mtblck/inlaytrace/blob/main/CONTRIBUTING.md):
  setting up the repo, and where each part of the code lives.
