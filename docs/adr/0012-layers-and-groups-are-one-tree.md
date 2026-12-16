---
public: false
---

# 0012: Layers and groups are one tree of named groups

- **Status:** Accepted
- **Date:** 2026-12-15
- **PR:** [#419](https://github.com/mtblck/inlaytrace/pull/419)

## Context

A shape could be in one group, one level deep, with no name; an opened SVG
lost its `<g>` structure and every name, so an Illustrator file arrived as
loose shapes. [0010](0010-a-simple-vector-editor-that-also-traces.md) listed a
layers panel as wanted. The options: a second structure for layers beside
groups (two lists to keep in step, and two kinds of order); or a real nested
document (every edit, undo snapshot and export rewritten round a tree); or
keep the flat list of paths in paint order and describe the nesting beside it.

## Decision

The document stays a flat list of paths in paint order. `Doc.groups` records,
for each group id, its name, its parent and whether it is a layer; a path's
`group` is the innermost group it is in, and a group's members are always a
run of neighbors. A layer is a group that holds things without selecting as
one: a click selects the outermost group under its layers. Shapes can have
names too. Opening an SVG keeps its groups, layers and names; export writes
names as ids the way Illustrator spells them, with `data-name` when they
differ.

## Consequences

- Old sessions and every existing edit keep working: a group with no entry is
  a plain group at the top.
- Grouping a group nests it; Ungroup takes off one level. Hide and lock apply
  to exactly the shapes asked, so one member of a group can be hidden.
- Names and ids from a file are untrusted text: cleaned to one line of 80
  characters, only ever shown as text, and escaped or re-spelled on the way out.
- A layer can't be empty (it exists through its shapes), and moving a shape
  between layers means moving it in the paint order. Drag to reorder and New
  layer are still to build on this.
- The export optimizer folds a group into its only child, so a named group's
  lone shape is given an id of its own to keep the group.
- `.ai` files are not opened. The common kind holds a PDF copy, so reading
  them means a PDF parser (pdf.js, loaded on demand) and would not bring the
  layer names; revisit if people ask.
