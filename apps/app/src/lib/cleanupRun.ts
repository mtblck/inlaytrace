/**
 * Clean up in the browser: the original's pixels at clean-up size, the list
 * replayed onto them, and the result as a Source for the tracer or a PNG to
 * download. Loaded with Clean up (dynamic import), like the replay itself.
 */
import { CLEANUP_MAX_EDGE, isDetailTool, type CleanupOp, type Img, type MaskStroke } from './cleanup'
import { applyMaskStrokes, maskStrokes, replay } from './cleanupPixels'
import type { Source } from './image'

/** The size clean-up works at: the original's, with the long edge at most 2048 px. */
function cleanupSize({ width: w, height: h }: { width: number; height: number }) {
  const scale = Math.min(1, CLEANUP_MAX_EDGE / Math.max(w, h))
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) }
}

/** The original at clean-up size, once per image. */
const originals = new WeakMap<ImageBitmap, Img>()
export function originalPixels(source: Source): Img {
  let img = originals.get(source.bitmap)
  if (!img) {
    const { width, height } = cleanupSize(source.bitmap)
    const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source.bitmap, 0, 0, width, height)
    img = { rgba: ctx.getImageData(0, 0, width, height).data, width, height }
    originals.set(source.bitmap, img)
  }
  return img
}

/**
 * The cleaned pixels. The last few results are kept, so the preview and the
 * trace share one replay, and a list that only adds to one of them (a new
 * stroke) replays just what it adds.
 */
const KEEP = 4
const recent: { bitmap: ImageBitmap; ops: CleanupOp[]; key: string; img: Img }[] = []
const sameOp = (a: CleanupOp, b: CleanupOp) => a === b || JSON.stringify(a) === JSON.stringify(b)
export function cleanedPixels(source: Source, ops: CleanupOp[]): Img {
  // The same list again (most calls) is found without writing out its strokes.
  const same = recent.find((r) => r.bitmap === source.bitmap && r.ops === ops)
  if (same) return same.img
  const key = JSON.stringify(ops)
  const hit = recent.find((r) => r.bitmap === source.bitmap && r.key === key)
  if (hit) return hit.img
  let from = 0
  let start = originalPixels(source)
  for (const r of recent)
    if (r.bitmap === source.bitmap && r.ops.length > from && r.ops.length < ops.length && r.ops.every((o, i) => sameOp(o, ops[i]))) {
      from = r.ops.length
      start = r.img
    }
  const img = replay(start, ops.slice(from))
  // Only this image's results are kept: another image's go with it.
  const mine = recent.filter((r) => r.bitmap === source.bitmap).slice(0, KEEP - 1)
  recent.splice(0, recent.length, { bitmap: source.bitmap, ops, key, img }, ...mine)
  return img
}

const toImageData = (img: Img) => new ImageData(img.rgba as Uint8ClampedArray<ArrayBuffer>, img.width, img.height)

export async function pngOf(img: Img): Promise<Blob> {
  const canvas = new OffscreenCanvas(img.width, img.height)
  canvas.getContext('2d')!.putImageData(toImageData(img), 0, 0)
  return canvas.convertToBlob({ type: 'image/png' })
}

/**
 * The cleaned image as the Source the tracer takes. Its "original" size is
 * the cleaned size in the original's pixels, so 100% zoom and the export's
 * default size still mean the file's own scale after a crop.
 */
export async function cleanedSource(source: Source, ops: CleanupOp[]): Promise<Source> {
  const img = cleanedPixels(source, ops)
  const [bitmap, blob] = await Promise.all([createImageBitmap(toImageData(img)), pngOf(img)])
  const k = source.originalWidth / originalPixels(source).width
  return { name: source.name, url: URL.createObjectURL(blob), originalWidth: Math.round(img.width * k), originalHeight: Math.round(img.height * k), bitmap }
}

/**
 * Background removal's result (`rgba`, `width` × `height`) with the list's
 * Keep and Remove strokes laid over its alpha (#204), carried through the
 * list's later crops and turns. `source` is the original, whose proportions
 * the list started from. A copy; the result as it came stays as it was.
 * With `detail`, the Detail strokes take alpha away and Less detail brings it
 * back instead: over `plainMask`, what's left shows the area traced at 2×. Hard-edged, as the area is.
 */
export function withMaskStrokes(rgba: Uint8ClampedArray, width: number, height: number, source: Source, ops: CleanupOp[], detail = false): Uint8ClampedArray {
  const strokes = detail ? detailStrokes(source, ops).map((o) => ({ ...o, tool: o.tool === 'detail' ? ('remove' as const) : ('keep' as const), hardness: 1 })) : backgroundStrokes(source, ops)
  if (!strokes.length) return rgba
  const out = rgba.slice()
  applyMaskStrokes(out, width, height, strokes)
  return out
}

const strokesOf = (source: Source, ops: CleanupOp[]) => {
  const size = cleanupSize(source.bitmap)
  return maskStrokes(ops, size.width, size.height)
}
const backgroundStrokes = (source: Source, ops: CleanupOp[]) => strokesOf(source, ops).filter((o) => !isDetailTool(o.tool))
/** The list's Detail and Less detail strokes, carried into fractions of the image it ends with. */
export const detailStrokes = (source: Source, ops: CleanupOp[]): MaskStroke[] => strokesOf(source, ops).filter((o) => isDetailTool(o.tool))

/** An opaque mask the size of `img`, for Detail's tint (`withMaskStrokes` with `detail`). One per image. */
const plain = new WeakMap<Img, Img>()
export function plainMask(img: Img): Img {
  let m = plain.get(img)
  if (!m) plain.set(img, (m = { rgba: new Uint8ClampedArray(img.width * img.height * 4).fill(255), width: img.width, height: img.height }))
  return m
}
