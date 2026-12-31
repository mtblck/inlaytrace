---
order: 0.3
---

# Guided trace

A walk-through for anyone new to tracing: pick a look by eye, tidy it up with
a few plain choices, and download. It opens from the landing page's **Trace
an image** and **Open the app** buttons (the app's `?guide` link), from
**Guide me through it** in the empty drop box, and from **Not sure? Guide me**
beside the looks in the Look step (beside *What is it?* on a phone). **Don't guide me next time** (on its first step) keeps
the landing page's buttons from opening it again on this browser; the other
two links still do.

It's a window over the app, not a separate tool: every choice is one of the
app's own settings, so **Skip to the full app**, **Open in the full app**,
**×** or Esc leave the image, the look and the tidying exactly as chosen.
An SVG opened to edit, or several images at once, close it.

## Set up for a job

Each of the site's use-case pages (Cricut, laser cutting, pen plotters, screen
printing, blurry logos, stickers) opens the guide set up for that job, with a
link like `/app/?guide=cricut` (`apps/app/src/lib/uses.ts`). A line at the top
of the guide says what was set up. Those links open it even after **Don't
guide me next time**, and start on a new image rather than bringing back the
last session. On a wide screen, Make then starts on that job's card (a blurry
logo starts on **Print or web**).

| Link | Starts on | Settings | Finish |
| --- | --- | --- | --- |
| `?guide=cricut` | Flat colors (a photo or ink drawing keeps its guess) | Tiny bits: Tidier | Adds **Layers (.zip)** |
| `?guide=sticker` | The best guess | | Sticker, Medium border, cut line on |
| `?guide=laser` | Flat colors (as Cricut) | Tiny bits: Tidier | Adds **DXF** |
| `?guide=plotter` | Single-line strokes | | Adds **DXF** |
| `?guide=screen-print` | Flat colors (as Cricut) | Tiny bits: Tidier | Adds **Layers (.zip)** |
| `?guide=blurry-logo` | Flat colors (an ink drawing keeps Black lines) | Remove blur | |

The look it starts on is marked for the job (*Best for a plotter*) instead of
*Best guess*. Every choice is still yours to change.

## The four steps

1. **Image**: drop, paste or choose an image, or try a sample (four to pick
   from; the guide starts each on the look that suits it).
2. **Look**: the image traced each way, each card a real trace and named
   with the full app's preset it uses (*Logo preset*). Every card shows
   a quick trace of a 512 px copy (Pixel art from 256 px). The one you pick
   says *Sharpening…* until the full-size trace with Tidy up's starting settings
   (below) takes its place; only a look you pick is traced in full, and it keeps
   that trace if you go back to it. The *Best guess* (Photo bands for a photo,
   Smooth colors for a drawing in many colors, Black lines for ink on paper,
   otherwise Flat colors) is chosen until you pick another. Ink on paper means almost no color, and dark pixels either
   few or nearly all black, so a dark gray drawing on gray isn't taken for ink.
   *More looks* adds Single-line strokes and Pixel art.

   | Look | Preset |
   | --- | --- |
   | Flat colors | Logo |
   | Smooth colors | Illustration |
   | Colors with outlines | Outline art |
   | Black lines | Line art |
   | Photo bands | Poster |
   | Single-line strokes | Centerline |
   | Pixel art | Pixel art |

3. **Tidy up**: the trace beside your image (drag the handle to compare),
   with the few choices that matter for the look:

   | Look | Choices | Sets |
   | --- | --- | --- |
   | Flat colors | Colors, Edges, Tiny bits, Keep painted outlines, Set text in a font, Remove the background | Colors, Smoothing, Ignore specks, Keep painted outlines, Recognize text, Remove the background |
   | Smooth colors, Colors with outlines | Colors, Tiny bits, Keep outlines as lines (switches between the two), Even out shading, Keep painted outlines, Set text in a font, Remove the background | Colors, Ignore specks, the Outline art preset, Even out shading, Keep painted outlines, Recognize text, Remove the background |
   | Black lines | Ink (Darkest only, Auto, Faint lines too), Tiny bits, Close small gaps, Lines only, White lines on a dark background | Ink threshold (90, Auto, 170), Ignore specks, Close gaps, Lines only, Light on dark |
   | Photo bands | Bands, Black and white, Remove the background, Set text in a font | Colors, Grayscale, Remove the background, Recognize text |
   | Single-line strokes | Line thickness, Tiny bits, Close small gaps, Lines only, White lines | Stroke width, Ignore specks, Close gaps, Lines only, Light on dark |

   *Remove the background* is the same step in every look that has it, with
   *Ignore holes* under it once it's on (see
   [Presets and settings](presets-and-settings.md#prepare)). Every look but
   Pixel art also shows *Trace at 2× for fine detail*; it is switched off,
   with a note saying why, for an image of 3200 px or more (tracing tops out
   there with it) or under 512 px (enlarged anyway). While a change re-traces, what's
   running shows beside the *Tidy it up* heading: during the trace itself, the
   tracer's current step, told lightly ("Deciding which blues are really the
   same blue…"). The canvas of the full app says the same.

   *Lines only* starts on for an image in color, so Black lines and
   Single-line strokes draw its outlines, not its shadows and dark fills.
   *Colors* starts on the number of colors the first trace found, not the
   preset's cap (Logo takes up to 8, Illustration 24), so each step adds or
   takes away one you can see.
   *Edges* is Sharp (±0.5 px), the preset's own, or Smooth (±1.75 px); *Tiny
   bits* is Keep (0), the preset's own, or Tidier (2.5 times it, at least 8).
   An image opened in the guide starts on whatever makes the best artwork,
   and each can be turned off: **Upscale 4× with AI** for an image under
   512 px (every look but Pixel art), **Trace at 2× for fine detail** for one
   from 512 px up to 3200 px in Flat colors, Black lines and Smooth colors (where it pays:
   thin lines and small marks, and the faces on a film poster; in the other looks it took 3–4 times as long
   and a file 2–3 times the size for little change, so it starts off there,
   and the switch says so; the pumpkin-patch sample starts with it on in every
   look, since its smallest faces' eyes are lost at 1×), and **Remove blur** and **Keep painted outlines**
   for Flat colors, Smooth colors and Colors with outlines (Remove blur leaves a
   sharp image as it is). **Set text in a font** comes on as you reach Tidy up:
   it's the full app's Recognize text, so lettering is read and redrawn in the
   closest matching font, and the guide says which it used. An image opened
   before the guide keeps the settings it had.

4. **Finish**: *Just the SVG*, or a [sticker](export.md#sticker) with a shape,
   a Thin, Medium or Thick border (2%, 4% or 7% of the art's longer side), a
   backing color and an optional cut line. **Download SVG**, **PNG** (twice
   the export size, or 300 dpi at a physical size) or **PDF**.

The download counts once per image as a finished guided trace, as a number
only (see [Privacy and security](privacy-and-security.md)).
