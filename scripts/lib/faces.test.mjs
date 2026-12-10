import { describe, expect, it } from 'vitest'
import { addTruth, isKept, K, pixelColor, renderCard, rgbOf, scoreFeature } from './detail-card.mjs'
import { buildFaceSheets, COLOR_NEAR, cropColor, deltaE, FACE, featureColor, isRightColor, loadMarks, markTruths, oklab, SHEET } from './faces.mjs'

describe('OKLab', () => {
  it('puts white at L 1 and black at 0, with no hue in grays', () => {
    expect(oklab([255, 255, 255])[0]).toBeCloseTo(1, 3)
    expect(oklab([0, 0, 0])[0]).toBeCloseTo(0, 6)
    const [, a, b] = oklab([128, 128, 128])
    expect(Math.hypot(a, b)).toBeLessThan(1e-4)
  })
  it('measures a blend landing on a green as far from a dark ink, and two picks of one dark as near', () => {
    expect(deltaE(rgbOf('#455d3f'), rgbOf('#231c12'))).toBeGreaterThan(0.15)
    expect(deltaE(rgbOf('#231c12'), rgbOf('#1e0800'))).toBeLessThan(COLOR_NEAR)
    expect(deltaE(rgbOf('#1b1b28'), rgbOf('#2b1d14'))).toBe(deltaE(rgbOf('#2b1d14'), rgbOf('#1b1b28')))
  })
})

describe('the face sheets', () => {
  it('are five skins of 184 features, the same every time', () => {
    const a = buildFaceSheets()
    expect(a.map((s) => s.id)).toEqual(FACE.skins.map((s) => s.id))
    expect(a.map((s) => s.feats.length)).toEqual([184, 184, 184, 184, 184])
    expect(buildFaceSheets().map((s) => s.svg)).toEqual(a.map((s) => s.svg))
    const ids = a.flatMap((s) => s.feats.map((f) => f.id))
    expect(new Set(ids).size).toBe(920)
    for (const f of a[0].feats) expect(Object.keys(f.tags).sort()).toEqual(['bg', 'kind', 'size', 'skin', 'variant'])
    // Every kind is there, eyes touching the outline and the hair included.
    expect(new Set(a[0].feats.map((f) => f.tags.kind))).toEqual(new Set(['eye', 'eye at outline', 'eye at hair', 'brow', 'mouth']))
  })
  it('keeps every feature of a perfect trace, in its own color; a third color is kept but wrong, and paint over it is lost', () => {
    const sheet = buildFaceSheets()[0]
    addTruth(sheet.feats, sheet)
    const big = renderCard(sheet.svg, K, sheet.width)
    expect(big.height).toBe(SHEET.height * K)
    const whole = pixelColor(big.data, big.width, K)
    const green = rgbOf(FACE.green)
    for (const f of sheet.feats) {
      expect(isKept(f, scoreFeature(f, whole, whole)), f.id).toBe(true)
      expect(isRightColor(f, featureColor(f, whole)), f.id).toBe(true)
      // The feature's own pixels in the green: still nearer the ink than the light skin, so kept, but the wrong color.
      const { x0, y0, W, mask } = f.truth
      const inMask = (X, Y) => mask[(Y - y0 * K) * W + (X - x0 * K)] && X >= x0 * K && X < x0 * K + W
      const greened = (X, Y) => (inMask(X, Y) ? green : whole(X, Y))
      expect(isKept(f, scoreFeature(f, greened, whole)), f.id).toBe(true)
      expect(featureColor(f, greened), f.id).toEqual(green)
      expect(isRightColor(f, featureColor(f, greened)), f.id).toBe(false)
      expect(isKept(f, scoreFeature(f, (X, Y) => (inMask(X, Y) ? f.bgRgb : whole(X, Y)), whole)), f.id).toBe(false)
    }
  })
})

describe('marks on an image', () => {
  // A 20 × 20 skin with a 2 × 2 dark eye at (5, 6) and a blend pixel beside it, nearer the skin.
  const skin = [240, 200, 150]
  const ink = [30, 10, 0]
  const data = new Uint8ClampedArray(20 * 20 * 4)
  for (let p = 0; p < 400; p++) data.set([...skin, 255], p * 4)
  for (const [x, y] of [[5, 6], [6, 6], [5, 7], [6, 7]]) data.set([...ink, 255], (y * 20 + x) * 4)
  data.set([170, 140, 100, 255], (6 * 20 + 7) * 4)
  const image = { ink: '#1e0a00', inks: ['#010000'], faces: [{ id: 'one', skin: '#f0c896', marks: { eye: [4, 5, 9, 9] } }] }
  const rgba = { width: 20, height: 20, data }

  it('takes the pixels of the box nearer the ink than the skin, framed 3 px round for judging', () => {
    const [f] = markTruths(image, rgba)
    expect(f.id).toBe('one/eye')
    expect(f.truth.area).toBe(4 * K * K)
    expect([f.truth.x0, f.truth.y0, f.truth.W / K, f.truth.H / K]).toEqual([1, 2, 11, 10])
  })
  it('keeps a mark drawn as it is, in its ink or one of the image’s other inks, and loses it painted over', () => {
    const [f] = markTruths(image, rgba)
    const clean = pixelColor(data, 20, 1)
    expect(isKept(f, scoreFeature(f, clean, clean))).toBe(true)
    expect(isRightColor(f, featureColor(f, clean))).toBe(true)
    expect(isRightColor(f, [1, 0, 0])).toBe(true)
    expect(isRightColor(f, rgbOf('#455d3f'))).toBe(false)
    expect(isKept(f, scoreFeature(f, () => skin, clean))).toBe(false)
  })
  it('reads a traced SVG over a crop, in the image’s own coordinates at K×', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" viewBox="0 0 80 40"><rect width="80" height="40" fill="#f0c896"/><rect x="20" y="10" width="4" height="4" fill="#1e0a00"/></svg>'
    // The image was 40 px wide; the SVG's units are half pixels. The dark square is pixels (10, 5) to (12, 7).
    const at = cropColor(svg, 40, [8, 4, 16, 10])
    expect(at(11 * K, 6 * K)).toEqual([30, 10, 0])
    expect(at(9 * K, 6 * K)).toEqual([240, 200, 150])
    expect(at(2 * K, 2 * K)).toBe(null)
  })
})

describe('the samples’ face marks', () => {
  it('are well formed: boxes the right way round, colors as hex, ids unique', () => {
    const { images } = loadMarks()
    const ids = []
    const hex = /^#[0-9a-f]{6}$/
    for (const image of images) {
      expect(image.ink).toMatch(hex)
      for (const fc of image.faces) {
        expect(fc.skin).toMatch(hex)
        if (fc.ink) expect(fc.ink).toMatch(hex)
        for (const [name, [x0, y0, x1, y1]] of Object.entries(fc.marks)) {
          ids.push(`${image.id}/${fc.id}/${name}`)
          expect(x1 > x0 && y1 > y0 && x0 >= 0 && y0 >= 0, `${fc.id}/${name}`).toBe(true)
        }
      }
    }
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.length).toBeGreaterThanOrEqual(50)
  })
})
