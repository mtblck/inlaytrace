---
public: false
---

# 0019: Several images are a set that goes through the three steps

- **Status:** Accepted
- **Date:** 2026-12-31
- **PR:** [#532](https://github.com/mtblck/inlaytrace/pull/532), [#533](https://github.com/mtblck/inlaytrace/pull/533), [#534](https://github.com/mtblck/inlaytrace/pull/534), #537

## Context

Batch tracing was a dialog (*Trace N images*, PR #218) that opened only when
several files were dropped at once, traced them all with the settings on
screen, and offered a zip with no previews and no way to change one image
(#284). It was written before the app was rebuilt around Image, Look and Make
([0016](0016-three-steps-with-edit-shapes-as-a-toggle.md)), which came from
Matt finding a second flow beside the main one hard to use. On Dec 31 Matt was
shown three mockups and chose to build batch tracing inside the three steps
rather than keep a separate window.

## Decision

Several images open as a **set** (`apps/app/src/state/useImageSet.ts`). The
image on screen is an ordinary image, with the usual session; the rest wait in
a strip under the canvas (`components/layout/SetStrip.tsx`), each traced in the
background in its own guessed look on a `TracePool` of the set's own, one
worker fewer than a batch would take (`state/useSetTraces.ts`,
`engine/batch.ts`). Clicking one keeps the image on screen's settings, edits
and SVG in its item and opens the other with its own (`inSet`, so the step
and the view stay). Opening an image from outside the set asks first, and a
pasted image joins it. Look has **Use this look for all**; the strip has **Add
images**, **×** per image and **Download**, which zips a file per image. The dialog is gone.

The Make card is the set's (`make/setCards.ts`): it stays picked as you move
between images, picking one lays its settings on every image (traced again
where they change; images with shape or color edits ask first), and the
strip's Download zips the card's file for each image (`lib/setFiles.ts`), with
the card's options. Engrave and Plotter shading work from each image itself, so
they don't wait for traces.

A trace that may want a look gets a "Check this" mark (`lib/setCheck.ts`): a
photo in a look made for flat art, far more shapes than its look should make,
or (found as a cut card's files are made) parts too thin to cut. Marked images
still go in the zip, and the line at the top of the strip names them (on a phone it
counts them, and All images names them), so nothing is
dropped behind your back. Each image has a tick; unticked, it stays in the set
but out of the zip. **All images** shows the whole set large in the canvas's
place, marked ones first.

## Consequences

- One flow: a set uses the same panels, tools and downloads as one image.
- Each image starts with its own guess, so a mixed set no longer gets one
  preset for everything; one click makes them the same.
- Only the image on screen is kept on this device across a reload; keeping the
  whole set is later work.
- On a phone the strip is a row of small pictures, and All images, over the
  whole screen, holds the ticks, taking images out, Add images and Download all.
