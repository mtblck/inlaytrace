---
public: false
---

# 0011: A studio shell on wide screens, with Sticker & Cut as a fourth mode

- **Status:** Superseded by [0016](0016-three-steps-with-edit-shapes-as-a-toggle.md)
- **Date:** 2026-12-15
- **PR:** [#419](https://github.com/mtblck/inlaytrace/pull/419)

## Context

The workspace of [0005](0005-editor-scope.md) had three modes on a split
button, a settings column that pushed the canvas over, a tool box floating on
the canvas, and export spread over a pinned foot and a row. As the editor grew
([0010](0010-a-simple-vector-editor-that-also-traces.md)) the header collected
stray buttons (the ruler ended up alone), the column outgrew the window, and
the canvas changed width between modes. Matt wanted the app to read like
Affinity or Linearity Curve. A mockup from another model had the right shell
but markup that failed keyboard and labeling checks, 11 px text and a phone
layout that dropped controls; measured, its canvas was 8% bigger than ours at
1440 × 900.

Sticker and cut lines were a row inside Trace and Edit. The first review
advised keeping them there (three modes are easier to hold in mind). Matt
chose to make them a mode: crafters come for that job, and a mode gives cut
tools room to grow.

## Decision

On screens 1024 px and wider with an image open, the app is a studio: Mode,
View and Rulers are header dropdowns; a context bar under the header carries
the tool's quick options; the tool rail is docked left in every mode with a
fill swatch at its foot; the settings are rows in a panel that opens from a
static icon strip **over** the canvas; export is a dialog off the Download
button's arrow; the drawing's numbers sit in a strip under the canvas. Sticker
& Cut is a fourth mode beside Clean Up, Trace and Edit. Phones keep the dock
and panel of PR 279, and reach the sticker through Trace's Export row.

## Consequences

- The canvas never moves or resizes when a panel opens or a mode changes. The
  cost: on windows near 1024 px the open panel covers about half the drawing,
  and a wide image runs under it. Fitting leaves room on wide windows only.
- One copy of each option: the context bar shows a tool's options only while
  the panel's tool row is closed.
- Two layouts to keep working. `verify.mjs` drives both; a new control needs a
  home in each.
- A fourth mode is one more thing to explain. If Sticker & Cut stays as sparse
  as it starts, fold it back into a row.
- The shell keeps the 12 px text floor, 24 px targets (44 px on a phone) and a
  clean axe run as conditions of any change to it.
