---
public: false
---

# 0015: TIFF is read in the page, HEIC is left to the browser

- **Status:** Accepted
- **Date:** 2026-12-25
- **PR:** [#479](https://github.com/mtblck/inlaytrace/pull/479), for issue [#445](https://github.com/mtblck/inlaytrace/issues/445)

## Context

The app opened PNG, JPG, WebP, GIF, BMP and SVG. People also have AVIF, HEIC
(what an iPhone saves) and TIFF (scans, print files), and some other tools take
them (#445). Browsers decode AVIF. Only Safari decodes HEIC (since 17) and
TIFF.

A decoder of our own has to run in the page, since images are never uploaded;
be MIT, BSD or Apache; and run without WebAssembly, which the app's content
security policy doesn't allow outside the AI worker.

- **TIFF:** `utif2` (MIT, plain JavaScript, 39 KB gzipped with its inflate)
  read all 19 files tried: LZW, ZIP, JPEG, PackBits and fax; gray,
  palette, RGB and CMYK. `tiff` (MIT, 10 KB) read 11 of them: no JPEG, fax,
  PackBits or CMYK, which scanners and print shops use.
- **HEIC:** the packages on npm (`libheif-js`, and `heic-to`, `heic2any` and
  `heic-decode` built on it) are libheif, which is LGPL, compiled to WebAssembly
  or a large script. The video inside is HEVC, which is under patent licenses.

## Decision

We read TIFFs with `utif2`, loaded only when one is opened, and leave AVIF and
HEIC to the browser. Where it can't read a HEIC, the message says to use Safari
or save a JPG.

## Consequences

An iPhone photo opens on the iPhone and in Safari on a Mac, and not in Chrome or
Firefox. A multi-page TIFF opens its first page. `utif2` was last published in
2023: `tiff.ts` checks a file's size and compression before handing it over.

Browsers are gaining HEVC through WebCodecs, using the system's own decoder. A
small reader of HEIC's container could hand it the picture, with no codec of
ours. That would be worth another look if people ask for HEIC in Chrome.
