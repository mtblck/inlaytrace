/**
 * TIFFs, which no browser but Safari opens: read in the page by utif2 (Photopea's reader, MIT), loaded only when one
 * is opened. Scans, Photoshop's and Preview's files: see docs/adr/0015.
 */
import { decode, decodeImage, toRGBA8, type IFD } from 'utif2'

/** The compressions utif2 reads: none, fax, LZW, JPEG, deflate, PackBits. It passes over any other and leaves the picture black. */
const COMPRESSIONS = [1, 2, 3, 4, 5, 6, 7, 8, 32773, 32946]
/**
 * The largest TIFF read (an A3 page scanned at 600 dpi is 70 million pixels). Reading one takes several copies of the
 * picture at once: 2 to 3 GB at this size, measured in Chromium, where a tab may run out at about 4.
 */
const MOST_PIXELS = 100_000_000

const tag = (page: IFD, id: number): number | undefined => (page[`t${id}`] as number[] | undefined)?.[0]

/** A TIFF's first page as RGBA (straight alpha), stored the way up it is shown. Throws with a message for the reader. */
export function readTiff(buffer: ArrayBuffer): { rgba: Uint8ClampedArray<ArrayBuffer>; width: number; height: number } {
  let page: IFD | undefined
  try {
    // A page that is only data about the file has no size.
    page = decode(buffer).find((p) => tag(p, 256) && tag(p, 257))
  } catch {
    // Not a TIFF, or cut short.
  }
  if (!page) throw new Error('That TIFF could not be read. It may be damaged.')
  if (!COMPRESSIONS.includes(tag(page, 259) ?? 1)) throw new Error('That TIFF is compressed in a way this can’t read. Save it with LZW, ZIP or no compression, or as a PNG.')
  if (tag(page, 256)! * tag(page, 257)! > MOST_PIXELS)
    throw new Error(`That TIFF is too large to open here: it is ${tag(page, 256)} × ${tag(page, 257)} px, and the most is ${MOST_PIXELS / 1e6} megapixels. Save a smaller copy.`)
  let px: Uint8Array
  try {
    decodeImage(buffer, page)
    px = toRGBA8(page)
  } catch {
    throw new Error('That TIFF could not be read. It may be damaged or of a kind this can’t open. A PNG copy will work.')
  }
  const { width, height } = page
  const rgba = new Uint8ClampedArray(px.buffer as ArrayBuffer) // The same memory: toRGBA8 made it for this.
  // What a fourth channel of an RGB picture is: 1, transparency the color is already multiplied by; 2, transparency as
  // here; anything else is a channel of its own (a spot color), not transparency.
  const extra = tag(page, 338)
  if (tag(page, 262) === 2 && (tag(page, 277) ?? 3) >= 4 && extra !== 2)
    for (let i = 0; i < rgba.length; i += 4) {
      const a = rgba[i + 3]
      if (extra !== 1) rgba[i + 3] = 255
      else if (a) for (let c = 0; c < 3; c++) rgba[i + c] = (rgba[i + c] * 255) / a
    }
  return upright(rgba, width, height, tag(page, 274) ?? 1)
}

/** The picture turned and flipped as its orientation tag (1 to 8, as in a JPEG's Exif) says it is shown. */
function upright(rgba: Uint8ClampedArray<ArrayBuffer>, width: number, height: number, orientation: number) {
  if (!(orientation >= 2 && orientation <= 8)) return { rgba, width, height }
  const turned = orientation >= 5
  const [w, h] = turned ? [height, width] : [width, height]
  const from = new Uint32Array(rgba.buffer)
  const to = new Uint32Array(w * h)
  // From the right in 2, 3, 7, 8 and from the bottom in 3, 4, 6, 7, in the stored picture's own directions.
  const flipX = [2, 3, 7, 8].includes(orientation)
  const flipY = [3, 4, 6, 7].includes(orientation)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [sx, sy] = turned ? [y, x] : [x, y]
      to[y * w + x] = from[(flipY ? height - 1 - sy : sy) * width + (flipX ? width - 1 - sx : sx)]
    }
  return { rgba: new Uint8ClampedArray(to.buffer), width: w, height: h }
}
