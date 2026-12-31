---
order: 4
---

# Command line

`inlaytrace` is also a command: one image to one SVG, or a folder of images to
a folder of SVGs, on every core. It needs Node 22 or newer.

```sh
npx inlaytrace logo.png -o logo.svg
```

PNGs and JPEGs need nothing else (PNGs up to 100 megapixels). A JPEG is turned upright by its EXIF
orientation, and its colors are read as sRGB, whatever profile it carries.
WebP, GIF, TIFF and AVIF go through [sharp](https://sharp.pixelplumbing.com/)
when it's installed beside inlaytrace (`npm install sharp`), and so do
interlaced PNGs and rare JPEGs (CMYK, 12-bit, lossless, arithmetic-coded);
without it, those files fail and the message says so.

## One image

```sh
npx inlaytrace logo.png -o logo.svg
npx inlaytrace scan.png --preset lineart > scan.svg
npx inlaytrace photo.jpg -o photo.svg --preset poster --colors 16
```

Without `-o`, the SVG goes to stdout. With `-o file.svg`, it goes to that
file, replacing it if it's there.

## A folder

Give several images, a folder or a glob, and `-o` a folder:

```sh
npx inlaytrace images/ -o svgs/
npx inlaytrace images/ -o svgs/ --recursive
npx inlaytrace a.png b.png c.jpg -o svgs/
npx inlaytrace "art/**/*.png" -o svgs/ --recursive
```

- Each image's SVG takes its name: `images/cat.png` becomes `svgs/cat.svg`.
  Without `-o`, each SVG goes beside its image.
- A folder gives the images directly in it. `--recursive` looks in its
  subfolders too, and keeps the folders under `-o`:
  `images/pets/cat.png` becomes `svgs/pets/cat.svg`. For a glob, the folders
  kept are those after its fixed start (`art/` above).
- Globs take `*`, `**`, `?`, `[abc]` and `{png,jpg}`. Quote them so the
  command sees `**` (and on Windows, where the shell doesn't expand them).
- A folder or glob picks up PNG, JPEG, WebP, GIF, TIFF, AVIF and SVG files.
  Hidden files and folders are left out.
- An SVG already there is **skipped**, so running the same command again
  traces only the new images. `--overwrite` traces them all again.
- SVG inputs are skipped too: there's nothing to trace.
- Two images that would write the same SVG (`logo.png` and `logo.jpg`, or two
  `cat.png` in different folders without `--recursive`) fail, the second of
  them, rather than one overwriting the other.

Images are traced on worker threads, as many at once as `--jobs` says
(by default, one per core). Each worker holds one image at a time, so memory
stays bounded however many images there are. `--jobs 1` traces one at a time
on the main thread.

Each file gets a line as it finishes, then the totals:

```text
traced   images/cardinal.webp → svgs/cardinal.svg  1600 × 893, poster (auto), 2762 shapes, 1701.5 KB, 7.0 s
traced   images/blue-jay.webp → svgs/blue-jay.svg  1600 × 893, logo (auto), 108 shapes, 29.2 KB, 2.4 s
skipped  images/icon.svg: an SVG already
failed   can't decode images/broken.png: unexpected end of file
inlaytrace: 2 traced, 1 skipped, 1 failed, in 7.1 s, 4 at a time
```

A file that fails doesn't stop the rest.

## Picking the preset for each image

`--preset auto` picks one for each image
([`guessPreset`](api.md#guesspresetimage)): `poster` for a photo,
`illustration` for art with many colors that isn't a photo (a detailed
painting, gradients), `lineart` for black lines on white, and `logo` for the
rest.

```sh
npx inlaytrace images/ -o svgs/ --preset auto
```

Other flags apply on top of the preset it picks: `--colors 12` is 12 colors
for every image.

It reads the colors, not the content, so a detailed painting can come out as
`poster`, like a photo. Trace those with the preset you want.

## Warnings

Each traced file is checked for signs of a bad trace
([`traceWarnings`](api.md#tracewarningsresult-image-preset)), and its line
says what it found:

```text
traced   photos/rocket.jpg → svgs/rocket.svg  640 × 427, logo, 217 shapes, 35.9 KB, 2.4 s
         warning (photo-flat-preset): This looks like a photo, and logo draws it in flat shapes, which band and blotch. The poster preset suits photos.
```

| Code | When |
| --- | --- |
| `many-shapes` | 2,000 shapes or more, at 5,000 or more a megapixel: the trace follows grain or texture. |
| `large-svg` | 100 KB or more, at 2 bytes a pixel or more (half the image's raw pixels). |
| `photo-flat-preset` | A photo traced with `logo`, `illustration`, `outline` or `pixel`. |

A warning doesn't fail the file. `--strict` makes it: the exit code is then 1
if any file warned.

## A report

`--report` writes every file's result as JSON, beside the summary:

```sh
npx inlaytrace images/ -o svgs/ --preset auto --report report.json
```

```json
{
  "inlaytrace": "0.19.0",
  "jobs": 4,
  "files": [
    {
      "input": "images/cardinal.webp",
      "output": "svgs/cardinal.svg",
      "status": "traced",
      "preset": "poster",
      "auto": true,
      "width": 1600,
      "height": 893,
      "shapes": 2762,
      "bytes": 1742356,
      "ms": 7012,
      "warnings": [],
      "reason": null
    }
  ],
  "totals": { "files": 1, "traced": 1, "skipped": 0, "failed": 0, "warned": 0, "ms": 7104 }
}
```

Every entry has every key. `status` is `traced`, `skipped` or `failed`;
`reason` says why a file was skipped or failed, and is `null` for a traced
one. `preset`, `width`, `height`, `shapes` and `bytes` are `null` for a file
that wasn't traced. `warnings` is a list of `{ code, message }`. `output` is
`null` for an SVG input. `ms` is how long each file took, and in `totals` the
whole run.

## Smaller files

`--optimize` runs [SVGO](https://svgo.dev/) on each SVG with the settings the
app's download uses (two decimal places; group ids and separate shapes kept).
It needs svgo installed beside inlaytrace:

```sh
npm install svgo
npx inlaytrace images/ -o svgs/ --optimize
```

Without svgo, the command stops before tracing anything and says how to
install it.

## Flags

| Flag | What it does |
| --- | --- |
| `-o`, `--output <path>` | The SVG file for one image; the folder for several. |
| `-p`, `--preset <name>` | `auto`, `logo` (default), `illustration`, `outline`, `lineart`, `centerline`, `poster`, `pixel` or `lowpoly`. |
| `-c`, `--colors <n>` | At most this many colors. |
| `--palette <list>` | Your own colors, comma-separated: `'#111111,#e63946'`. |
| `--merge <list>` | Fold traced colors into others, comma-separated: `'#e9a13b=#d9542b'`. |
| `--speckle <px>` | Merge regions smaller than this square. |
| `--tolerance <px>` | How far the outline may stray from the pixels. |
| `--corner <deg>` | Turns sharper than this stay corners. |
| `--smoothing <px>` | How much of the pixel staircase is smoothed at once (default 12). |
| `--scale <n>` | How many times the image was enlarged before this (default 1). |
| `--shapes <mode>` | Color presets: `cutout`, `tiled` or `layers`. |
| `--exact-shapes` | Draw circles and rectangles exactly. |
| `--gradients` | Color presets: draw soft shading as gradients. |
| `--strokes` | Color presets: draw thin outlines as stroked lines. |
| `--close-gaps` | Join lines across small breaks. |
| `--deblur` | Color presets: take the blur out of a soft image first. |
| `--smooth-shading` | Color presets: even out noise and painted shading first. |
| `--keep-outlines` | Color presets: keep faint painted outlines. |
| `--grayscale` | Color presets: grays only. |
| `--threshold <0-255>` | Line art and centerline: ink is darker than this, `auto` (the default), or `adaptive` for paper in uneven light. |
| `--invert` | Line art and centerline: light ink on a dark background. |
| `--lines-only` | Line art and centerline: only the lines, not dark areas. |
| `--stroke-width <px>` | Centerline: the stroke width. |
| `--triangles <n>` | Low-poly: about how many triangles (default 2000). |
| `--optimize` | Shrink each SVG with svgo. |
| `-r`, `--recursive` | Look in subfolders, and keep the folders under `-o`. |
| `--overwrite` | Trace again when the SVG is already there. |
| `-j`, `--jobs <n>` | Images traced at once (default: the number of cores). |
| `--report <file>` | Write a JSON report. |
| `--strict` | Exit 1 when any trace has a warning. |
| `-q`, `--quiet` | Print only failures. |
| `-h`, `--help` | List the flags. |
| `-v`, `--version` | Print the version. |

The trace flags, down to `--triangles`, are the [options](options.md), one
for each. A flag left out keeps the preset's setting, and `--no-` before one
that takes no value turns it off: `--no-gradients`, `--no-exact-shapes`.

## Exit codes

| Code | Means |
| --- | --- |
| 0 | Every image was traced or skipped (warnings allowed, unless `--strict`). |
| 1 | An image failed (it couldn't be read, decoded, traced or written), or with `--strict` a trace had a warning. The rest were still traced. |
| 2 | A usage error: an unknown flag, a bad value, no images given, `-o file.svg` for several images, or `--optimize` without svgo. Nothing was traced. |

The flags and the exit codes are part of the API that
[versions](../package.md#versions) cover.
