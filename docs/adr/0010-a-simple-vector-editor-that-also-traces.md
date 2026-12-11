---
public: false
---

# 0010: Inlay is a simple vector editor that also traces

- **Status:** Accepted
- **Date:** 2026-12-11
- **PR:** [#412](https://github.com/mtblck/inlaytrace/pull/412)

## Context

[ADR 0005](0005-editor-scope.md) scoped the editor to fixing traces. Within that scope it
grew most of an editor anyway: select, nodes, pen and shapes, eraser and knife,
boolean ops, groups, paint order, mirror, simplify, and SVG import, with export
to SVG, PNG, PDF, EPS and DXF. People who already have an SVG (an icon, a logo they
were sent, a cut file) want to make small changes to it quickly. Today they open it
in Figma, Illustrator or Inkscape, which take an account, an install or time to learn.

The gap is fidelity more than tools. An opened SVG loses its gradients (one color),
its transparency, its text, images and `<use>` references, its filters, its clip
paths and masks, and its `<style>` rules ([Open an SVG](../features/open-an-svg.md)).
That's fine for fixing a trace, but not for "change one color and export": the file
should come back unchanged except for that color.

We considered three options:

- **Staying a trace fixer.** This leaves the users described below to the big tools.
- **Embedding an editor.** ADR 0005 ruled this out: each candidate replaces our
  `Doc`, needs GPL code or a server, or sends the file away.
- **Growing our own.** This keeps the tracer, the `Doc`, local use and the free model.

## Decision

Inlay becomes a simple vector editor that also traces. You can open an image to
trace it, open an SVG to edit it, or start from a blank page to draw. The editor is
simple by default and medium-sized when asked: it offers the tools of a medium-scale
editor, but someone who only recolors and downloads never meets them. It is for three
kinds of user:

- people tweaking a logo or icon they were sent;
- makers with cutting machines;
- developers who recolor, simplify or resize SVGs.

All three want a free, quick turnaround with easy edits and quality output.

## Consequences

- **The line moves.** These are now in scope:
  - a blank page with size presets;
  - an SVG that comes back as it went in;
  - opacity, linear and radial gradients, text, a layers panel, clip paths and masks;
  - placing an image in a drawing and tracing it into the drawing.

  These stay out: several artboards or pages, symbols and components, filters and
  effects, prototyping, plugins, collaboration, accounts and cloud storage. Copy SVG
  still gets you to the tools that do those.
- **Fidelity comes first.** The document keeps whatever it can't edit and writes it
  back untouched, showing it as locked rather than dropping it. A set of real SVGs
  (icon sets, and exports from Figma, Illustrator and Inkscape) is scored the way
  `npm run score` scores the tracer:
  - Does opening a file and exporting it with no edits draw the same pixels?
  - How much of each file can be edited?

  That score decides which elements to support next.
- **Simple by default is a rule for every tool.**
  - The first screen offers three starts: an image, an SVG, or a blank page.
  - Panels for the larger tools stay closed until someone opens them.
  - The two shortest paths are tracing an image and downloading it, and opening an SVG,
    recoloring it and downloading it. A tool that would add a step to either is
    discussed before it's built: what it gives against the step it costs, kept only
    for a real benefit. The end-to-end checks cover both paths, so an added step
    shows up there and can't slip in unnoticed.
- **The copy and buttons change last.** The site and app say "edit any SVG" once the
  fidelity score backs it, not before.
- **What doesn't change.**
  - Tracing and editing run on the device, and Inlay stays free ([ADR 0004](0004-free-with-tips.md)).
  - No GPL code is added, the main app runs no WebAssembly, and paper.js stays
    lazy-loaded.
  - The `inlaytrace` package stays a tracer, so 1.0 is unaffected.
- **We revisit this** if a requested feature needs a server or an account, or if the
  editor's weight slows the trace-and-download path (the bundle and Lighthouse
  checks on each PR show it).
