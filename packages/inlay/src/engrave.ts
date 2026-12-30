/**
 * Photo engraving: a photo made into something a laser (or a print) can burn
 * in one color. Two kinds of output:
 *
 * - `dither` gives a 1-bit raster at the image's own pixels (Floyd–Steinberg,
 *   Atkinson, or an ordered 8 × 8 Bayer matrix): the usual file for engraving
 *   photos on wood, slate, leather or anodized metal.
 * - `halftone` gives vector shapes, dots, squares or lines whose size follows
 *   the photo's darkness on a grid turned to `angle`, as an `InlayResult`, so
 *   `toSvg` writes it like any trace.
 *
 * Both start from `engraveGray`: luminance with brightness, contrast and
 * gamma, and `invert` for materials where the laser leaves a light mark
 * (slate, black anodized aluminum, dark acrylic). Plain arithmetic, no
 * model and no randomness: the same photo and options always give the same
 * output.
 */
import { type InlayResult } from './inlay'
import { type ImageLike } from './presets'

export type GrayOptions = {
  /** Added to every level, -1 to 1. Default 0. */
  brightness?: number
  /** Stretched around the middle gray, -1 to 1. Default 0. */
  contrast?: number
  /** Applied after brightness and contrast; above 1 darkens the midtones. Default 1. */
  gamma?: number
  /** Swap light and dark, for materials where the burn is the light mark. Default false. */
  invert?: boolean
}

/**
 * Each pixel's darkness, 0 (no burn) to 1 (full burn), after the adjustments.
 * Transparent pixels never burn, with `invert` or without; half-transparent ones burn by half.
 */
export function engraveGray(image: ImageLike, o: GrayOptions = {}): Float32Array {
  const { width: w, height: h, data } = image
  const brightness = clamp(finite(o.brightness, 0), -1, 1)
  const contrast = clamp(finite(o.contrast, 0), -1, 1)
  const gamma = Math.max(0.05, finite(o.gamma, 1))
  // A contrast of 1 is a hard threshold in the limit; 0.99 keeps it finite.
  const k = contrast >= 0 ? 1 / (1 - Math.min(contrast, 0.99)) : 1 + contrast
  const out = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3] / 255
    // Rec. 709 luminance of the sRGB values.
    const lum = (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255
    let v = (lum - 0.5) * k + 0.5 + brightness
    v = Math.pow(clamp(v, 0, 1), gamma)
    const dark = 1 - v
    // Weighted by opacity after inverting, so a transparent background never burns, inverted or not.
    out[i] = (o.invert ? 1 - dark : dark) * a
  }
  return out
}

export type DitherMethod = 'floyd-steinberg' | 'atkinson' | 'ordered'
export type DitherOptions = GrayOptions & { method?: DitherMethod }
/** A 1-bit image: `bits[y * width + x]` is 1 where the laser burns. */
export type Bitmap = { width: number; height: number; bits: Uint8Array }

/** Error diffusion weights: [dx, dy, share]. */
const DIFFUSION: Record<'floyd-steinberg' | 'atkinson', [number, number, number][]> = {
  'floyd-steinberg': [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]],
  // Atkinson passes on only 6/8 of the error, which keeps highlights and shadows clean.
  atkinson: [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]],
}

/** The 8 × 8 Bayer matrix, as thresholds in (0, 1). */
const BAYER = (() => {
  const m = [[0]]
  let n = 1
  while (n < 8) {
    const next: number[][] = Array.from({ length: n * 2 }, () => Array(n * 2).fill(0))
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const v = m[y][x] * 4
        next[y][x] = v
        next[y][x + n] = v + 2
        next[y + n][x] = v + 3
        next[y + n][x + n] = v + 1
      }
    m.splice(0, m.length, ...next)
    n *= 2
  }
  return m.map((row) => row.map((v) => (v + 0.5) / 64))
})()

/** Dither a photo to burn / don't burn per pixel. Default method: Floyd–Steinberg. */
export function dither(image: ImageLike, o: DitherOptions = {}): Bitmap {
  const { width: w, height: h } = image
  const dark = engraveGray(image, o)
  const bits = new Uint8Array(w * h)
  const method = o.method ?? 'floyd-steinberg'
  if (method === 'ordered') {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) bits[y * w + x] = dark[y * w + x] > BAYER[y & 7][x & 7] ? 1 : 0
    return { width: w, height: h, bits }
  }
  const weights = DIFFUSION[method]
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const on = dark[i] >= 0.5 ? 1 : 0
      bits[i] = on
      const err = dark[i] - on
      for (const [dx, dy, share] of weights) {
        const nx = x + dx
        const ny = y + dy
        if (nx >= 0 && nx < w && ny < h) dark[ny * w + nx] += err * share
      }
    }
  return { width: w, height: h, bits }
}

/** A bitmap as RGBA pixels: burned pixels in `ink`, the rest transparent (or `paper`). Colors are #rgb or #rrggbb. */
export function bitmapToRgba(b: Bitmap, ink = '#000000', paper?: string): Uint8ClampedArray {
  const [ir, ig, ib] = rgb(ink)
  const p = paper ? rgb(paper) : null
  const out = new Uint8ClampedArray(b.width * b.height * 4)
  for (let i = 0; i < b.bits.length; i++) {
    const o = i * 4
    if (b.bits[i]) out.set([ir, ig, ib, 255], o)
    else if (p) out.set([p[0], p[1], p[2], 255], o)
  }
  return out
}

export type HalftoneShape = 'dot' | 'square' | 'line'
export type HalftoneOptions = GrayOptions & {
  /** The grid's spacing, in image px. Default 8. */
  cell?: number
  /** The grid's turn, in degrees. Default 45 (dots, squares) or 0 (lines). */
  angle?: number
  shape?: HalftoneShape
  /** The shapes' color. Default #000000. */
  ink?: string
  /** Darkness below this draws nothing, so pale areas stay clean. Default 0.04. */
  floor?: number
}

/** A photo as halftone shapes: one compound path in `ink`, in image px. */
export function halftone(image: ImageLike, o: HalftoneOptions = {}): InlayResult {
  const { width: w, height: h } = image
  const shape = o.shape ?? 'dot'
  // At most about 400,000 cells, so a large photo with a small cell can't build a path too long to hold.
  const cell = Math.max(2, Math.sqrt((w * h) / 400_000), finite(o.cell, 8))
  const angle = (finite(o.angle, shape === 'line' ? 0 : 45) * Math.PI) / 180
  const floor = finite(o.floor, 0.04)
  const dark = engraveGray(image, o)
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  // Grid (u, v) to image (x, y), around the image's center.
  const cx = w / 2
  const cy = h / 2
  const toImage = (u: number, v: number) => ({ x: cx + u * cos - v * sin, y: cy + u * sin + v * cos })
  // Mean darkness of a square of side `cell` around a point, sampled on a 3 × 3 grid.
  const sample = (x: number, y: number) => {
    let sum = 0
    let n = 0
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const sx = Math.floor(x + (i * cell) / 3)
        const sy = Math.floor(y + (j * cell) / 3)
        if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue
        sum += dark[sy * w + sx]
        n++
      }
    return n ? sum / n : 0
  }
  const reach = Math.ceil(Math.hypot(w, h) / 2 / cell) + 1
  const parts: string[] = []
  if (shape === 'line') {
    const step = cell / 2
    for (let r = -reach; r <= reach; r++) {
      const v = r * cell
      let top: string[] = []
      let bottom: string[] = []
      const flush = () => {
        if (top.length > 1) parts.push(`M${top.join('L')}L${bottom.reverse().join('L')}Z`)
        top = []
        bottom = []
      }
      for (let u = -reach * cell; u <= reach * cell; u += step) {
        const c = toImage(u, v)
        const d = c.x < 0 || c.y < 0 || c.x >= w || c.y >= h ? 0 : sample(c.x, c.y)
        if (d < floor) {
          flush()
          continue
        }
        // Half the line's thickness; full darkness fills the row.
        const t = (cell / 2) * Math.min(1, d)
        const a = toImage(u, v - t)
        const b = toImage(u, v + t)
        top.push(`${num(a.x)} ${num(a.y)}`)
        bottom.push(`${num(b.x)} ${num(b.y)}`)
      }
      flush()
    }
  } else {
    for (let r = -reach; r <= reach; r++)
      for (let q = -reach; q <= reach; q++) {
        const c = toImage(q * cell, r * cell)
        if (c.x < 0 || c.y < 0 || c.x >= w || c.y >= h) continue
        const d = sample(c.x, c.y)
        if (d < floor) continue
        // Area, not width, follows darkness: a dot covers d of its cell (radius cell·√(d/π)), growing a
        // little past that toward full darkness so black reaches the cell's corners (radius cell/√2) and fills solid.
        const t = Math.min(1, d)
        if (shape === 'dot') parts.push(circle(c.x, c.y, cell * Math.sqrt(t / Math.PI) * (1 + 0.2533 * t * t)))
        else parts.push(square(c.x, c.y, (cell / 2) * Math.sqrt(t), cos, sin))
      }
  }
  return { width: w, height: h, paths: parts.length ? [{ d: parts.join(''), fill: o.ink ?? '#000000' }] : [] }
}

/** A circle as four cubics (its arcs within 0.03% of the radius). */
function circle(x: number, y: number, r: number): string {
  const k = 0.5522847498 * r
  const p = (a: number, b: number) => `${num(a)} ${num(b)}`
  return (
    `M${p(x + r, y)}C${p(x + r, y + k)} ${p(x + k, y + r)} ${p(x, y + r)}` +
    `C${p(x - k, y + r)} ${p(x - r, y + k)} ${p(x - r, y)}` +
    `C${p(x - r, y - k)} ${p(x - k, y - r)} ${p(x, y - r)}` +
    `C${p(x + k, y - r)} ${p(x + r, y - k)} ${p(x + r, y)}Z`
  )
}

/** A square of half-side `s` around (x, y), turned with the grid. */
function square(x: number, y: number, s: number, cos: number, sin: number): string {
  const c = [[-s, -s], [s, -s], [s, s], [-s, s]].map(([u, v]) => `${num(x + u * cos - v * sin)} ${num(y + u * sin + v * cos)}`)
  return `M${c.join('L')}Z`
}

const num = (v: number) => String(Math.round(v * 100) / 100)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** An option's value, or its default when it is missing or not a finite number (an empty input's NaN). */
const finite = (v: number | undefined, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)

/** #rgb or #rrggbb as [r, g, b]; anything else is black. */
export function rgb(hex: string): [number, number, number] {
  let h = hex.trim().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, (c) => c + c)
  if (!/^[0-9a-f]{6}$/i.test(h)) return [0, 0, 0]
  const n = parseInt(h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
