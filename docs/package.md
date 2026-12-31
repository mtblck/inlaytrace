---
order: 5
---

# The package

Inlay is also a library, `inlaytrace`: the same tracer the app uses, for your
own code. Pure TypeScript with no DOM and no WebAssembly, so it runs in
browsers, Web Workers and Node. MIT licensed.

It's on npm as [`inlaytrace`](https://www.npmjs.com/package/inlaytrace)
(`npm install inlaytrace`). Versions follow the rules under
[Versions](#versions); the
[changelog](https://github.com/mtblck/inlaytrace/blob/main/packages/inlay/CHANGELOG.md)
says what changed.

- [Getting started](package/getting-started.md): install, and a first trace
  in the browser and in Node.
- [Options](package/options.md): every mode and setting, and what to start
  with for logos, illustrations, line art and pixel art.
- [API reference](package/api.md): every export.
- [Command line](package/command-line.md): `npx inlaytrace`, for one image
  or a folder of them, with presets picked per image, warnings and a report.

## Versions

Since 1.0, versions follow these rules. (Before 1.0, a minor version such as
0.3 → 0.4 could change the API, and the changelog says how.)

A tracer gets better by changing what it draws, so "the same image gives the
same SVG" is not the promise. What a version number promises is the API, and
that the traces don't get worse.

- **Major (2.0):** renaming or removing an export, an option or a preset;
  changing a result type; changing what an option means; raising the minimum
  Node version or dropping a browser.
- **Minor (1.1):** a new option, preset or export; changes to the traced
  output, such as different paths, colors or shape counts, as long as the
  measured quality doesn't get worse. "Worse" is what the three scores in
  [Measuring quality](how-it-works/measuring-quality.md) say, run before and
  after the change:
  - `npm run score`: no wrong-pixels figure at 4× (each preset on each
    fixture) rises by more than 0.05 of a percentage point: 0.47% may become
    0.52%, not 0.53%;
  - `npm run score`: each preset's nodes, added up over the fixtures, grow by
    no more than 5%, so a change can't buy accuracy with a much heavier file;
  - `npm run score:bench`: Inlay's average pixel match over the eight images
    falls by no more than 0.05 of a point: 98.60% may become 98.55%;
  - `npm run score:detail`: the features kept, added up over the card, the
    faces and the marks, every preset and input, don't drop. A feature lost
    in one place and another kept elsewhere is fine; fewer kept in all is not.

  Moves inside those bounds are noise (a curve fitted a hair differently, a
  pixel rendered on the other side of a threshold), not a change in quality.
- **Patch (1.0.1):** bug fixes. A fix that changes output on the images it
  was broken for is a patch.

The command line is covered the same way: its flags and its exit codes are
API. Renaming or removing a flag, or changing what a flag or an exit code
means, is a major change; a new flag is minor. The summary it prints and the
wording of messages and warnings aren't covered (the report's keys and the
warning codes are).

The promise covers the main entry, `inlaytrace`. The building blocks in
`inlaytrace/experimental` (image filters, curve fitting, path data, symmetry,
`backgroundsOf`) may change in a minor version, before and after 1.0; the
changelog says how. Pin an exact version if you use them. An export the
[API reference](package/api.md) doesn't list isn't part of the API.

Supported: Node 22 or newer, current browsers and Web Workers, ESM only.
If you need byte-identical output, pin an exact version.

