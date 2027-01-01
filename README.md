<h1 align="center">
  <a href="https://inlaytrace.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="brand/logo-horizontal-dark.svg">
      <img alt="Inlay" src="brand/logo-horizontal.svg" height="64">
    </picture>
  </a>
</h1>

<p align="center">
  Trace images into SVG shapes that fit together exactly. A browser app and a TypeScript package.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/inlaytrace"><img src="https://img.shields.io/npm/v/inlaytrace" alt="npm version"></a>
  <a href="https://github.com/mtblck/inlaytrace/actions/workflows/ci.yml"><img src="https://github.com/mtblck/inlaytrace/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/mtblck/inlaytrace" alt="License: MIT"></a>
  <a href="https://www.npmjs.com/package/inlaytrace"><img src="https://img.shields.io/node/v/inlaytrace" alt="Node version support"></a>
</p>

<p align="center">
  <a href="https://inlaytrace.com/app/"><strong>Open the app</strong></a> ·
  <a href="https://inlaytrace.com/docs/">Docs</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="docs/roadmap.md">Roadmap</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/app-dark.png">
    <img alt="The Inlay app with a blue jay illustration split down the middle: the original image on the left, the traced SVG on the right, and the Logo preset selected in the side panel" src=".github/assets/app-light.png" width="800">
  </picture>
</p>
<p align="center"><sub>The app's Blue jay sample on the Logo preset: original on the left, SVG on the right (83 paths, 572 nodes, 22 KB).</sub></p>

Inlay turns logos, illustrations, line art, pixel art and photos into SVG. Every
edge between two colors is traced once and shared by both shapes, so they fit
together exactly, like inlaid wood: no gaps, no slivers when you recolor, cut
or print one color at a time. A shape painted on another (a vein on a leaf, a
logo on its background) is written whole underneath it, so no seam shows
through; *Tiled* in the app, or `shapes: 'tiled'`, cuts every piece out
instead, with no overlaps.

<p align="center">
  <img src=".github/readme/shared-edges.gif" alt="Recoloring the traced Blue jay's navy and two blues to yellow, green and orange, then back: each recolored shape still meets its neighbors with no gap or sliver showing between them" width="720">
</p>

- **Shared edges.** Each color boundary is fitted once and used by both
  neighbors; shapes are side by side or one on another, never partly
  overlapping ([how it works](docs/how-it-works/inlay.md)). Low-poly, which
  draws triangles rather than traced edges, is the exception: its triangles
  overlap by 0.3 px so no seam shows.
- **Eight presets**: Logo, Illustration, Outline art, Line art, Centerline,
  Poster, Pixel art and Low-poly ([presets](packages/inlay/README.md#presets)).
- **Exports** SVG, PDF, EPS, DXF and PNG from the app, plus stickers with a cut line.
- **Private by design.** The app traces in your browser; images are never
  uploaded ([privacy](https://inlaytrace.com/privacy)).
- **No dependencies, no WebAssembly** in the package: browsers, Web Workers and Node 22+.

## Quick start

**In the browser:** [open the app](https://inlaytrace.com/app/), drop in an
image or pick a sample, and download the SVG. It works in three steps (Image,
Look, Make), starts on its best guess, and shows a short tip at each step the
first time.

<p align="center">
  <img src=".github/readme/compare.gif" alt="Dragging the split handle across the traced Blue jay sample: the original image on the left side of the handle and the SVG on the right line up" width="640">
</p>

**From the command line** (Node 22+; PNG and JPEG out of the box, other formats with
[`sharp`](https://sharp.pixelplumbing.com/) installed beside it):

```bash
npx inlaytrace logo.png -o logo.svg
npx inlaytrace images/ -o svgs/ --preset auto   # a whole folder, a preset picked per image
```

[Command line](https://inlaytrace.com/docs/package/command-line/) has the
options, batches, warnings and exit codes.

**In code:**

```bash
npm install inlaytrace
```

```ts
import { trace, toSvg } from 'inlaytrace'

// Anything shaped like ImageData: { data: RGBA bytes, width, height }
const image = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
const result = trace(image, { preset: 'logo' })

result.paths // [{ d: 'M…Z', fill: '#rrggbb' }, …], one per shape
toSvg(result) // '<svg …>…</svg>'
```

Next: [Getting started](docs/package/getting-started.md) ·
[Options](docs/package/options.md) · [API reference](docs/package/api.md)

## How it compares

On the app's sample badge, traced from a 640 px JPEG and rendered back at 4×
against the clean art ([how this is measured](docs/how-it-works/measuring-quality.md)):

| | Inlay | VTracer 1.0, simplified | VTracer 1.0, closest of 80 settings |
| --- | --- | --- | --- |
| Pixels wrong | **0.47%** | 0.94% | 0.58% |
| Nodes | **135** | 269 | 2,415 |

Every figure is re-measured by `npm run site:assets`.

[VTracer](https://github.com/visioncortex/vtracer) is an excellent general
tracer, and the app used it until Inlay overtook it, for photos last (on three
photos: a 38% lower mean error, 52% fewer shapes, a 10% smaller file).
[Compared with other tools](docs/how-it-differs.md) covers Vectorizer.ai,
Vector Magic, vectorai.cc, VKTR, Illustrator, Inkscape and SVGcode.

## Status

The app is free and live at [inlaytrace.com/app](https://inlaytrace.com/app/).
The package is stable since 1.0: its API holds until 2.0, and the
[versioning policy](docs/package.md#versions) says what a minor or patch
version may change. The [changelog](CHANGELOG.md) lists every release. Releases are
published from this repo's release workflow with npm provenance.

## Docs

- [What Inlay is](docs/overview.md)
- [How it works](docs/how-it-works.md): palettes, shared-edge tracing, curve
  fitting, measuring quality
- [The app](docs/features.md): every feature and how it works
- [Design notes](docs/design-notes.md): why things are the way they are, with
  the measurements
- [Research](docs/research.md)

## This repo

| Path | What |
| --- | --- |
| `packages/inlay` | The tracer, `inlaytrace` |
| `apps/app` | The app (React, Vite) |
| `apps/site` | The landing page and docs site (Astro, Starlight); the docs come from `docs/` |
| `docs` | The docs, as Markdown |
| `scripts` | Browser checks, quality scoring, hosting checks |

## Contributing

Bug reports with the image that traced badly help most.

```bash
git clone https://github.com/mtblck/inlaytrace
cd inlaytrace
npm install
npm run dev     # the app: http://localhost:5173/app/
npm test
```

[CONTRIBUTING](CONTRIBUTING.md) has the rest: every command, how changes are
checked, and what to include in a bug report. Report security issues privately:
see [SECURITY](SECURITY.md).

## Support

Inlay is free. If it has saved you time, you can [buy it a coffee on Ko-fi](https://ko-fi.com/mtblck).

## License

MIT. SVGO, fflate and paper.js are MIT. VTracer (MIT OR Apache-2.0) is only a
benchmark in the scoring scripts, not part of the app or the package. Potrace
(GPL) and the `@imgly` packages (AGPL) are deliberately not used.

The code is MIT. The Inlay name and logos, and everything in `brand/` (and its
copies in `apps/app/public/`, `apps/site/public/` and the site and app headers),
are not; see [`brand/LICENSE`](brand/LICENSE) and [`brand/TRADEMARKS.md`](brand/TRADEMARKS.md).
