---
public: false
---

# 0022: Words on a path follow a copy of it

- **Status:** Accepted
- **Date:** 2027-01-02

## Context

In Illustrator, clicking a path with Type on a Path turns that path into the
words' baseline: it loses its fill and stroke, and has to be drawn again to be
seen. In Inlay the shape clicked is usually part of a trace, where taking it
away leaves a hole. Two ways to keep it:

- Link the text to the shape, and set it again when the shape changes. Every
  edit, delete, undo and paste would have to mind the link.
- Copy the outline clicked into the text.

## Decision

The text holds its own copy of the one outline clicked (`TextInfo.along` in
`lib/textShape.ts`), and the shape is left as it was. The copy is in the text's
own space, placed by `at` like the words, so moving, scaling, turning and
flipping need nothing new. Letters stand on it one by one, turned but not
bent (Illustrator's default, Rainbow); its four other effects are left out.

## Consequences

Words don't follow a shape that is reshaped later: they're added again. They
start just off the line, since it's still there to run into. Text too long for an open
line runs straight on rather than being hidden, and round a closed one is cut
off with a note, where Illustrator hides both behind a small red mark. Exports
hold only the letters' outlines, as for any text; the document also keeps the words and their line.
