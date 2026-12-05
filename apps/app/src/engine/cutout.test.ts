import { describe, expect, it } from 'vitest'
import { cutFlat, cutoutAlpha, deepInside, fillHoles, flatBackground } from './cutout'

const W = 120
const H = 90
const PAGE = [251, 248, 241]
const NAVY = [9, 20, 44]
const PALE = [233, 231, 227]

/** A page with a navy ring on it: page colour inside the ring (a gap), and a pale disc beside it. */
function drawing(noise = 0) {
  const rgba = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const ring = Math.hypot(x - 40, y - 45)
      const disc = Math.hypot(x - 90, y - 45)
      const c = ring >= 14 && ring < 24 ? NAVY : disc < 16 ? PALE : PAGE
      const n = noise ? ((x * 7 + y * 13) % (2 * noise + 1)) - noise : 0
      rgba.set([c[0] + n, c[1] + n, c[2] + n, 255], (y * W + x) * 4)
    }
  return rgba
}
const at = (alpha: ArrayLike<number>, x: number, y: number) => alpha[y * W + x]

describe('flatBackground', () => {
  it('finds a flat page, noise and all, and not a photo’s edge', () => {
    const bg = flatBackground(drawing(3), W, H)!
    expect(Math.abs(bg.r - 251)).toBeLessThanOrEqual(3)
    expect(bg.tol).toBeGreaterThanOrEqual(6)
    const photo = new Uint8ClampedArray(W * H * 4)
    for (let i = 0; i < W * H; i++) photo.set([(i * 37) % 256, (i * 91) % 256, (i * 53) % 256, 255], i * 4)
    expect(flatBackground(photo, W, H)).toBeNull()
  })

  it('leaves an image with a transparent edge alone', () => {
    const rgba = drawing()
    rgba[3] = 0
    expect(flatBackground(rgba, W, H)).toBeNull()
  })
})

describe('cutFlat', () => {
  const rgba = drawing(2)
  const bg = flatBackground(rgba, W, H)!

  it('cuts the page along the drawing’s own edge, and keeps a pale fill that isn’t the page', () => {
    const alpha = cutFlat(rgba, W, H, bg, null, false)
    expect(at(alpha, 2, 2)).toBe(0)
    expect(at(alpha, 40, 26)).toBe(255) // the ring
    expect(at(alpha, 90, 45)).toBe(255) // the pale disc, 18 from the page
    expect(at(alpha, 104, 45)).toBe(255) // to its edge
    expect(at(alpha, 108, 45)).toBe(0)
  })

  it('cuts a gap the subject encloses, unless holes are ignored', () => {
    expect(at(cutFlat(rgba, W, H, bg, null, false), 40, 45)).toBe(0)
    expect(at(cutFlat(rgba, W, H, bg, null, true), 40, 45)).toBe(255)
  })

  it('keeps page-coloured areas the model is sure are subject', () => {
    // The model takes the ring's inside for subject: a white bar on a wing, not a gap.
    const deep = new Uint8Array(W * H)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.hypot(x - 40, y - 45) < 20) deep[y * W + x] = 1
    const alpha = cutFlat(rgba, W, H, bg, deep, false)
    expect(at(alpha, 40, 45)).toBe(255)
    expect(at(alpha, 2, 2)).toBe(0)
  })

  it('stops at the subject where it is the page’s colour with no outline', () => {
    // A page-coloured square in the middle, which only the model knows is subject.
    const blank = new Uint8ClampedArray(W * H * 4)
    for (let i = 0; i < W * H; i++) blank.set([...PAGE, 255], i * 4)
    const deep = new Uint8Array(W * H)
    for (let y = 30; y < 60; y++) for (let x = 40; x < 80; x++) deep[y * W + x] = 1
    const alpha = cutFlat(blank, W, H, flatBackground(blank, W, H)!, deep, false)
    expect(at(alpha, 60, 45)).toBe(255)
    expect(at(alpha, 10, 10)).toBe(0)
  })

  it('takes the blended rim with the page, so no pale fringe is left', () => {
    // A navy square whose edge pixels are 30% navy: more page than subject.
    const soft = new Uint8ClampedArray(W * H * 4)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const inside = x >= 40 && x < 80 && y >= 30 && y < 60
        const rim = !inside && x >= 39 && x <= 80 && y >= 29 && y <= 60
        const k = inside ? 1 : rim ? 0.3 : 0
        soft.set([PAGE[0] + (NAVY[0] - PAGE[0]) * k, PAGE[1] + (NAVY[1] - PAGE[1]) * k, PAGE[2] + (NAVY[2] - PAGE[2]) * k, 255], (y * W + x) * 4)
      }
    const alpha = cutFlat(soft, W, H, flatBackground(soft, W, H)!, null, false)
    expect(at(alpha, 39, 45)).toBe(0)
    expect(at(alpha, 40, 45)).toBe(255)
  })

  it('keeps a pale outline two pixels wide beside a dark fill: off the line from the page to the fill, it is no blend', () => {
    const outlined = new Uint8ClampedArray(W * H * 4)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const inside = x >= 40 && x < 80 && y >= 30 && y < 60
        const line = !inside && x >= 38 && x < 82 && y >= 28 && y < 62
        outlined.set([...(inside ? NAVY : line ? [200, 220, 255] : [255, 255, 255]), 255], (y * W + x) * 4)
      }
    const alpha = cutFlat(outlined, W, H, flatBackground(outlined, W, H)!, null, false)
    expect(at(alpha, 38, 45)).toBe(255)
    expect(at(alpha, 39, 45)).toBe(255)
    expect(at(alpha, 36, 45)).toBe(0)
  })

  it('sizes a gap as the trace sees it: a small counter in a large scan still goes', () => {
    // 3000 px wide: by its own size a gap would need 144 px²; this one is 100.
    const w = 3000
    const h = 40
    const big = new Uint8ClampedArray(w * h * 4).fill(255)
    for (let y = 10; y < 30; y++) for (let x = 100; x < 120; x++) if (!(x >= 105 && x < 115 && y >= 15 && y < 25)) big.set([0, 0, 0, 255], (y * w + x) * 4)
    const alpha = cutFlat(big, w, h, flatBackground(big, w, h)!, null, false)
    expect(alpha[20 * w + 110]).toBe(0)
    expect(alpha[12 * w + 110]).toBe(255)
  })

  it('doesn’t pit a pale area with specks of the page’s colour', () => {
    const pitted = drawing()
    pitted.set([...PAGE, 255], (45 * W + 90) * 4) // one page-coloured pixel in the disc
    expect(at(cutFlat(pitted, W, H, flatBackground(pitted, W, H)!, null, false), 90, 45)).toBe(255)
  })
})

describe('the model’s mask', () => {
  const mask = new Uint8ClampedArray(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) mask[y * W + x] = x >= 20 && x < 100 && y >= 20 && y < 70 && !(x >= 50 && x < 60 && y >= 40 && y < 50) ? 255 : 0

  it('fills holes, and only holes', () => {
    const filled = fillHoles(mask, W, H)
    expect(at(filled, 55, 45)).toBe(255)
    expect(at(filled, 5, 5)).toBe(0)
    expect(at(filled, 30, 30)).toBe(255)
  })

  it('is certain only well inside', () => {
    const deep = deepInside(mask, W, H, 4)
    expect(at(deep, 30, 30)).toBe(1)
    expect(at(deep, 22, 30)).toBe(0) // 2 px from the edge
    expect(at(deep, 47, 45)).toBe(0) // 3 px from the hole
    expect(at(deep, 5, 5)).toBe(0)
  })
})

describe('cutoutAlpha: from the model’s mask at its own size', () => {
  // A mask 32 × 16 for the 120 × 90 drawing: the ring and the disc, roughly, as the model would give them.
  const MW = 32
  const MH = 16
  const maskOf = (subject: (x: number, y: number) => boolean) => {
    const data = new Uint8ClampedArray(MW * MH)
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) data[y * MW + x] = subject(((x + 0.5) * W) / MW, ((y + 0.5) * H) / MH) ? 255 : 0
    return { data, width: MW, height: MH }
  }
  const rough = maskOf((x, y) => Math.hypot(x - 40, y - 45) < 26 || Math.hypot(x - 90, y - 45) < 18)

  it('cuts a drawing by its page, mapping the mask’s columns and rows to the image’s', () => {
    const alpha = cutoutAlpha(drawing(2), W, H, rough, false)!
    expect(at(alpha, 2, 2)).toBe(0)
    expect(at(alpha, 40, 26)).toBe(255)
    expect(at(alpha, 90, 45)).toBe(255)
    expect(at(alpha, 40, 45)).toBe(0) // the gap in the ring: the mask isn't deep there at this size
  })

  it('passes Ignore holes on', () => {
    expect(at(cutoutAlpha(drawing(2), W, H, rough, true)!, 40, 45)).toBe(255)
  })

  it('protects what is deep in the mask, by the mask’s own geometry', () => {
    // A mask sure of the left half only: a page-coloured area there stays, the same area on the right goes.
    const blank = new Uint8ClampedArray(W * H * 4)
    for (let i = 0; i < W * H; i++) blank.set([...PAGE, 255], i * 4)
    for (let y = 0; y < H; y++) for (const x of [0, W - 1]) blank.set([...PAGE, 255], (y * W + x) * 4)
    const big = { data: new Uint8ClampedArray(320 * 320), width: 320, height: 320 }
    for (let y = 60; y < 260; y++) for (let x = 20; x < 30; x++) big.data[y * 320 + x] = 255
    // Too little of the image for the page test to matter; the strip is 10 px wide, so nothing is 6 px deep.
    expect(at(cutoutAlpha(blank, W, H, big, false)!, 9, 45)).toBe(0)
    for (let y = 60; y < 260; y++) for (let x = 20; x < 150; x++) big.data[y * 320 + x] = 255
    const alpha = cutoutAlpha(blank, W, H, big, false)!
    expect(at(alpha, 30, 45)).toBe(255)
    expect(at(alpha, 100, 45)).toBe(0)
  })

  it('leaves a photo to the mask: no flat edge, or a flat edge the model’s background isn’t made of', () => {
    const photo = new Uint8ClampedArray(W * H * 4)
    for (let i = 0; i < W * H; i++) photo.set([(i * 37) % 256, (i * 91) % 256, (i * 53) % 256, 255], i * 4)
    expect(cutoutAlpha(photo, W, H, rough, false)).toBeNull()
    // The same photo in a white border: the edge is flat, but most of what the model calls background is photo.
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < 6 || y < 6 || x >= W - 6 || y >= H - 6) photo.set([255, 255, 255, 255], (y * W + x) * 4)
    expect(cutoutAlpha(photo, W, H, rough, false)).toBeNull()
    // A product on white with a soft shadow: a seventh of the background is shadow, not page.
    const shot = drawing()
    for (let y = 70; y < 88; y++) for (let x = 10; x < 110; x++) shot.set([190, 190, 190, 255], (y * W + x) * 4)
    expect(cutoutAlpha(shot, W, H, rough, false)).toBeNull()
  })
})
