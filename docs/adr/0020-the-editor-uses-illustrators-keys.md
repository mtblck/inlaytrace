---
public: false
---

# 0020: The editor uses Illustrator's tool keys

- **Status:** Accepted
- **Date:** 2027-01-02
- **PR:** [#554](https://github.com/mtblck/inlaytrace/pull/554)

## Context

Edit shapes had grown keys from several programs: U for Shape (Photoshop), M
for Mirror, E for the Eraser. Matt moves between Illustrator and Inlay and
asked for Inlay's tools and shortcuts to match Illustrator's where possible.
Adobe lists the defaults in its
[tools reference](https://helpx.adobe.com/illustrator/desktop/get-started/learn-the-basics/illustrator-tools-reference.html)
and [shortcut list](https://helpx.adobe.com/illustrator/desktop/get-started/preferences-and-settings/default-keyboard-shortcuts-for-illustrator.html)
(both dated Nov 13, 2026, read Jan 2, 2027). Its list leaves out ⌘7 and ⌥⌘7 for
clipping masks; those come from the program's Object menu.

## Decision

In Edit shapes, a tool or command Illustrator also has gets Illustrator's
default key, and a key Illustrator gives to a tool we lack isn't given to
something unrelated when a free one will do. Clean up edits pixels and keeps
paint programs' keys. We leave a key alone where the browser needs it more
(⌘R reloads, ⌘F finds).

## Consequences

Shape moved from U to M (L starts an ellipse, \ a line), Mirror from M to O, the
Eraser from E to ⇧E; the old letters do nothing, so a habit can't draw by
accident, but for M. C was the Knife until
there were Scissors, which have it in Illustrator; the Knife has no key there, so
none here. ⌘D was Duplicate until
there was a Transform Again; it still duplicates when there's nothing to repeat. The exceptions are listed for users in
[Keyboard shortcuts](../features/keyboard-shortcuts.md). A new tool looks up
Illustrator's key first.
