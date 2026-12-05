/**
 * Removing the background, the same way in every look (prep.ts calls it with
 * the subject model's mask).
 *
 * The model's mask is soft and 320 px across: good at saying what the subject
 * is, poor at saying exactly where it ends. A drawing on a flat background
 * says where it ends itself, so there the background's colour decides the
 * edge and the mask only settles what colour can't: whether an area of that
 * colour inside the subject is a gap (between a bird's foot and its branch)
 * or part of it (the white bars on its wing).
 *
 * A photo has no such colour, and the mask is used as it is.
 */

export type Flat = { r: number; g: number; b: number; tol: number }

const diff = (rgba: ArrayLike<number>, o: number, bg: Flat) => Math.max(Math.abs(rgba[o] - bg.r), Math.abs(rgba[o + 1] - bg.g), Math.abs(rgba[o + 2] - bg.b))

/** How much of the image's edge must be one colour for the background to count as flat. */
const FLAT_EDGE = 0.9
/** A flat background's pixels are within this of its colour at least (JPEG noise is 3 to 7). */
const MIN_TOL = 6
const MAX_TOL = 16

/**
 * The background's colour when the image's edge is one flat colour, with the
 * tolerance its noise needs; null for a photo, or when the edge is transparent.
 */
export function flatBackground(rgba: ArrayLike<number>, width: number, height: number): Flat | null {
  const ring: number[] = []
  const step = Math.max(1, Math.floor((width + height) / 2000))
  for (let x = 0; x < width; x += step) ring.push(x, (height - 1) * width + x)
  for (let y = 0; y < height; y += step) ring.push(y * width, y * width + width - 1)
  const channel = (c: number) => {
    const v = ring.map((i) => rgba[i * 4 + c]).sort((a, b) => a - b)
    return v[v.length >> 1]
  }
  if (ring.some((i) => rgba[i * 4 + 3] < 128)) return null
  const bg = { r: channel(0), g: channel(1), b: channel(2), tol: 0 }
  const d = ring.map((i) => diff(rgba, i * 4, bg)).sort((a, b) => a - b)
  const noise = d[Math.floor(d.length * FLAT_EDGE)]
  if (noise > MAX_TOL / 2) return null
  return { ...bg, tol: Math.min(MAX_TOL, Math.max(MIN_TOL, noise * 2)) }
}

/** Scratch for `areas`, so a 12-megapixel image doesn't allocate it per call: 8 bytes a pixel. */
type Scratch = { label: Int32Array; stack: Int32Array }
const scratch = (n: number): Scratch => ({ label: new Int32Array(n), stack: new Int32Array(n) })

/** 4-connected areas of the pixels where `inside`: a label per pixel (0 outside) and each area's size, labels from 1. As sticker.ts's and inlay.ts's own in the package, which aren't exported. */
function areas(inside: Uint8Array, width: number, height: number, { label, stack }: Scratch = scratch(width * height)) {
  label.fill(0)
  const size = [0]
  for (let s = 0; s < inside.length; s++) {
    if (!inside[s] || label[s]) continue
    const id = size.length
    let top = 0
    let n = 0
    stack[top++] = s
    label[s] = id
    while (top) {
      const i = stack[--top]
      n++
      const x = i % width
      if (x > 0 && inside[i - 1] && !label[i - 1]) label[(stack[top++] = i - 1)] = id
      if (x < width - 1 && inside[i + 1] && !label[i + 1]) label[(stack[top++] = i + 1)] = id
      if (i >= width && inside[i - width] && !label[i - width]) label[(stack[top++] = i - width)] = id
      if (i < inside.length - width && inside[i + width] && !label[i + width]) label[(stack[top++] = i + width)] = id
    }
    size.push(n)
  }
  return { label, size }
}

/** Which areas touch the image's edge. */
function atEdge(label: Int32Array, count: number, width: number, height: number) {
  const edge = new Uint8Array(count)
  for (let x = 0; x < width; x++) edge[label[x]] = edge[label[(height - 1) * width + x]] = 1
  for (let y = 0; y < height; y++) edge[label[y * width]] = edge[label[y * width + width - 1]] = 1
  edge[0] = 0
  return edge
}

/**
 * The mask with its holes filled: anything it calls background that isn't
 * joined to the image's edge is subject after all. For "ignore holes" on a
 * photo, where there's no background colour to judge a hole by.
 */
export function fillHoles(mask: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const out = new Uint8Array(mask.length)
  for (let i = 0; i < mask.length; i++) out[i] = mask[i] < 128 ? 1 : 0
  const { label, size } = areas(out, width, height)
  const edge = atEdge(label, size.length, width, height)
  const filled = new Uint8ClampedArray(mask)
  for (let i = 0; i < mask.length; i++) if (label[i] && !edge[label[i]]) filled[i] = 255
  return filled
}

/** The part of the mask well inside the subject: no background within `by` pixels (a square's reach). */
export function deepInside(mask: Uint8ClampedArray, width: number, height: number, by: number): Uint8Array {
  let cur = new Uint8Array(mask.length)
  for (let i = 0; i < mask.length; i++) cur[i] = mask[i] >= 128 ? 1 : 0
  // A square erosion, a row pass then a column pass.
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
  ]) {
    const next = new Uint8Array(mask.length)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        let all = 1
        for (let k = -by; k <= by && all; k++) {
          const xx = x + k * dx
          const yy = y + k * dy
          if (xx < 0 || yy < 0 || xx >= width || yy >= height || !cur[yy * width + xx]) all = 0
        }
        next[y * width + x] = all
      }
    cur = next
  }
  return cur
}

/** A gap in the subject must be at least this wide (a share of the long edge) to be cut: smaller is noise in a pale area. */
const MIN_GAP = 0.004
/** The long edge the trace works at, at most: a gap is sized against this, not a scan's full size. */
const GAP_EDGE = 2048
/** And never fewer pixels than this, on a small image. */
const MIN_GAP_AREA = 16
/** How far into the subject its edge pixels are blends with the background, in pixels. */
const FRINGE = 2
/** A blend's colour is this near the line from the background to the subject (levels, or a share of that line's length). */
const BLEND_OFF = 12
const BLEND_SHARE = 0.06

/**
 * Whether the pixel at `o` is a mix of the background and the pixel at `from`:
 * on the line between their colours. A pale outline beside a dark fill is as
 * near the page as a blend would be, but off that line, and 2 px of it went.
 */
function blendOf(rgba: ArrayLike<number>, o: number, from: number, bg: Flat) {
  const v = [rgba[from] - bg.r, rgba[from + 1] - bg.g, rgba[from + 2] - bg.b]
  const p = [rgba[o] - bg.r, rgba[o + 1] - bg.g, rgba[o + 2] - bg.b]
  const length = Math.hypot(v[0], v[1], v[2])
  if (!length) return false
  const t = (p[0] * v[0] + p[1] * v[1] + p[2] * v[2]) / (length * length)
  const off = Math.hypot(p[0] - t * v[0], p[1] - t * v[1], p[2] - t * v[2])
  return off <= Math.max(BLEND_OFF, BLEND_SHARE * length)
}

/**
 * What's left of a drawing on a flat background, as alpha (0 or 255).
 *
 * - The background's colour joined to the image's edge goes, but it doesn't
 *   reach into the subject where `deep` (well inside the model's mask, at
 *   this size) says so: a white belly on a white page stays.
 * - An area of that colour the subject encloses is a gap, and goes too,
 *   unless most of it is `deep` or `ignoreHoles` is set.
 * - The subject's rim, where its pixels are blends of the background and
 *   the subject (anti-aliasing), loses the pixels that are more background
 *   than not, so no pale fringe is left to trace.
 */
export function cutFlat(rgba: ArrayLike<number>, width: number, height: number, bg: Flat, deep: ArrayLike<number> | null, ignoreHoles: boolean): Uint8ClampedArray {
  const n = width * height
  const near = new Uint8Array(n)
  for (let i = 0; i < n; i++) near[i] = diff(rgba, i * 4, bg) <= bg.tol ? 1 : 0
  const buffers = scratch(n)
  // The background proper: its colour, from the edge inwards, stopping where the subject is certain.
  const part = new Uint8Array(n)
  for (let i = 0; i < n; i++) part[i] = near[i] && !deep?.[i] ? 1 : 0
  const outer = areas(part, width, height, buffers)
  const outerEdge = atEdge(outer.label, outer.size.length, width, height)
  const cut = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (outerEdge[outer.label[i]]) cut[i] = 1
  if (!ignoreHoles) {
    // Gaps: the colour enclosed by the subject, where the model doesn't say it is subject.
    for (let i = 0; i < n; i++) part[i] = near[i] && !cut[i] ? 1 : 0
    const inner = areas(part, width, height, buffers)
    const sure = new Float64Array(inner.size.length)
    if (deep) for (let i = 0; i < n; i++) if (deep[i]) sure[inner.label[i]]++
    // Sized as the trace will see it: a letter's counter in a 4000 px scan is a gap, not noise.
    const least = Math.max(MIN_GAP_AREA, (MIN_GAP * Math.min(GAP_EDGE, Math.max(width, height))) ** 2)
    for (let i = 0; i < n; i++) {
      const id = inner.label[i]
      if (id && inner.size[id] >= least && sure[id] < inner.size[id] / 2) cut[i] = 1
    }
  }
  // The rim: a pixel beside the cut that is a blend of the background and the subject just inside it, and more background than not.
  for (let pass = 0; pass < FRINGE; pass++) {
    const more: number[] = []
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = y * width + x
        if (cut[i]) continue
        if (!((x > 0 && cut[i - 1]) || (x < width - 1 && cut[i + 1]) || (y > 0 && cut[i - width]) || (y < height - 1 && cut[i + width]))) continue
        if (deep?.[i]) continue
        let inside = 0
        let from = i
        for (let yy = Math.max(0, y - FRINGE); yy <= Math.min(height - 1, y + FRINGE); yy++)
          for (let xx = Math.max(0, x - FRINGE); xx <= Math.min(width - 1, x + FRINGE); xx++) {
            const j = yy * width + xx
            if (cut[j]) continue
            const d = diff(rgba, j * 4, bg)
            if (d > inside) (inside = d), (from = j)
          }
        if (diff(rgba, i * 4, bg) * 2 < inside && blendOf(rgba, i * 4, from * 4, bg)) more.push(i)
      }
    for (const i of more) cut[i] = 1
  }
  const alpha = new Uint8ClampedArray(n)
  for (let i = 0; i < n; i++) alpha[i] = cut[i] ? 0 : 255
  return alpha
}

/** How far inside the mask, in its own pixels, the subject is certain: about 2% of a 320 px mask. */
const DEEP = 6
/** The flat way needs the background's colour to cover this share of what the model calls background. */
const PAGE_SHARE = 0.9

/**
 * The alpha that removes a flat background, from the model's mask at its own
 * size, or null when the mask should be used as it is: the image's edge isn't
 * one colour (a photo), or it is but that colour is less than PAGE_SHARE of
 * what the model calls background. A product shot on white with a soft
 * shadow, or a photo in a white border, has a flat edge too, and colour
 * alone left the shadow and the whole photo.
 */
export function cutoutAlpha(rgba: ArrayLike<number>, width: number, height: number, mask: { data: Uint8ClampedArray; width: number; height: number }, ignoreHoles: boolean): Uint8ClampedArray | null {
  const flat = flatBackground(rgba, width, height)
  if (!flat) return null
  const at = (x: number, y: number) => Math.min(mask.height - 1, Math.floor((y * mask.height) / height)) * mask.width + Math.min(mask.width - 1, Math.floor((x * mask.width) / width))
  let behind = 0
  let page = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (mask.data[at(x, y)] < 128) {
        behind++
        if (diff(rgba, (y * width + x) * 4, flat) <= flat.tol) page++
      }
  if (page < PAGE_SHARE * behind) return null
  const small = deepInside(mask.data, mask.width, mask.height, DEEP)
  const deep = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) deep[y * width + x] = small[at(x, y)]
  return cutFlat(rgba, width, height, flat, deep, ignoreHoles)
}
