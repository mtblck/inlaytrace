---
order: 5
---

# Mirror

Edit mode → *Mirror* in the tool rail. Make a drawing exactly symmetrical: keep one half and
reflect it onto the other, or keep one slice and repeat it around a center. For
logos that should be symmetrical but weren't drawn (or scanned) quite that way.

## Detected symmetry

When an image opens, Inlay looks for symmetry in it: a vertical or horizontal
mirror axis, or a turn that repeats it 2 to 8 times. If 95% or more of the
drawing matches, the Mirror tool opens set up for it and says what it found,
for example *The image mirrors across a vertical axis at x = 512: 99% of it
matches*. Change the axis and *Use this axis* puts the detected one back.

Detection reads the image, not the trace, so trace settings don't change it.
It runs in the tracing worker and takes about 0.3 s, once per image.

## Automatic symmetry

When 98% or more of the image matches, Inlay doesn't wait for you: the trace is
mirrored or turned exactly, the same way the Mirror tool does it, and a note
under the canvas says what was done, for example *Made exactly symmetrical: the
left half is mirrored onto the right (99% of the image matched)*. *Keep it as
drawn* puts the trace back as it came for this image.

Between 95% and 98%, the drawing may differ on purpose (a wink, a hand-lettered
word), so nothing changes by itself: the note asks instead, with *Make it
symmetrical*. To stop it doing either, untick *Make symmetrical images exact*
in Trace → Prepare. That choice is kept in this browser.

It works on the traced shapes, not the image: tracing a mirrored copy of the
image still comes out a little lopsided (0.41% of the test emblem, against
0.00% this way), because the tracer doesn't place both halves' edges exactly
alike. So, like the Mirror tool, it is off for stroked lines (Centerline,
Outline art) and for text set as type, and it doesn't start once you've edited
shapes by hand. It stays through later settings changes, since each new trace is
made symmetrical again. Once you've edited shapes, the edits keep it: *Keep it as
drawn* goes, and Undo takes the edits back instead.

With a Detail area painted in Clean up, it isn't made exact by itself, since the
half that is mirrored over may hold the area: the note says so and asks. Made
exact, it waits for the area to be traced first.

## Mirror

1. Choose the **Axis**: *Vertical* (left/right) or *Horizontal* (top/bottom).
2. Choose which side to **Keep**. The other side is washed out on the canvas.
3. Set the **Position**: drag the dashed line, type a value, or *Center*.
4. Press *Mirror left onto right* (or the matching label). The tool switches back
   to Select so you can see the result. It's one undo step.

## Turn

1. Choose *Turn* as the **Axis**.
2. Set **Repeats** (2 to 12): how many times the drawing goes round.
3. Set the **center**: drag the dot, or type *Center x* and *Center y*.
4. Press *Repeat the top slice 5 times* (or the matching number).

Inside the dotted circle, the slice pointing straight up is kept and the
washed-out rest is replaced by copies of it. The circle is the largest that fits
the picture around the center; anything outside it stays as it was, so a square
background keeps its corners.

Afterwards, the *Difference* view shows how far the result is from your
original, and Undo puts it back.

## How it works

For each shape, in paint order:

1. Intersect it with the kept half (or slice).
2. Reflect it across the axis (or turn it by each multiple of 360° ÷ repeats).
3. Unite the pieces.

A shape that crossed the axis comes out as **one seamless shape**, not two
halves meeting at a hairline. Shapes entirely on the discarded side are dropped;
fills and paint order are kept.

The booleans are [paper.js](http://paperjs.org) (MIT), loaded only the first
time they're needed (the Mirror tool, automatic symmetry, a Detail area): 71 KB gzipped, against a 110 KB app. The unit
tests run the same build, and the browser tests render the exported SVG and
compare each half pixel by pixel: 0.0% of pixels differ on a symmetrical logo.

Detection is `detectSymmetry` in the [package](../package/api.md). It finds the
background (the most common color around the border), takes the centroid of
everything else, which lies on any mirror axis and at any center of turn, and
scores candidates near it: the share of the drawing whose reflection or turn
lands on the same color. On the test emblem in `npm run score` the axis it
finds is exact, and mirroring takes the trace from 0.25% asymmetric to 0.00%;
see [Measuring quality](../how-it-works/measuring-quality.md).

Mirroring is a shape edit, so afterwards changing a trace setting asks first.
