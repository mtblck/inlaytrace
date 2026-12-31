---
public: false
---

# 0016: Three steps, Image, Look and Make, with Edit shapes as a toggle

- **Status:** Accepted
- **Date:** 2026-12-30
- **PR:** [#514](https://github.com/mtblck/inlaytrace/pull/514)

## Context

The studio of [0011](0011-a-studio-shell-with-sticker-and-cut-as-a-mode.md) put
about 30 controls in 8 places, with equal weight: Mode and View dropdowns,
rulers, Undo and Redo in the header; a context bar under it; a tool rail in
every mode; an icon strip that opened the panel; the status strip. Nothing
showed what to do first or next, and the guide (a separate window) was the only
place that did. Matt found the app hard to use after several rounds and asked
for a fresh look, open to a redesign. Of three directions drawn on Dec 30
(tidy the studio, three steps, a quick screen plus the studio) he chose the
three steps.

## Decision

On a wide screen with an image open, the header's middle holds three steps:
**Image** (Clean up), **Look** (Trace) and **Make** (the sticker and the file
types, where the machine cards of a later PR go). Editing the shapes is a
toggle over Look or Make, **Edit shapes**, which brings its named tool rail and
ends with **Done editing**, back to the step it came from. The views, the
rulers, Undo and Redo float over the canvas. The panel is always open beside
the canvas, with the step's title at its top and the way back and on at its
foot. The context bar, the icon strip, the Mode and View dropdowns and the
tool rail in Look and Make are gone. Underneath, the four modes stay as they
were, so sessions, shortcuts and links keep working. Phones keep their dock.
(2026-12-31: a phone has the same steps now. Its dock holds them in Look and
Make, Image, Look, Make, Edit and Export; in Image and Edit shapes it keeps the
step's tools with a Steps button in the middle. Its panel is the step's panel:
the same title, tips, Look tiles, Make cards and Back and Next.)

## Consequences

- One place for each thing: a tool's options are only in the panel's tool
  row, and the line over the canvas says what the tool does.
- The panel can no longer be shut for room. At 1024 px the canvas is about
  680 px wide; if that turns out too tight, a fold for the panel comes back.
- H, Z and I still pick Move, Zoom and the Eyedropper in Look and Make, but
  have no buttons there.
- Image has no Edit shapes: editing goes through Look.
- The guided trace's window goes too: its steps were these steps. A link from the site (`?guide`,
  `?guide=laser`) opens the app with the guide's best settings for the image and the job's look and Make
  card, and each step shows a short tip the first time it's reached, in place of the walk-through.
- The 12 px text floor, 24 px targets (44 px on a phone) and a clean axe run
  from 0011 still hold.
