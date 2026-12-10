/**
 * Thin structures in the clean artwork, for `npm run score:detail`: the pixels
 * that belong to a line, a dot or a gap a few pixels wide, so the benchmark's
 * pixel match can be counted over just those.
 */
import { TOLERANCE } from './bench-files.mjs'

/** Separable square min or max over (2r + 1) pixels, on one channel plane. */
function morph(src, w, h, r, max) {
  const a = new Uint8Array(src.length)
  const b = new Uint8Array(src.length)
  const pick = max ? Math.max : Math.min
  const start = max ? 0 : 255
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = start
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) v = pick(v, src[y * w + k])
      a[y * w + x] = v
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = start
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) v = pick(v, a[k * w + x])
      b[y * w + x] = v
    }
  }
  return b
}

/**
 * 1 for pixels of structures up to 2r px wide that stand more than the
 * benchmark's tolerance off what is around them, in any channel: r = 1 gives
 * "thin, 2 px or less", r = 2 "4 px or less". Per channel, `closed` (a dark
 * line's gap filled in) and `opened` (a light line removed) are the plane with
 * its thin structures taken out; a pixel is thin where that differs from the
 * plane by more than the tolerance.
 */
export function thinMask({ width: w, height: h, data }, r) {
  const mask = new Uint8Array(w * h)
  const plane = new Uint8Array(w * h)
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < w * h; i++) plane[i] = data[i * 4 + c]
    const closed = morph(morph(plane, w, h, r, true), w, h, r, false)
    const opened = morph(morph(plane, w, h, r, false), w, h, r, true)
    for (let i = 0; i < w * h; i++) if (closed[i] - plane[i] > TOLERANCE || plane[i] - opened[i] > TOLERANCE) mask[i] = 1
  }
  return mask
}

/** The share (%) of `ok` pixels inside `mask`, and how many the mask has. */
export function share(ok, mask) {
  let n = 0
  let hit = 0
  for (let p = 0; p < ok.length; p++) {
    if (!mask[p]) continue
    n++
    hit += ok[p]
  }
  return { percent: n ? (100 * hit) / n : NaN, pixels: n }
}
