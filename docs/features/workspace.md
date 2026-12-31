---
order: 3.2
---

# The workspace

On a wide screen (1024 px and up) with an image open, Inlay works in three
steps, named in the middle of the header: **Image**, **Look** and **Make**.
The canvas is in the middle and the step's panel is beside it. A phone keeps
its dock ([On a phone](on-a-phone.md)).

## The steps

- **Image** fixes the image before it is traced: crop, straighten, paint out
  marks, remove the background ([Clean up](clean-up.md)). Skip it if the image
  is fine. An opened SVG has no Image step.
- **Look** picks how the image is turned into shapes: each look as a small
  trace of the image, the best guess marked, then Fine-tune and All settings
  ([Presets and settings](presets-and-settings.md)). For an
  opened SVG it lists what was kept, and can trace it as an image instead.
- **Make** is what the drawing is for, as a card: **Print or web**,
  **Sticker**, **Cricut and Silhouette**, **Laser cut**, **Pen plotter**,
  **Screen print**, **Engrave a photo**, **Plotter shading**, **Tumbler wrap** and **3D print**. The card sets up
  the drawing for the job (Laser cut tidies specks and cuts every shape out;
  Pen plotter traces it as Centerline), names what the header's Download
  saves, and for a laser or plotter shows the lines on the canvas. Sticker
  opens the sticker's backing and cut line under the cards.
  - **Laser cut**'s **Preview** row can show the cut on a material in place
    of the trace: the cut lines burned into a sheet of birch, walnut, acrylic
    and the rest, at the export size, so you see the pieces before cutting.
    It's off by default, which keeps the outlines over the trace.
  - **Engrave a photo** works from the photo itself, not the trace: fine,
    crisp or patterned dots (dithering) saved as a black-and-white PNG at the
    laser's dots per inch, with that resolution written into the file so laser
    software opens it at its width in mm; or halftone dots or lines saved as an
    SVG in mm. The canvas shows the burn on the material picked (birch, walnut,
    slate, leather, acrylic, anodized aluminum or cork). Materials where the
    laser leaves a light mark turn on **Burn the light parts**. The preview is
    an approximation; real burns depend on the material and the laser. A
    PNG past 16.7 million pixels (the most a browser can draw) is made at a
    lower dpi that keeps its width, and a halftone past 400,000 dots gets the
    finest spacing that allows; the panel says when either happens. A failed
    download says so at the top of the panel, at any step.
  - **Plotter shading** also works from the photo itself: it draws it in pen
    strokes for a plotter, as **Crosshatch** (rows of lines, crossed up to four
    times where the photo is darker), **Spiral** (one spiral that wiggles wider
    in the dark and lifts on white) or **One line** (a single line that never
    lifts, closer together in the shadows). Set the brightness, contrast,
    width in mm, the spacing between lines and your pen's width; the canvas
    shows the strokes on paper. The SVG is sized in mm, every stroke a line
    with no fill.
  - **Tumbler wrap** lays the drawing flat for a cup: give the outside
    diameter at the top and bottom of the band and its height (mm or inches),
    and how tall the art should be. A straight cup gives a rectangle its
    circumference wide; a tapered one gives an arc-shaped band, with the art
    bent so it stands straight once wrapped. The SVG has the art and the
    band's outline as a red hairline to cut along, and leaves out the
    background unless asked. Gradients come out flat.
  - **3D print** stands the drawing up as a solid, in mm, as a 3MF (each
    color its own part, for a multicolor printer or a color change by height)
    or an STL. A **Layered relief** is a plate with each color on it at its own
    height, ranked by how dark it is (or how light), so the picture shows in one
    filament too; steps are at least 0.2 mm, a layer, so with more colors than
    that allows, colors close in tone share a height. **Leave out the
    background** makes the plate follow the art. A **Cookie cutter** is a
    1.2 mm wall around the art's outline and around any holes in it, with a 4 mm
    flange at the bottom, to print flange down; it is mirrored, so the cookie
    comes out the right way around when the cutter is turned over to cut. A
    **Keychain** is the art raised on a plate that reaches 2 mm past its
    outline, with a ring at the top; art in separate pieces gets one plate that
    joins them, or a note when they are too far apart. The card tidies specks
    and turns gradients off, as Cricut does. Pieces under about half a
    millimeter across are left out, since a nozzle can't print them; a cutter's
    and a keychain's outline also leave out pieces and fill holes under about
    2 mm across. The panel shows the model from the front and above.
  **Other file types and sizes** opens Export. Before a trace opens,
  the panel has the sticker row and the Export row instead.

Each step's panel says which step it is, and ends with the way back and
**Next**. A step's name in the header goes straight to it; under each name, on
a window 1,280 px and wider, is what it holds now (the look, the changes to
the image).

## Edit shapes

**Edit shapes**, at the top left of the canvas in Look and Make, opens the
SVG editor ([Editing shapes](editing-shapes.md)): the tools down the left
side, with their names (**Icons only** at the foot narrows the rail), and a
**fill swatch** under them that shows the color of the shape you clicked; a
click on it replaces that color. A line over the foot of the canvas says what
the tool in hand does, and its options are in the panel's first row. Undo,
Redo and **Done editing** are at the top right; Done editing goes back to the
step you came from. Picking a tool from the keyboard, or selecting all,
starts Edit shapes too.

## Over the canvas

- **Split**, **Difference** and **Vector** at its foot
  ([Comparing and zooming](comparing-and-zoom.md)).
- **Rulers** at its top right: show or hide the rulers, show or hide the
  guides, clear the guides, and measure in pixels, inches or millimeters.
- In Look and Make, H, Z and I still pick Move, Zoom and the Eyedropper.

## The header

- **The file's name** opens a menu: rename it, **Replace** the image or
  **Start over**.
- Support, and **More**: the keyboard shortcuts, the theme, Docs, Privacy and
  Source.
- **Download SVG** saves the drawing in one click (named for the Make card
  on a wide screen: **Download cut file** for Laser cut, and so on). The arrow beside it opens
  **Export**, a dialog with every other way out laid out as cards
  ([Export](export.md)). In Image the button is **Download PNG**.

## The panel

Rows of settings fold to one line, and only one is open at a time. A row's
title and arrow stay where they are when it opens. Each step keeps the row it
had open.

## Under the canvas

A strip with the drawing's numbers (paths, size, and from 1,536 px wide the
nodes), the Paths and Nodes overlays, and zoom.
