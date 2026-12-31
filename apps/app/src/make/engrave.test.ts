import { describe, expect, it } from 'vitest'
import { crc32 } from 'node:zlib'
import { engravePixels, forMaterial, packageOptions, withDpi, ENGRAVE_DEFAULTS } from './engrave'

/** A PNG's chunks, as [type, data]. */
function chunks(png: Uint8Array) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const out: { type: string; data: Uint8Array; crc: number }[] = []
  for (let at = 8; at + 12 <= png.length; ) {
    const len = view.getUint32(at)
    out.push({ type: String.fromCharCode(...png.subarray(at + 4, at + 8)), data: png.subarray(at + 8, at + 8 + len), crc: view.getUint32(at + 8 + len) })
    at += 12 + len
  }
  return out
}

function chunk(type: string, data: number[]) {
  const body = new Uint8Array([...type].map((c) => c.charCodeAt(0)).concat(data))
  const out = new Uint8Array(12 + data.length)
  const v = new DataView(out.buffer)
  v.setUint32(0, data.length)
  out.set(body, 4)
  v.setUint32(8 + data.length, crc32(body))
  return [...out]
}
const SIG = [137, 80, 78, 71, 13, 10, 26, 10]
const png = (...parts: number[][]) => new Uint8Array([...SIG, ...parts.flat()])
const IHDR = chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0, 0, 0])
const IEND = chunk('IEND', [])

describe('engraving files', () => {
  it('sizes the dithered file from its width in mm and the dpi, capped where a browser can’t draw it', () => {
    // 100 mm at 254 dpi is 1,000 px; the height follows the photo's shape.
    expect(engravePixels({ width: 100, dpi: 254 }, 400, 300)).toEqual({ width: 1000, height: 750, capped: false })
    const big = engravePixels({ width: 2000, dpi: 1200 }, 4000, 3000)
    expect(big.capped).toBe(true)
    expect(big.width * big.height).toBeLessThanOrEqual(16_777_216)
    expect(big.width / big.height).toBeCloseTo(4 / 3, 2)
    // An emptied field (NaN) is the smallest size, not a broken file.
    expect(engravePixels({ width: NaN, dpi: 254 }, 400, 400).width).toBe(50)
  })

  it('writes the dpi into the PNG right after IHDR, replacing any it had, with a correct checksum', () => {
    const out = withDpi(png(IHDR, chunk('pHYs', [0, 0, 11, 19, 0, 0, 11, 19, 1]), IEND), 254)
    const list = chunks(out)
    expect(list.map((c) => c.type)).toEqual(['IHDR', 'pHYs', 'IEND'])
    const phys = list[1]
    const v = new DataView(phys.data.buffer, phys.data.byteOffset, 9)
    // 254 dpi is 10,000 px per meter.
    expect([v.getUint32(0), v.getUint32(4), phys.data[8]]).toEqual([10000, 10000, 1])
    expect(phys.crc).toBe(crc32(new Uint8Array([112, 72, 89, 115, ...phys.data])))
  })

  it('leaves anything that isn’t a whole PNG as it was', () => {
    const notPng = new Uint8Array(40).fill(7)
    expect(withDpi(notPng, 300)).toBe(notPng)
    const cut = png(IHDR, IEND).subarray(0, 30)
    expect(withDpi(new Uint8Array(cut), 300)).toEqual(cut)
  })

  it('turns the burn around for materials that mark light, and hands the package its options', () => {
    expect(forMaterial(ENGRAVE_DEFAULTS, 'slate').invert).toBe(true)
    expect(forMaterial({ ...ENGRAVE_DEFAULTS, invert: true }, 'walnut').invert).toBe(false)
    expect(packageOptions({ ...ENGRAVE_DEFAULTS, style: 'atkinson' }, 4)).toMatchObject({ method: 'atkinson', contrast: 0.2 })
    // A 1 mm halftone cell at 4 px per mm is 4 px.
    expect(packageOptions({ ...ENGRAVE_DEFAULTS, style: 'lines', cell: 1 }, 4)).toMatchObject({ shape: 'line', cell: 4 })
  })
})
