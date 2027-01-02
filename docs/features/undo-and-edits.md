---
order: 6
---

# Undo and the edit model

## Undo and redo

*Undo* and *Redo* at the canvas's top left in the Image and Make steps and while editing shapes (in the header on a phone), or ⌘/Ctrl + Z and ⇧⌘Z / Ctrl + Y. Up to 100
steps.

One step is one thing you meant to do: a whole node drag, one session in a
color picker, one mirror. Adding a background and then choosing its color are
two steps.

## What survives a re-trace

The document is these parts (`apps/app/src/lib/doc.ts`):

| Part | Holds | On re-trace |
| --- | --- | --- |
| `inks` | Color replacements and removals, keyed by traced color | Kept |
| `background` | The background color, or none | Kept |
| `doc` | Your edited shapes, or nothing | See below |
| `cleanup` | Clean up's edits to the image | Kept (it's what is traced) |
| `hidden`, `locked` | Shapes hidden or locked while you edit (by id; setting one detaches `doc`) | Kept with `doc` |

`doc` stays empty, meaning "whatever the tracer produces", until your first
shape edit (a node drag, a delete, a mirror). That edit copies the trace into an
editable document, and **Edit shapes** over the canvas gets a dot to show it.

From then on, changing a trace setting or opening another image would throw
those edits away, so it asks first:

- **Changing a setting:** *Discard edits and re-trace* or *Keep editing*. If you
  discard, Undo brings the edited shapes back.
- **Opening another image:** this one *can't* be undone, so it asks in a popup
  over the page (as **Start over** does), and says so.
  It asks after any edit, not only shape edits: recolored or deleted colors, a
  background, Clean up's changes, hidden or locked shapes and a sticker are
  lost too. A file that can't be opened is refused before anything is asked.

## How it works

Undo stores whole snapshots rather than inverse operations. Every edit already
makes a new immutable document, unchanged shapes are shared between snapshots,
and there's no inverse of a boolean union to get wrong. A key on each edit
coalesces bursts (a drag sends dozens of updates) into one step, and every edit
is computed from the latest state, so an edit that finishes late (a mirror
waiting for paper.js to load) never reverts changes made in the meantime.
