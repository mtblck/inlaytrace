/** The inks of thin drawn lines that the palette has no color for (palette.ts picks the rest). */
import { isBlend } from './palette'
import { distance, hexToRgb, oklab, type Rgb, toHex } from './color'

/** A dark line's middle is darker by this (0–255 lightness) than the picture this far (px, times `scale`) to both its sides. */
export const INK_DEEP = 40
export const INK_OUT = 2.5
/** A line ink stands this far (OKLab) from every color picked, and its pixels lie within INK_SAME of it. */
export const INK_APART = 0.1
export const INK_SAME = 0.06
/** It is the middle of this many px of line at least (times `scale`), and of this share of the picture. */
export const INK_RUN = 120
export const INK_SHARE = 0.0001
/** At most this many are added. */
export const INK_MOST = 2

/**
 * The inks of thin drawn lines that the palette has no color for. A painted outline a pixel or two wide is too little
 * of a picture to be a peak of its own and has no solid inside, so a film poster's dark brown face lines were traced
 * in the nearest colors picked: navy on the mouth, the hair's brown beside the cheek, nothing where they were
 * faintest. Here the middles of dark lines are collected (each darker than the picture a few px to both its sides)
 * and the commonest color among those far from every color picked, when it runs long enough and isn't a blend of
 * two picked colors, is returned, to be added while there is room under the cap.
 */
export function lineInks(rgba: ArrayLike<number>, width: number, palette: string[], scale = 1): string[] {
  const n = Math.floor(rgba.length / 4)
  const height = Math.floor(n / width)
  const out = Math.max(2, Math.round(INK_OUT * scale))
  const lum = new Float32Array(n)
  for (let i = 0; i < n; i++) lum[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
  const picked = palette.map((hex) => {
    const rgb = hexToRgb(hex)
    return { rgb, lab: oklab(rgb) }
  })
  // The middles: a lightness minimum across the line, well below both sides, in a color no picked color is near.
  const found: { rgb: Rgb; lab: Rgb }[] = []
  const steps = [1, width, width + 1, width - 1]
  for (let y = out; y < height - out; y++)
    for (let x = out; x < width - out; x++) {
      const i = y * width + x
      if (rgba[i * 4 + 3] < 128) continue
      const v = lum[i]
      let middle = false
      for (const step of steps) if (v <= lum[i - step] && v <= lum[i + step] && lum[i - out * step] - v >= INK_DEEP && lum[i + out * step] - v >= INK_DEEP) middle = true
      if (!middle) continue
      const rgb: Rgb = [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]]
      const lab = oklab(rgb)
      if (picked.every((p) => distance(p.lab, lab) >= INK_APART)) found.push({ rgb, lab })
    }
  const inks: string[] = []
  const least = Math.max(INK_RUN * scale, INK_SHARE * n)
  let left = found
  while (inks.length < INK_MOST && left.length >= least) {
    // The commonest color among them: the 4-bit bin with the most, then everything within INK_SAME of its mean.
    const bins = new Map<number, { n: number; sum: Rgb }>()
    for (const { rgb } of left) {
      const key = ((rgb[0] >> 4) << 8) | ((rgb[1] >> 4) << 4) | (rgb[2] >> 4)
      const bin = bins.get(key) ?? { n: 0, sum: [0, 0, 0] }
      bin.n++
      for (let c = 0; c < 3; c++) bin.sum[c] += rgb[c]
      bins.set(key, bin)
    }
    const top = [...bins.values()].reduce((a, b) => (b.n > a.n ? b : a))
    const center = oklab([top.sum[0] / top.n, top.sum[1] / top.n, top.sum[2] / top.n])
    const same = left.filter((f) => distance(f.lab, center) < INK_SAME)
    if (same.length < least) break
    const rgb: Rgb = [0, 0, 0]
    for (const f of same) for (let c = 0; c < 3; c++) rgb[c] += f.rgb[c] / same.length
    const lab = oklab(rgb)
    const all = [...picked, ...inks.map((hex) => ({ rgb: hexToRgb(hex), lab: oklab(hexToRgb(hex)) }))]
    if (all.every((p) => distance(p.lab, lab) >= INK_APART) && !isBlend(rgb, lab, all, INK_SAME)) inks.push(toHex(rgb))
    left = left.filter((f) => distance(f.lab, center) >= INK_SAME)
  }
  return inks
}
