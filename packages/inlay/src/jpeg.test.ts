/**
 * The command line's JPEG decoder (bin/jpeg.mjs, #447), against the pixels sharp gives for the same files:
 * fixtures/jpeg/sharp.json has each one's size and the SHA-256 of its RGBA, from sharp 0.35.5's `.rotate().ensureAlpha().raw()`.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error: plain JS for Node, with no type declarations
import { decodeJpeg, isJpeg } from '../bin/jpeg.mjs'
import wanted from './fixtures/jpeg/sharp.json'

const read = (name: string) => readFileSync(new URL(name === 'rocket.jpg' ? `../../../scripts/fixtures/photos/${name}` : `./fixtures/jpeg/${name}`, import.meta.url))

describe('the JPEG decoder', () => {
  for (const [name, { width, height, sha256 }] of Object.entries(wanted))
    it(`reads ${name} to the same pixels as sharp`, () => {
      const image = decodeJpeg(read(name))
      expect([image.width, image.height]).toEqual([width, height])
      expect(createHash('sha256').update(image.data).digest('hex')).toBe(sha256)
    })

  it('knows a JPEG by its first bytes', () => {
    expect(isJpeg(read('gray.jpg'))).toBe(true)
    expect(isJpeg(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(false)
  })

  it('leaves CMYK to sharp', () => {
    expect(() => decodeJpeg(read('cmyk.jpg'))).toThrow(expect.objectContaining({ unsupported: 'CMYK' }))
  })

  it('refuses a header claiming more pixels than memory should hold', () => {
    const huge = Buffer.from(read('gray.jpg'))
    const frame = huge.indexOf(Buffer.from([0xff, 0xc0]))
    huge.writeUInt32BE(0xffffffff, frame + 5)
    expect(() => decodeJpeg(huge)).toThrow('too large (65535 × 65535 pixels)')
  })

  it('refuses a file cut short, wherever it ends', () => {
    const whole = read('420-progressive-restart.jpg')
    for (let end = 2; end < whole.length - 2; end += 37) expect(() => decodeJpeg(whole.subarray(0, end)), `${end} bytes`).toThrow(/JPEG/)
  })
})
