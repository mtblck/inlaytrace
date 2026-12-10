import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { addTruth, buildCard, isKept, K, pixelColor, renderCard, scoreFeature, SIZE } from './detail-card.mjs'
import { share, thinMask } from './thin.mjs'
import { woffToSfnt } from './woff.mjs'

/** A grey image `w` × `h`, with `paint(x, y)` giving each pixel's level. */
const grey = (w, h, paint) => {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([paint(x, y), paint(x, y), paint(x, y), 255], (y * w + x) * 4)
  return { width: w, height: h, data }
}

describe('thinMask', () => {
  const lineOf = (width) => grey(40, 40, (x) => (x >= 20 && x < 20 + width ? 0 : 255))
  it('marks a line 2 px wide as thin at both radii, and one 4 px wide only at the larger', () => {
    expect(thinMask(lineOf(2), 1)[20 * 40 + 20]).toBe(1)
    expect(thinMask(lineOf(2), 2)[20 * 40 + 20]).toBe(1)
    expect(thinMask(lineOf(4), 1)[20 * 40 + 21]).toBe(0)
    expect(thinMask(lineOf(4), 2)[20 * 40 + 21]).toBe(1)
  })
  it('leaves a wide block and a faint line alone', () => {
    expect(thinMask(lineOf(10), 2).some(Boolean)).toBe(false)
    expect(thinMask(grey(40, 40, (x) => (x === 20 ? 235 : 255)), 2).some(Boolean)).toBe(false)
  })
  it('counts the share of matched pixels inside a mask', () => {
    expect(share(Uint8Array.of(1, 0, 1, 1), Uint8Array.of(1, 1, 0, 1))).toEqual({ percent: 200 / 3, pixels: 3 })
  })
})

describe('woffToSfnt', () => {
  it('rebuilds the font a WOFF holds, with its tables in place', () => {
    const table = Buffer.from('hello world, hello world, hello world')
    const packed = deflateSync(table)
    const woff = Buffer.alloc(44 + 20 + packed.length)
    woff.write('wOFF', 0, 'latin1')
    woff.writeUInt32BE(0x00010000, 4)
    woff.writeUInt16BE(1, 12)
    woff.write('test', 44, 'latin1')
    woff.writeUInt32BE(64, 48)
    woff.writeUInt32BE(packed.length, 52)
    woff.writeUInt32BE(table.length, 56)
    packed.copy(woff, 64)
    const sfnt = woffToSfnt(woff)
    expect(sfnt.readUInt32BE(0)).toBe(0x00010000)
    expect(sfnt.toString('latin1', 12, 16)).toBe('test')
    const at = sfnt.readUInt32BE(20)
    expect(sfnt.subarray(at, at + table.length).equals(table)).toBe(true)
  })
  it('turns the repo font into a TrueType file', () => {
    const sfnt = woffToSfnt(readFileSync(new URL('../../apps/app/public/models/fonts/Roboto-400.woff', import.meta.url)))
    expect(sfnt.readUInt32BE(0)).toBe(0x00010000)
  })
})

describe('the feature card', () => {
  it('is 224 features, the same every time', () => {
    const a = buildCard()
    expect(a.feats).toHaveLength(224)
    expect(buildCard().svg).toBe(a.svg)
    expect(new Set(a.feats.map((f) => f.id)).size).toBe(224)
  })
  it('keeps every feature of a perfect trace, and loses a missing one', () => {
    const { svg, feats } = buildCard()
    addTruth(feats)
    const big = renderCard(svg, K)
    const whole = pixelColor(big.data, big.width, K)
    const probe = feats
    for (const f of probe) expect(isKept(f, scoreFeature(f, whole, whole)), f.id).toBe(true)
    // The same card with the features painted over by their backgrounds.
    for (const f of probe) expect(isKept(f, scoreFeature(f, () => f.bgRgb, whole)), f.id).toBe(false)
    expect(SIZE).toBe(800)
  })
})
