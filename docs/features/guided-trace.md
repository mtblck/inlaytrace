---
order: 0.3
---

# Starting from the site

The landing page's **Trace an image** and **Open the app** buttons open the
app itself (its `?guide` link), on its own three steps: **Image**, **Look**
and **Make** ([The workspace](workspace.md)). There is no separate
walk-through. Instead, each step shows a short tip the first time you reach
it, on a phone too, and the empty drop box says what the three steps are.
An image dropped on the home page's hero, or picked with its **Choose a file**,
opens straight in the app (`?guide&dropped`): the page keeps it in this
browser's storage for the moment the app takes to open, and the app takes it
out. Nothing is uploaded. If the browser won't keep it, or it is over 50 MB,
the hero says so and links to the app to choose it there.
**Got it**, or moving on to another step, puts a tip away for good on this
browser.

An image opened after arriving this way starts on whatever makes the best
artwork, since a beginner won't know to look for it: **Upscale 4× with AI**
for an image under 512 px; **Trace at 2× for fine detail** from 512 px up
to the size cap in Flat colors, Black lines and Smooth colors (it follows
the look until you touch it; elsewhere it is off to start: about 3× slower
and a file 2–3× larger, for little change at normal size); and **Remove
blur** and **Keep painted outlines** for Flat colors, Smooth colors and
Colors with outlines (Remove blur leaves a sharp image as it is).
**Recognize text** stays off (but for a blurry logo); it is in All settings.
A sample opens on its own look and settings, with a job's look and settings
on top when you came from a use-case page.

## Set up for a job

Each of the site's use-case pages (Cricut, laser cutting, pen plotters,
screen printing, blurry logos, stickers) opens the app set up for that job, and so do the articles,
with a link like `/app/?guide=cricut` (`apps/app/src/lib/uses.ts`). The
panel says what was set up (*Set up for a pen plotter*) while that job's card
is picked. Picking another card puts back what the job changed. Those links start
on a new image rather than bringing back the last session. Make starts on
that job's card, so Download (the header's, or on a phone the one above the
panel) saves the job's file from the start (a blurry logo or a logo starts on **Print or web**).

| Link | Starts on | Settings | Make card |
| --- | --- | --- | --- |
| `?guide=cricut` | Flat colors (a photo or ink drawing keeps its guess) | Tiny bits: Tidier | Cricut and Silhouette: **Download layers (.zip)** |
| `?guide=sticker` | The best guess | | Sticker: Medium border, cut line on |
| `?guide=laser` | Flat colors (as Cricut) | Tiny bits: Tidier, Tiled | Laser cut: **Download cut file** |
| `?guide=stencil` | Flat colors (as Cricut) | Tiny bits: Tidier, Tiled, 2 colors | Stencil: **Download stencil SVG** |
| `?guide=plotter` | Single-line strokes | | Pen plotter: **Download DXF** |
| `?guide=screen-print` | Flat colors (as Cricut) | Tiny bits: Tidier | Screen print: **Download layers (.zip)** |
| `?guide=blurry-logo` | Flat colors (an ink drawing keeps Black lines) | Remove blur, Recognize text | Print or web |
| `?guide=logo` | Logo (an ink drawing keeps Line art; any other guess becomes Logo) | | Print or web |

The look it starts on is marked as the best guess in Look. Every choice is
still yours to change, and picking another look keeps the job's settings.

The first download of each image after arriving from the site, from any
button, counts once as a finished guided trace, as a number only (see
[Privacy and security](privacy-and-security.md)).
