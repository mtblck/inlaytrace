import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { encodeImage, type IFD } from 'utif2'
import { readTiff } from './tiff'

/** The drawing in scripts/fixtures/formats: 600 × 450 px, cream, a red disc left and a blue box right. */
const open = (name: string) => {
  const file = readFileSync(`scripts/fixtures/formats/${name}`)
  const { rgba, width, height } = readTiff(new Uint8Array(file).buffer)
  return { width, height, at: (x: number, y: number) => [...rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)] }
}
const near = (a: number[], b: number[], off: number) => a.forEach((v, c) => expect(Math.abs(v - b[c]), `${a} for ${b}`).toBeLessThanOrEqual(off))
const RED = [200, 30, 40, 255]
const BLUE = [20, 60, 160, 255]
const CREAM = [250, 240, 230, 255]

describe('readTiff', () => {
  it('reads LZW, JPEG and CMYK pictures in their colors', () => {
    for (const [name, off] of [['rgb-lzw.tif', 0], ['photo-jpeg.tif', 6], ['cmyk-lzw.tif', 6]] as const) {
      const t = open(name)
      expect([t.width, t.height]).toEqual([600, 450])
      near(t.at(150, 225), RED, off)
      near(t.at(450, 300), BLUE, off)
      near(t.at(2, 2), CREAM, off)
    }
  })

  it('reads a fax-compressed scan in black and white', () => {
    const t = open('scan-g4.tif')
    expect(t.at(450, 300)).toEqual([0, 0, 0, 255])
    expect(t.at(2, 2)).toEqual([255, 255, 255, 255])
  })

  it('turns a picture the way up its orientation says', () => {
    // Stored lying down: a quarter turn clockwise stands it up, so its left edge comes to the top.
    const t = open('rgb-zip-turned.tif')
    expect([t.width, t.height]).toEqual([450, 600])
    near(t.at(449 - 225, 150), RED, 0)
    near(t.at(449 - 300, 450), BLUE, 0)
  })

  it('says so when a file is compressed in a way it can’t read, or is no TIFF', () => {
    expect(() => open('zstd.tif')).toThrow('compressed in a way')
    expect(() => readTiff(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer)).toThrow('could not be read')
    expect(() => readTiff(new ArrayBuffer(0))).toThrow('could not be read')
  })

  it('takes a fourth channel for what the file says it is', () => {
    const page = (extra: number[] | undefined) => {
      const data = encodeImage(new Uint8Array([100, 50, 25, 128]), 1, 1, { ...(extra ? { t338: extra } : {}) } as unknown as IFD)
      return [...readTiff(data).rgba]
    }
    expect(page([2])).toEqual([100, 50, 25, 128])
    // Already multiplied by it: as macOS saves them.
    expect(page([1])).toEqual([199, 100, 50, 128])
    // A channel of its own, such as a spot color.
    expect(page([0])).toEqual([100, 50, 25, 255])
  })
})
