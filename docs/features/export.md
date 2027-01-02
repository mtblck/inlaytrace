---
order: 7
---

# Export

**Download SVG** is in the header at every step (Image's is **Download
PNG**, the cleaned image). On a wide screen, the card picked in Make names
what it saves: **Download sticker SVG**, **Download layers (.zip)** for Cricut
and Silhouette or screen print, **Download cut file** for a laser, and
**Download DXF** for a pen plotter ([The workspace](workspace.md)). The arrow beside it opens **Export**: a dialog
with every other way out as a card (SVG, PDF, EPS, DXF, PNG, the two zips and
swatches), each saying what it is for, with the size settings beside them.
On a phone, Download is in the panel's top row, named for the Make card, and
*Export* in the dock opens the same dialog ([On a phone](on-a-phone.md)).

| Button | Gives you |
| --- | --- |
| **Download SVG** | `<name>.svg`, optimized |
| **Copy SVG** | The same markup on the clipboard |
| **Layers (.zip)** | One SVG per color, plus the background and the whole drawing |
| **Objects (.zip)** | One SVG per object (each icon or sticker), cropped to it |

Every download is named after the image: `<name>` is the file's own name
without its extension. To change it, open the file's menu (its name in the header; at
the foot of the panel on a phone), click the name there (or its pencil), type a new one and press Enter; Escape keeps the old one, and
clearing it goes back to the file's own. Spaces and characters a file name
can't hold become `-`. The new name is kept with the session, so a reload
keeps it, and *Start over* forgets it.

## Size and other formats

The **Export** dialog (the arrow beside Download SVG) sets the size every
download uses, beside cards for PDF, EPS, DXF, the laser cut file, PNG and
swatches. Before a trace opens, the same settings fold away under *Size and
other formats* in the Export row.

- **Size**: width and height in px, mm, in or pt (96 px to the inch). Height
  follows the drawing's proportions. The SVG gets that width and height, so it
  opens at a physical size; its viewBox is untouched, so it still scales
  cleanly. *Reset to the traced size* goes back to the trace's own pixels.
- **PNG**: rendered by the browser from the vector, at the export size × 1–4
  (px sizes) or at 72–600 dpi (physical sizes). The button shows the pixel
  size you'll get. Transparent unless you've added a background.
- **PDF**: one page exactly the export size, every shape a filled vector path
  in its shown color (Centerline strokes stay round-capped strokes, their
  width scaled with the page, and a gradient a smooth shading clipped to its
  shape), with the background behind them if set. Built in the
  browser (`apps/app/src/lib/vectorExport.ts`): five objects and a compressed content
  stream, checked with `qpdf --check` and by rendering it back.
- **EPS**: the same paths as PostScript, with a bounding box of the export
  size, for print and cutting software that still asks for it. Gradients use
  PostScript 3's `shfill`.
- **DXF**: for CAD, CNC routers and laser cutters. One layer per color (named
  for it, `INK_1E3C8C`, with the nearest CAD color; a gradient shape is on its
  average color's layer), every outline a closed
  polyline and every Centerline stroke an open one (a dashed line one for each
  dash, a dotted line whole). Curves are true arcs (a
  bulge on the polyline's vertices, which a cutter follows in one smooth move)
  within 0.05 px of the drawing (0.05 mm on a 640 px trace exported at
  640 mm), at the export size in its unit, with millimeters and inches named
  in the header. A size that stretches the drawing gets short straight pieces
  instead, within the same 0.05 px, since a stretched arc is no longer an arc. **DXF curves** under the button
  switches every curve to those straight segments, for software that opens the arcs wrong. It's DXF R12, which every CAD and cutting program reads;
  checked by opening it with ezdxf, whose audit finds nothing to fix.

- **Laser cut** (SVG or DXF): the drawing as a cut file. Outlines only, no
  fills, every line a hairline (0.001 in) in the colors laser software picks
  operations by: **cut lines red** (`#ff0000`; group `Cut` in the SVG, layer
  `CUT` in the DXF) and **score lines blue** (`#0000ff`; `Score`, `SCORE`).
  Every shape's outline is a cut, and an edge two shapes share is written
  once, so the laser never goes over a line twice; the kept edges are joined
  end to end into long paths. That holds for Cut out and Tiled alike. Stacked shapes (Poster's default)
  run on under one another, so their hidden outlines would be cut too: the app says so
  by the buttons, and Cut out or Tiled is the setting for a cut file. A stroke
  (a Centerline trace, or a thin line drawn on top of the shapes) is a score
  line (a dashed one a line for each dash, a dotted one whole), less any
  stretch a cut already follows. The picture's own rectangle is
  left out. With a sticker, its edge (the cut line, or the backing's outline)
  is the cut and the art is scored on the piece. It's at the export size in
  its unit, the DXF's curves follow **DXF curves**, and the file is named
  `<name>-cut`. With a **Kerf** set on the Laser cut card, every piece is
  cut whole instead, its outline grown by half the kerf (curves kept, holes
  shrunk as much), so pieces of a Tiled trace cut from different sheets fit
  together; a shared edge is then cut once for each piece, and the page's
  own rectangle still stays out. Built by
  `apps/app/src/lib/cutFile.ts` and `apps/app/src/lib/offset.ts`.

- **Swatches**: the colors as drawn, so you can take a palette into other
  tools: `.ase` (Adobe Swatch Exchange, for Illustrator, Photoshop and
  InDesign), `.gpl` (GIMP palette, which Inkscape and Krita also read) or CSS
  custom properties (`--color-1d3557: #1d3557;`). Colors come in paint order,
  the background first if you've added one, each named by its hex; a
  gradient shape gives its stops' colors. They follow
  your color edits: a replaced color is listed as its new color, a merged
  one isn't listed, and a removed one is left out.

## Sticker

The **Sticker backing** switch, in the panel's **Sticker & cut lines** row (on a
wide screen, under the cards in Make once **Sticker** is picked, which turns it
on), puts a solid backing
behind the whole drawing, and every download (SVG, PNG, PDF, EPS, DXF) becomes
the sticker: its page is the backing's bounds at the export size's scale.
The drawing's own background shape is left out, so the backing shows round
the art.

- **Shape**: *Follow* (the art's outline, grown by the border, holes filled,
  objects closer than twice the border joined), *Circle* (the smallest circle
  around the art), *Oval* (the art's proportions), *Square* or *Rectangle*.
- **Border** or **Margin**: from 0.5% to 15% of the art's longer side, shown
  in mm at a physical export size.
- **Round off** (Follow): fills tight inside corners, so a blade can follow
  the line. **Corners** (Square, Rectangle): sharp to fully round.
- **Color**: white, black, the drawing's colors or any color.
- **Cut line**: a hairline for Cricut, Silhouette or a print shop. A PNG
  leaves it out.
  - **Cut along**: the **Sticker edge** (one die-cut piece, with **Bleed**,
    0–3 mm, of backing past the cut), or **Around the art** (a kiss cut inside
    the backing, **Offset** 0–5 mm out from the art, a loop for each separate
    piece).
  - **Line color**: magenta (`#ec008c`, the usual), cyan or black.
  - **Name it CutContour** (on by default): the name print shops and their
    RIP software look for. In the PDF and EPS the cut is a 0.25 pt stroke in a
    `CutContour` spot color (a Separation, CMYK alternate); in the SVG
    `<path id="cut-line">` goes last, inside `<g id="CutContour">`; in the DXF
    it's a `CutContour` layer. Off, it's a plain stroke and a `CUT` layer.
    The backing has a `BACKING` layer.

The backing is worked out by `sticker()` in the npm package (see
[the API](../package/api.md#stickers)), in the tracing worker.

## What's in the SVG

- A `viewBox` at the traced size, so it scales cleanly.
- The background first (if set), then every visible shape, largest first.
- Removed colors are simply absent, so those areas are truly transparent.
- No editor furniture: overlays, selection and the mirror axis are never part
  of it.

It's optimized with SVGO (`preset-default`, multipass, two decimals) in the
background after each change. The numbers in the panel come from that
optimized file, so they're the numbers you download. SVGO may write the
background rectangle as a path. Attributes at their default value are kept, so a
1 px line keeps `stroke-width="1"`: some cutting software (Leonardo for Siser)
draws a stroke without one as an outline.

## The layers zip

For screen printing, vinyl cutting or anything else that wants one file per
color:

| File | Contains |
| --- | --- |
| `<name>-00-background-<hex>.svg` | The background alone, if set |
| `<name>-01-<hex>.svg`, `-02-…` | Each remaining color, most-used first, named by its *shown* color |
| `<name>-all.svg` | The whole drawing |

With every preset but Poster, neighboring layers share their edges exactly, so
they register perfectly when printed or cut. With Shapes on *Cut out*, a color
runs on under the colors painted on it (a full trap, as layered vinyl wants);
switch to *Tiled* for knockouts that only butt.

## The objects zip

For a sheet of icons, stickers or logos, **Objects (.zip)** writes each object
as `<name>-object-01.svg`, `-02-…`, bottom of the paint order first. An object
is the same set of shapes **Group by object** in the Edit tab would group:
shapes that touch, or sit as close as the letters of a word. Each file is
cropped to its object, rounded out to whole pixels, at the scale *Size* sets.
The background (a shape as big as the drawing, or the color behind it) isn't
in any of them. You don't need to group first.
