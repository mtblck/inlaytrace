/**
 * Flat outline illustrations: thin mid-blue outlines on white, shapes filled
 * with pale tints of the same blue, saved lossily (so each stroke pixel is one
 * of two shades of its ink). A sinking-ship illustration like this traced as
 * almost nothing with Logo: the strokes dissolved into the paper, the pale
 * fills were never in the palette, a letter stem collapsed to a line, and
 * Line art's fixed threshold broke every stroke.
 */
import { describe, expect, it } from 'vitest'
import { fitChain, pointAt, type Cubic } from './fit'
import { parsePath, type Pt } from './path'
import { oklab, peakPalette, type Rgb } from './palette'
import { traceInlay } from './inlay'

const W = 320
const H = 200
const WHITE: Rgb = [255, 255, 255]
const PALE: Rgb = [239, 245, 250] // 0.03 from white in OKLab
const TINT: Rgb = [211, 229, 241]
// Two shades of the ink, as lossy compression leaves a thin stroke: 0.08 apart in OKLab.
const INK: Rgb = [86, 140, 182]
const DARK: Rgb = [60, 108, 140]

/** A deterministic 0–1 hash of a pixel, for the shade each stroke pixel gets. */
const hash = (x: number, y: number) => {
  let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
  return (h & 0xffff) / 0xffff
}

type Shape = 'stroke' | 'pale' | 'tint' | null
/** What's at a point: a moon (pale disc, no outline), a hull (pale, outlined), a striped funnel, a stem and a dash. */
function at(x: number, y: number): Shape {
  const ring = Math.hypot(x - 230, y - 70)
  if (ring < 45) return 'pale'
  // Hull: a 120 × 70 box outlined 3 px wide, filled pale, with a tinted band.
  if (x >= 30 && x < 150 && y >= 90 && y < 160) {
    if (x < 33 || x >= 147 || y < 93 || y >= 157) return 'stroke'
    return y >= 120 && y < 135 ? 'tint' : 'pale'
  }
  if (x >= 200 && x < 203 && y >= 140 && y < 157) return 'stroke' // a letter stem, 3 × 17
  if (x >= 220 && x < 240 && y >= 170 && y < 173) return 'stroke' // a dash, 20 × 3
  return null
}

function image() {
  const px = new Uint8Array(W * H * 4)
  const mask: Record<'stroke' | 'pale' | 'tint', number> = { stroke: 0, pale: 0, tint: 0 }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const acc = [0, 0, 0]
      for (let sy = 0; sy < 4; sy++)
        for (let sx = 0; sx < 4; sx++) {
          const s = at(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4)
          const c = s === 'stroke' ? (hash(x, y) < 0.5 ? INK : DARK) : s === 'pale' ? PALE : s === 'tint' ? TINT : WHITE
          for (let k = 0; k < 3; k++) acc[k] += c[k]
        }
      px.set([...acc.map((v) => Math.round(v / 16)), 255], (y * W + x) * 4)
      const s = at(x + 0.5, y + 0.5)
      if (s) mask[s]++
    }
  return { px, mask }
}

/** Area of a path (outline minus holes), with curves sampled finely. */
function area(d: string) {
  let total = 0
  for (const s of parsePath(d)) {
    const pts: Pt[] = []
    s.nodes.forEach((n, i) => {
      const m = s.nodes[(i + 1) % s.nodes.length]
      const c: Cubic = [n, n.out ?? n, m.in ?? m, m]
      for (let k = 0; k < 16; k++) pts.push(pointAt(c, k / 16))
    })
    for (let i = 0; i < pts.length; i++) total += pts[i].x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * pts[i].y
  }
  return Math.abs(total / 2)
}

const pathsOf = (svg: string) => [...svg.matchAll(/<path d="([^"]*)" fill="([^"]*)"/g)].map((m) => ({ d: m[1], fill: m[2] }))
const rgbOf = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const near = (hex: string, c: Rgb, within: number) => {
  const a = oklab(rgbOf(hex))
  const b = oklab(c)
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < within
}
/** Total area of the paths whose fill is within `within` of `c`. */
const areaNear = (svg: string, c: Rgb, within = 0.06) =>
  pathsOf(svg)
    .filter((p) => near(p.fill, c, within))
    .reduce((s, p) => s + area(p.d), 0)

const { px, mask } = image()
const LOGO = { speckle: 8, tolerance: 1, cornerAngle: 45, shapes: true }

describe('flat outline illustrations', () => {
  it('finds the pale fills by their flatness, given the width', () => {
    const palette = peakPalette(px, 8, { width: W })
    expect(palette.some((c) => near(c, PALE, 0.012))).toBe(true)
    expect(palette.some((c) => near(c, TINT, 0.012))).toBe(true)
    // Without the width there's no telling a fill from an edge, so the pale fill stays out.
    expect(peakPalette(px, 8).some((c) => near(c, PALE, 0.012))).toBe(false)
    // Nothing that is only ever an anti-aliased edge between ink and paper.
    for (const c of palette) expect([WHITE, PALE, TINT, INK, DARK].some((k) => near(c, k, 0.03))).toBe(true)
  })

  it('keeps thin strokes of two shades whole, and the fills', () => {
    const svg = traceInlay(px, W, H, { ...LOGO, mode: 'palette', palette: peakPalette(px, 8, { width: W }) })
    const ink = areaNear(svg, INK, 0.03) + areaNear(svg, DARK, 0.03)
    // The strokes, not the paper they mostly touch: within 15% of their true area.
    expect(ink).toBeGreaterThan(0.85 * mask.stroke)
    expect(ink).toBeLessThan(1.15 * mask.stroke)
    expect(areaNear(svg, PALE, 0.015)).toBeGreaterThan(0.9 * mask.pale)
    expect(areaNear(svg, TINT, 0.015)).toBeGreaterThan(0.85 * mask.tint)
  })

  it('keeps a letter stem whole through speck clean-up', () => {
    const svg = traceInlay(px, W, H, { ...LOGO, speckle: 4, mode: 'palette', palette: peakPalette(px, 8, { width: W }) })
    const stem = pathsOf(svg).find((p) => parsePath(p.d).some((s) => s.nodes.every((n) => n.x > 196 && n.x < 207 && n.y > 135 && n.y < 162)))
    expect(stem).toBeDefined()
    expect(area(stem!.d)).toBeGreaterThan(0.7 * 3 * 17)
  })

  it("traces mid-blue line art whole with the image's own threshold", () => {
    const ink = (threshold: number | 'auto') =>
      pathsOf(traceInlay(px, W, H, { ...LOGO, speckle: 6, mode: 'binary', threshold })).reduce((s, p) => s + area(p.d), 0)
    // The lighter shade's luminance is 129: a fixed 128 sits right on it.
    expect(ink(128)).toBeLessThan(0.8 * mask.stroke)
    expect(ink('auto')).toBeGreaterThan(0.9 * mask.stroke)
    expect(ink('auto')).toBeLessThan(1.3 * mask.stroke)
  })
})

describe('the edges of those fixes', () => {
  /** A w × h image painted per pixel, no anti-aliasing. */
  const flat = (w: number, h: number, paint: (x: number, y: number) => Rgb) => {
    const out = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set([...paint(x, y), 255], (y * w + x) * 4)
    return out
  }

  it('folds a stem banded in two shades into one, not swapping them back and forth', () => {
    // Columns DARK | INK | DARK, 180 px tall: three slivers side by side.
    const img = flat(40, 200, (x, y) => (y >= 10 && y < 190 && x >= 19 && x < 22 ? (x === 20 ? INK : DARK) : WHITE))
    const svg = traceInlay(img, 40, 200, { ...LOGO, mode: 'palette', palette: ['#ffffff', '#568cb6', '#3c6c8c'] })
    expect(pathsOf(svg).filter((p) => p.fill !== '#ffffff')).toHaveLength(1)
  })

  it('keeps a plentiful color that is never flat: 1 px gray rules beside black', () => {
    const img = flat(100, 100, (x, y) => (x < 30 && y < 30 ? [0, 0, 0] : y % 4 === 0 && y > 40 ? [120, 120, 120] : WHITE))
    expect(peakPalette(img, 8, { width: 100 })).toContain('#787878')
  })

  it("doesn't split a blank, noisy page into ink and paper", () => {
    const img = flat(100, 100, (x, y) => {
      const v = 228 + Math.round(hash(x, y) * 14)
      return [v, v, v]
    })
    expect(pathsOf(traceInlay(img, 100, 100, { ...LOGO, mode: 'binary', threshold: 'auto' }))).toHaveLength(0)
  })

  it("adds no tints for a photo's smooth dark shades, which are flat too", () => {
    const img = flat(200, 200, (x) => [20 + (x >> 2), 30 + (x >> 2), 60 + (x >> 1)])
    expect(peakPalette(img, 16, { width: 200 })).toEqual(peakPalette(img, 16))
  })

  it("doesn't take a blurred edge's shade for a color in an image enlarged 2×", () => {
    // A dark outline beside yellow, with 3 px dabs of their blend along the border: as large as a blurred
    // edge's band gets when the picture is enlarged 2×, and each has one pixel that matches its neighbors.
    const DARK_INK: Rgb = [35, 28, 18]
    const YELLOW: Rgb = [237, 187, 60]
    const BLEND: Rgb = [136, 108, 39]
    const img = flat(200, 200, (x, y) => (x >= 99 && x < 102 && y % 12 < 3 ? BLEND : x < 100 ? DARK_INK : YELLOW))
    expect(peakPalette(img, 8, { width: 200 }).some((c) => near(c, BLEND, 0.01))).toBe(true)
    expect(peakPalette(img, 8, { width: 200, scale: 2 }).some((c) => near(c, BLEND, 0.01))).toBe(false)
  })

  it('keeps a flat gray close to a picked blue-gray, given the width', () => {
    // A truck logo: navy body, a blue-grey cab panel, neutral-grey grille bars 0.057 from the cab, on white.
    const NAVY: Rgb = [22, 33, 51]
    const CAB: Rgb = [69, 76, 93]
    const BAR: Rgb = [90, 90, 95]
    const img = flat(200, 200, (x, y) => {
      if (x < 10 || x >= 190 || y < 10 || y >= 190) return WHITE
      if (x >= 120 && y >= 30 && y < 170) return CAB
      return x >= 30 && x < 100 && y % 12 >= 6 ? BAR : NAVY
    })
    expect(peakPalette(img, 8).some((c) => near(c, BAR, 0.01))).toBe(false)
    expect(peakPalette(img, 8, { width: 200 }).some((c) => near(c, BAR, 0.01))).toBe(true)
  })

  it('keeps a tiny solid color of its own on a drawing that is mostly paper, but not a blend that size', () => {
    // White paper with a pink glaze, one 5×5 purple sprinkle (0.04% of the image, under minDetail) and one 5×5 dab
    // of pink half mixed into white, as large: the sprinkle is a color of the drawing, the dab only a blend.
    const PINK: Rgb = [236, 114, 156]
    const PURPLE: Rgb = [196, 67, 211]
    const MIX: Rgb = [246, 185, 206]
    const img = flat(300, 200, (x, y) =>
      x >= 150 && x < 155 && y >= 100 && y < 105 ? PURPLE : x >= 40 && x < 45 && y >= 20 && y < 25 ? MIX : x >= 100 && x < 260 && y >= 60 && y < 160 ? PINK : WHITE,
    )
    const palette = peakPalette(img, 24, { width: 300 })
    expect(palette.some((c) => near(c, PURPLE, 0.01))).toBe(true)
    expect(palette.some((c) => near(c, MIX, 0.03))).toBe(false)
    // Without the width there is no telling solid from edge, and the walk stops at minDetail as before.
    expect(peakPalette(img, 24).some((c) => near(c, PURPLE, 0.01))).toBe(false)
  })

  it('keeps a fill that lies on the line between two others, when nothing lies between it and them', () => {
    // A still life's greens: an olive leaf too near the bush behind it to be picked by weight, and on the line
    // between a light green and a mid green leaf, so it read as a shade of their ramp.
    const DARK: Rgb = [45, 77, 41]
    const LIGHT: Rgb = [125, 149, 68]
    const BUSH: Rgb = [91, 125, 89]
    const MID: Rgb = [72, 96, 38]
    const OLIVE: Rgb = [102, 122, 44]
    const leaves = (last: (x: number) => Rgb) =>
      flat(200, 200, (x, y) => (x < 10 || x >= 190 || y < 10 || y >= 190 ? WHITE : y < 50 ? DARK : y < 90 ? LIGHT : y < 130 ? BUSH : y < 160 ? MID : last(x)))
    expect(peakPalette(leaves(() => OLIVE), 8, { width: 200 }).some((c) => near(c, OLIVE, 0.01))).toBe(true)
    // A ramp from one leaf's green to the other's has every shade between them, and adds none.
    const ramp = leaves((x) => [0, 1, 2].map((k) => Math.round(MID[k] + ((LIGHT[k] - MID[k]) * (x - 10)) / 180)) as Rgb)
    expect(peakPalette(ramp, 8, { width: 200 }).length).toBe(5)
  })

  it('picks a fill closer than a close fill when it is a peak of its own', () => {
    // A still life's light leaves, 0.035 from its stems' green: drawn in the stems' bluer green until picked.
    const STEM: Rgb = [125, 149, 68]
    const LEAF: Rgb = [140, 154, 53]
    const DARK: Rgb = [45, 77, 41]
    const noisy = (c: Rgb, x: number, y: number): Rgb => {
      const n = Math.round(4 * hash(x, y) - 2)
      return [c[0] + n, c[1] + n, c[2] + n]
    }
    const two = flat(200, 200, (x, y) => (x < 10 || x >= 190 || y < 10 || y >= 190 ? WHITE : y < 70 ? DARK : noisy(y < 130 ? STEM : LEAF, x, y)))
    const picked = peakPalette(two, 8, { width: 200 })
    expect(picked.some((c) => near(c, STEM, 0.012)) && picked.some((c) => near(c, LEAF, 0.012))).toBe(true)
    // One fill whose noise spreads as far has no valley in it, and stays one color.
    const one = flat(200, 200, (x, y) => {
      if (x < 10 || x >= 190 || y < 10 || y >= 190) return WHITE
      if (y < 70) return DARK
      const t = hash(x, y)
      return [0, 1, 2].map((k) => Math.round(STEM[k] + (LEAF[k] - STEM[k]) * t)) as Rgb
    })
    expect(peakPalette(one, 8, { width: 200 }).length).toBe(3)
  })

  it('picks a small fill close to a larger one when it is a peak of its own', () => {
    // A still life's soil, 0.067 from its darkest green and 0.14% of the image: drawn dark green until picked.
    const DARK: Rgb = [45, 77, 41]
    const SOIL: Rgb = [75, 59, 29]
    const noisy = (c: Rgb, x: number, y: number): Rgb => {
      const n = Math.round(4 * hash(x, y) - 2)
      return [c[0] + n, c[1] + n, c[2] + n]
    }
    const art = (soil: boolean) =>
      flat(400, 400, (x, y) => {
        if (x < 10 || x >= 390 || y < 10 || y >= 390) return WHITE
        return noisy(soil && x >= 100 && x < 116 && y >= 100 && y < 114 ? SOIL : DARK, x, y)
      })
    expect(peakPalette(art(true), 8, { width: 400 }).some((c) => near(c, SOIL, 0.012))).toBe(true)
    // The green's own noise adds nothing.
    expect(peakPalette(art(false), 8, { width: 400 }).length).toBe(2)
  })

  it('gives a shade between two close colors one of them for its whole region, not blotches of both', () => {
    const NAVY: Rgb = [22, 33, 51]
    const CAB: Rgb = [69, 76, 93]
    const BAR: Rgb = [90, 90, 95]
    const palette = ['#162133', '#454c5d', '#5a5a5f', '#ffffff']
    const fills = (img: Uint8Array) => new Set(pathsOf(traceInlay(img, 120, 80, { ...LOGO, mode: 'palette', palette })).map((p) => p.fill))
    // A bumper of the shade between them, its noise in 6 px blotches either way, on navy.
    const blotched = flat(120, 80, (x, y) => {
      if (x < 10 || x >= 110 || y < 10 || y >= 70) return NAVY
      const k = ((((x / 6) | 0) * 7 + ((y / 6) | 0) * 13) % 5) - 2
      return [79 + 3 * k, 83 + 2 * k, 90 - k]
    })
    const f = fills(blotched)
    expect(f.has('#454c5d') && f.has('#5a5a5f')).toBe(false)
    // Two fills side by side, meeting along a clean edge, stay two.
    const sideBySide = flat(120, 80, (x, y) => (x < 10 || x >= 110 || y < 10 || y >= 70 ? NAVY : x < 60 ? CAB : BAR))
    expect(fills(sideBySide)).toEqual(new Set(['#162133', '#454c5d', '#5a5a5f']))
  })

  it('keeps a stripe of a close color when another part of the shape is blotched with both', () => {
    // A pot with the shadow under its rim, 0.06 from it and 8 px wide, and a patch of the shade between the two,
    // blotched either way. The patch took the whole pot to one color, shadow and all.
    const POT: Rgb = [209, 92, 38]
    const SHADOW: Rgb = [181, 90, 35]
    const palette = ['#d15c26', '#b55a23', '#ffffff']
    const img = flat(200, 160, (x, y) => {
      if (x < 10 || x >= 190 || y < 10 || y >= 150) return WHITE
      if (y >= 60 && y < 68) return SHADOW
      if (x >= 30 && x < 80 && y >= 90 && y < 130) {
        const k = ((((x / 3) | 0) * 7 + ((y / 3) | 0) * 13) % 5) - 2
        return [195 + 6 * k, 91 + k, 36 + k]
      }
      return POT
    })
    const paths = pathsOf(traceInlay(img, 200, 160, { ...LOGO, mode: 'palette', palette }))
    const stripes = paths.filter((p) => p.fill === '#b55a23').map((p) => area(p.d) / (180 * 8))
    expect(stripes.some((a) => a > 0.9 && a < 1.1)).toBe(true)
    // And the patch is one color, not blotches of both.
    expect(paths.length).toBeLessThanOrEqual(5)
  })

  it('keeps a shape that touches a close color at one end, across an edge a JPEG softened', () => {
    // A pot's soil, 0.066 from the leaf that hangs over one end of it. Four soft pixels across that end, as a JPEG
    // leaves them: the image steps by 0.56 of the way between the two colors, measured two pixels in, under what tells
    // a fill from a fade's band. A patch of the shade between the two, blotched either way, set the leaf and the soil
    // to one color: the soil turned green.
    const LEAF: Rgb = [45, 77, 41]
    const SOIL: Rgb = [76, 60, 31]
    const palette = ['#2d4d29', '#4c3c1f', '#ffffff']
    const mix = (t: number) => [0, 1, 2].map((k) => Math.round(LEAF[k] + (SOIL[k] - LEAF[k]) * t)) as Rgb
    const SOFT = [0.22, 0.4, 0.6, 0.78]
    const img = flat(240, 160, (x, y) => {
      // The soil, 70 by 12, running out from under the leaf's right edge.
      if (y >= 70 && y < 82 && x >= 118 && x < 190) return x < 122 ? mix(SOFT[x - 118]) : SOIL
      if (x < 10 || x >= 120 || y < 10 || y >= 150) return WHITE
      if (x >= 30 && x < 80 && y >= 90 && y < 130) {
        const k = ((((x / 3) | 0) * 7 + ((y / 3) | 0) * 13) % 5) - 2
        return [60 + 5 * k, 68 + 3 * k, 36 + 2 * k]
      }
      return LEAF
    })
    const paths = pathsOf(traceInlay(img, 240, 160, { ...LOGO, mode: 'palette', palette }))
    const soil = paths.filter((p) => p.fill === '#4c3c1f').map((p) => area(p.d) / (70 * 12))
    expect(soil.some((a) => a > 0.9 && a < 1.1)).toBe(true)
  })

  it('leaves a patch its color where faint strokes cross it and soft edges close it in', () => {
    // A patch of a pot between green stems with soft edges, crossed by faint olive strokes. The strokes and the edges'
    // blends are neither the pot's color nor its shadow's, but their mean with the pot lay nearer the shadow, and the
    // whole patch turned brown.
    const POT: Rgb = [209, 92, 38]
    const GHOST: Rgb = [172, 120, 42]
    const STEM: Rgb = [72, 96, 38]
    const palette = ['#d15c26', '#b55a23', '#486026', '#ffffff']
    const img = flat(200, 160, (x, y) => {
      if (x < 10 || x >= 190 || y < 10 || y >= 150) return WHITE
      // A frame of stem 40 px in, 8 px wide, fading into the pot over 4 px each side.
      const out = Math.max(Math.abs(x - 100) - 40, Math.abs(y - 80) - 30)
      const t = Math.min(1, Math.max(0, (Math.abs(out) - 4) / 4))
      if (t < 1) return [0, 1, 2].map((k) => Math.round(STEM[k] + (POT[k] - STEM[k]) * t)) as Rgb
      if (out < 0 && (x + y) % 5 < 1) return GHOST
      return POT
    })
    const paths = pathsOf(traceInlay(img, 200, 160, { ...LOGO, mode: 'palette', palette }))
    // Only the fade's own band along the frame is the shadow's color (the patch is 72 by 52).
    expect(paths.filter((p) => p.fill === '#b55a23').reduce((sum, p) => sum + area(p.d), 0)).toBeLessThan(1000)
  })

  it('keeps a line drawn on a broad shape in a close color, a pixel wide', () => {
    // A leaf's vein, 0.09 from the leaf: as thin as the slivers a smeared stroke leaves, but it lies inside one broad shape.
    const LEAF: Rgb = [102, 122, 44]
    const VEIN: Rgb = [125, 149, 68]
    const palette = ['#667a2c', '#7d9544', '#ffffff']
    const img = flat(160, 120, (x, y) => {
      if ((x - 80) ** 2 + ((y - 60) * 1.4) ** 2 >= 60 ** 2) return WHITE
      return x >= 45 && x < 115 && y === 60 + (((x - 80) / 5) | 0) ? VEIN : LEAF
    })
    const fills = pathsOf(traceInlay(img, 160, 120, { ...LOGO, mode: 'palette', palette })).map((p) => p.fill)
    expect(fills).toContain('#7d9544')
  })

  it('splits the blend a JPEG leaves between two colors by brightness, pixel by pixel', () => {
    // Dark green meets orange along a curve. A JPEG keeps color at half resolution, so pixels beside the edge come out
    // brown, here on the green side in some rows: nearest the palette's brown, but as dark as the green. Folded
    // whole into the nearer color they went to the orange, and the edge stepped in and out by a pixel.
    const GREEN: Rgb = [45, 77, 41]
    const ORANGE: Rgb = [209, 92, 38]
    const BROWN: Rgb = [147, 65, 20]
    const palette = ['#2d4d29', '#d15c26', '#934114', '#ffffff']
    const edge = (y: number) => 80 + Math.round(8 * Math.sin(y / 14))
    const img = flat(160, 120, (x, y) => {
      const n = Math.round(8 * hash(x, y) - 4)
      const noisy = (c: Rgb): Rgb => [c[0] + n, c[1] + n, c[2] + n]
      if (x < 6 || x >= 154 || y < 6 || y >= 114) return WHITE
      if (x >= 120 && y >= 80) return noisy(BROWN)
      if (x === edge(y) - 1 && hash(y, 7) < 0.5) return noisy([122, 54, 17])
      return noisy(x < edge(y) ? GREEN : ORANGE)
    })
    const paths = pathsOf(traceInlay(img, 160, 120, { ...LOGO, speckle: 4, mode: 'palette', palette }))
    const green = paths.filter((p) => p.fill === '#2d4d29')
    expect(green).toHaveLength(1)
    // The green's area is what was painted, the brown pixels with it.
    let painted = 0
    for (let y = 6; y < 114; y++) painted += edge(y) - 6
    expect(Math.abs(area(green[0].d) / painted - 1)).toBeLessThan(0.0015)
  })

  it('splits it by color where the two are as bright as each other', () => {
    // A mid-green leaf on the same orange is as bright as it (14 of 255 apart), so brightness can't say where the edge
    // is. The blend is two pixels wide, one more green and one more orange, both nearest the palette's light brown:
    // folded whole into the orange, it moved the edge a pixel into the leaf.
    const GREEN: Rgb = [102, 122, 44]
    const ORANGE: Rgb = [209, 92, 38]
    const BROWN: Rgb = [181, 90, 35]
    const palette = ['#667a2c', '#d15c26', '#b55a23', '#ffffff']
    const edge = (y: number) => 80 + Math.round(8 * Math.sin(y / 14))
    const img = flat(160, 120, (x, y) => {
      const n = Math.round(8 * hash(x, y) - 4)
      const noisy = (c: Rgb): Rgb => [c[0] + n, c[1] + n, c[2] + n]
      if (x < 6 || x >= 154 || y < 6 || y >= 114) return WHITE
      if (x >= 120 && y >= 80) return noisy(BROWN)
      if (x === edge(y) - 1) return noisy([150, 100, 36])
      if (x === edge(y)) return noisy([160, 104, 40])
      return noisy(x < edge(y) ? GREEN : ORANGE)
    })
    const paths = pathsOf(traceInlay(img, 160, 120, { ...LOGO, speckle: 4, mode: 'palette', palette }))
    const green = paths.filter((p) => p.fill === '#667a2c')
    expect(green).toHaveLength(1)
    let painted = 0
    for (let y = 6; y < 114; y++) painted += edge(y) - 6
    expect(Math.abs(area(green[0].d) / painted - 1)).toBeLessThan(0.0015)
  })

  it('draws a thin stem in one color where its shade lies between two of the palette', () => {
    // A vine stem fades from near the dark green to near the mid green along its length. The two are too far apart
    // to be one fill, so each stretch took the color it was nearer and the stem came out in two lengths.
    const DARK: Rgb = [72, 96, 38]
    const MID: Rgb = [102, 122, 44]
    const palette = ['#486026', '#667a2c', '#ffffff']
    const stem = (y: number) => 100 + Math.round((y - 20) / 6)
    const img = flat(200, 200, (x, y) => {
      const n = Math.round(6 * hash(x, y) - 3)
      const noisy = (c: Rgb): Rgb => [c[0] + n, c[1] + n, c[2] + n]
      if (x >= 10 && x < 60 && y >= 10 && y < 60) return noisy(DARK)
      if (x >= 10 && x < 60 && y >= 140 && y < 190) return noisy(MID)
      if (y >= 20 && y < 180 && x >= stem(y) && x < stem(y) + 5) {
        const t = (y - 20) / 160
        return noisy([80 + 15 * t, 104 + 14 * t, 39 + t])
      }
      return WHITE
    })
    const paths = pathsOf(traceInlay(img, 200, 200, { ...LOGO, speckle: 4, mode: 'palette', palette }))
    // The two squares keep their own greens, and the stem is one shape more.
    const dark = paths.filter((p) => p.fill === '#486026')
    const mid = paths.filter((p) => p.fill === '#667a2c')
    expect(dark.length).toBeGreaterThan(0)
    expect(mid.length).toBeGreaterThan(0)
    expect(dark.length + mid.length).toBe(3)
    const whole = [...dark, ...mid].map((p) => area(p.d)).sort((a, b) => a - b)[0]
    expect(Math.abs(whole / (160 * 5) - 1)).toBeLessThan(0.05)
  })

  it('joins two lengths of a strip that are both mislabelled, in the color nearer them both', () => {
    // The rim again, on a palette that has a red too. Its longer length is a shade nearer the red and was labelled
    // red, the shorter one tan; neither is its color, and they agree less closely than a mislabelled piece and the
    // fill it belongs to, so they stayed two. Together they are nearer the tan.
    const palette = ['#d97e3e', '#ef673b', '#d15c26', '#ffffff']
    const img = flat(200, 120, (x, y) => {
      const n = Math.round(6 * hash(x, y) - 3)
      const noisy = (c: Rgb): Rgb => [c[0] + n, c[1] + n, c[2] + n]
      if (x >= 10 && x < 60 && y >= 70 && y < 110) return noisy([217, 126, 62])
      if (x >= 140 && x < 190 && y >= 70 && y < 110) return noisy([239, 103, 59])
      if (y >= 20 && y < 26 && x >= 20 && x < 180) return noisy(x < 84 ? [231, 132, 70] : [243, 122, 68])
      if (y >= 10 && y < 36 && x >= 10 && x < 190) return noisy([209, 92, 38])
      return WHITE
    })
    const paths = pathsOf(traceInlay(img, 200, 120, { ...LOGO, speckle: 4, mode: 'palette', palette }))
    // The tan square and the strip, whole; the red square alone.
    const tan = paths.filter((p) => p.fill === '#d97e3e')
    expect(tan).toHaveLength(2)
    expect(paths.filter((p) => p.fill === '#ef673b')).toHaveLength(1)
    const strip = tan.map((p) => area(p.d)).sort((a, b) => a - b)[0]
    expect(Math.abs(strip / (160 * 6) - 1)).toBeLessThan(0.05)
  })

  it('keeps a short vein on a leaf whose stems make it thin on average', () => {
    // A leaf with long thin stems joined to it is 7.7 px wide on average, and its vein spans 15 px: under both of
    // the measures that told a drawn line from a smear, so the vein folded into the leaf.
    const LEAF: Rgb = [102, 122, 44]
    const VEIN: Rgb = [125, 149, 68]
    const palette = ['#667a2c', '#7d9544', '#ffffff']
    const img = flat(400, 400, (x, y) => {
      const n = Math.round(6 * hash(x, y) - 3)
      const noisy = (c: Rgb): Rgb => [c[0] + n, c[1] + n, c[2] + n]
      // The vein: 2 px wide, on a diagonal through the leaf.
      if (y >= 185 && y < 195 && x - y >= 9 && x - y < 11) return noisy(VEIN)
      if (x >= 170 && x < 230 && y >= 170 && y < 230) return noisy(LEAF)
      // Four stems, 3 px wide and 160 long, one from each side.
      if ((y >= 199 && y < 202 && x >= 10 && x < 390) || (x >= 199 && x < 202 && y >= 10 && y < 390)) return noisy(LEAF)
      return WHITE
    })
    const paths = pathsOf(traceInlay(img, 400, 400, { ...LOGO, speckle: 4, mode: 'palette', palette }))
    const vein = paths.filter((p) => p.fill === '#7d9544')
    expect(vein).toHaveLength(1)
    expect(Math.abs(area(vein[0].d) / 20 - 1)).toBeLessThan(0.25)
  })

  it('gives a stem whose shade is a toss-up the color more of it was labelled', () => {
    // A short stem between a dark leaf and a mid-green one: most of it a shade nearer the mid green, the rest dark.
    // On the whole its pixels lie a little to the dark side of halfway, by less than noise moves them, and the whole
    // stem went dark: one shape with the dark leaf.
    const DARK: Rgb = [72, 96, 38]
    const MID: Rgb = [102, 122, 44]
    const palette = ['#486026', '#667a2c', '#ffffff']
    const img = flat(200, 100, (x, y) => {
      const n = Math.round(6 * hash(x, y) - 3)
      const noisy = (c: Rgb): Rgb => [c[0] + n, c[1] + n, c[2] + n]
      if (x >= 10 && x < 60 && y >= 20 && y < 80) return noisy(DARK)
      if (x >= 110 && x < 160 && y >= 20 && y < 80) return noisy(MID)
      if (x >= 60 && x < 110 && y >= 48 && y < 53) return noisy(x < 90 ? [93, 114, 42] : DARK)
      return WHITE
    })
    const paths = pathsOf(traceInlay(img, 200, 100, { ...LOGO, speckle: 4, mode: 'palette', palette }))
    const dark = paths.filter((p) => p.fill === '#486026')
    const mid = paths.filter((p) => p.fill === '#667a2c')
    // The dark leaf alone, and the mid-green one with the stem.
    expect(dark).toHaveLength(1)
    expect(mid).toHaveLength(1)
    expect(Math.abs(area(dark[0].d) / (50 * 60) - 1)).toBeLessThan(0.01)
    expect(Math.abs(area(mid[0].d) / (50 * 60 + 50 * 5) - 1)).toBeLessThan(0.01)
  })

  it('draws a strip in one color where its shade is not in the palette', () => {
    // A saucer's rim is an orange the palette lacks, about as far from its tan as from its pink, lying on the saucer's
    // own darker orange. A JPEG leaves one end of it a little pinker, so that end was labelled pink and the rest tan.
    const RIM: Rgb = [234, 129, 56]
    const palette = ['#d97e3e', '#f98464', '#d15c26', '#ffffff']
    const img = flat(200, 120, (x, y) => {
      const n = Math.round(6 * hash(x, y) - 3)
      const noisy = (c: Rgb): Rgb => [c[0] + n, c[1] + n, c[2] + n]
      if (x >= 10 && x < 60 && y >= 70 && y < 110) return noisy([217, 126, 62])
      if (x >= 140 && x < 190 && y >= 70 && y < 110) return noisy([249, 132, 100])
      if (y >= 20 && y < 26 && x >= 20 && x < 180) return noisy(x < 50 ? [RIM[0] + 6, RIM[1] + 1, RIM[2] + 16] : RIM)
      if (y >= 10 && y < 36 && x >= 10 && x < 190) return noisy([209, 92, 38])
      return WHITE
    })
    const paths = pathsOf(traceInlay(img, 200, 120, { ...LOGO, speckle: 4, mode: 'palette', palette }))
    // The tan square and the pink square, and the strip as one shape in the color of its longer part.
    const warm = paths.filter((p) => p.fill === '#d97e3e' || p.fill === '#f98464')
    expect(warm).toHaveLength(3)
    const strip = warm.map((p) => area(p.d)).sort((a, b) => a - b)[0]
    expect(Math.abs(strip / (160 * 6) - 1)).toBeLessThan(0.05)
  })

  it('takes a zero minTint as no minimum, without hanging', () => {
    expect(peakPalette(px, 8, { width: W, minTint: 0 }).length).toBeGreaterThan(0)
  })

  it('fits a 3 px stem as a shape, not a line', () => {
    // Its ends are too narrow to measure as corners: both long sides were fitted between the same two nodes.
    const pts: Pt[] = []
    for (let y = 0; y < 17; y++) pts.push({ x: 0, y })
    for (let x = 0; x < 3; x++) pts.push({ x, y: 17 })
    for (let y = 17; y > 0; y--) pts.push({ x: 3, y })
    for (let x = 3; x > 0; x--) pts.push({ x, y: 0 })
    const d = `M${fitChain(pts, true, { tolerance: 1, cornerAngle: 45 })
      .map((c, i) => `${i ? '' : `${c[0].x} ${c[0].y}`}C${c[1].x} ${c[1].y} ${c[2].x} ${c[2].y} ${c[3].x} ${c[3].y}`)
      .join('')}Z`
    expect(area(d)).toBeGreaterThan(0.75 * 3 * 17)
  })

  it('keeps the ends of 2 px lines full width, not tapered to a point', () => {
    // A T of 2.2 px lines. Its one corner is under the bar, so each arm's end
    // is a 2 px turn inside one long run, and joining the sides across it made
    // each arm a wedge, within a pixel of the outline but looking broken:
    // under half the T's area.
    const [w, h, half] = [100, 90, 1.1]
    const arms = [
      [10, 20, 90, 20],
      [50, 20, 50, 80],
    ]
    const img = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let cov = 0
        for (let s = 0; s < 16; s++) {
          const X = x + ((s % 4) + 0.5) / 4
          const Y = y + (Math.floor(s / 4) + 0.5) / 4
          if (arms.some(([ax, ay, bx, by]) => (ay === by ? X >= ax && X <= bx && Math.abs(Y - ay) <= half : Y >= ay && Y <= by && Math.abs(X - ax) <= half))) cov++
        }
        const t = cov / 16
        img.set([255 - t * 176, 255 - t * 121, 255 - t * 80, 255], (y * w + x) * 4)
      }
    const paths = pathsOf(traceInlay(img, w, h, { mode: 'binary', threshold: 'auto', speckle: 4, tolerance: 0.75, cornerAngle: 60 }))
    expect(paths).toHaveLength(1)
    expect(area(paths[0].d)).toBeGreaterThan(0.85 * 2 * half * (80 + 60))
  })

  it('keeps 1 px lines at a slant in one piece', () => {
    // A V of 1.1 px lines at 51° and 31°. No pixel is covered whole, and at a
    // slant the ink is a staircase touching only at corners: as 4-connected
    // regions, specks that speck clean-up erased, leaving dashes or nothing.
    const [w, h, half] = [120, 70, 0.55]
    const arms = [
      [20, 10, 60, 60],
      [60, 60, 110, 30],
    ]
    const near = (X: number, Y: number) =>
      arms.some(([ax, ay, bx, by]) => {
        const [dx, dy] = [bx - ax, by - ay]
        const t = Math.max(0, Math.min(1, ((X - ax) * dx + (Y - ay) * dy) / (dx * dx + dy * dy)))
        return Math.hypot(X - ax - t * dx, Y - ay - t * dy) <= half
      })
    const img = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let cov = 0
        for (let s = 0; s < 16; s++) if (near(x + ((s % 4) + 0.5) / 4, y + (Math.floor(s / 4) + 0.5) / 4)) cov++
        const t = cov / 16
        img.set([255 - t * 176, 255 - t * 121, 255 - t * 80, 255], (y * w + x) * 4)
      }
    const fit = { speckle: 4, tolerance: 0.75, cornerAngle: 60 }
    expect(pathsOf(traceInlay(img.slice(), w, h, { ...fit, mode: 'binary', threshold: 'auto' }))).toHaveLength(1)
    const inks = pathsOf(traceInlay(img.slice(), w, h, { ...fit, mode: 'palette', palette: ['#ffffff', '#4f86af'] })).filter((p) => p.fill !== '#ffffff')
    expect(inks).toHaveLength(1)
  })

  it('grows no spikes on noisy letter stems', () => {
    // 2.6–3.6 px stems, anti-aliased at sub-pixel offsets, their ink noisy as lossy compression leaves it.
    // Their nearly parallel sides "met" far past the pixels, and least-squares handles shot out: 95 px.
    let worst = 0
    for (let k = 0; k < 200; k++) {
      const [w, h, x0, sw, y0, y1] = [30, 40, 10 + (k % 7) / 7, 2.6 + (k % 5) * 0.25, 10 + (k % 3) / 3, 28 + (k % 4) / 4]
      const img = new Uint8Array(w * h * 4)
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          let cov = 0
          for (let s = 0; s < 16; s++) {
            const X = x + ((s % 4) + 0.5) / 4
            const Y = y + (Math.floor(s / 4) + 0.5) / 4
            if (X >= x0 && X < x0 + sw && Y >= y0 && Y < y1) cov++
          }
          const t = Math.min(1, Math.max(0, cov / 16 + (cov ? (hash(x + 97 * k, y) - 0.5) * 0.6 : 0)))
          img.set([255 - t * 170, 255 - t * 120, 255 - t * 80, 255], (y * w + x) * 4)
        }
      for (const p of pathsOf(traceInlay(img, w, h, { mode: 'binary', threshold: 'auto', speckle: 2, tolerance: 1, cornerAngle: 45 })))
        for (const s of parsePath(p.d))
          for (const n of s.nodes)
            for (const q of [n, n.in, n.out]) if (q) worst = Math.max(worst, y0 - q.y, q.y - y1, x0 - q.x, q.x - x0 - sw)
    }
    expect(worst).toBeLessThan(8)
  })

  it('leaves out a blend that is only ever an edge, given the width, even past minShare', () => {
    // Black squares on white at half-pixel offsets: their edges are mid-grey, 0.8% of the image.
    const img = flat(100, 100, (x, y) => {
      const inSq = (v: number) => v % 50 >= 5 && v % 50 < 15
      const edge = (v: number) => v % 50 === 15
      return (inSq(x) || edge(x)) && (inSq(y) || edge(y)) ? (edge(x) || edge(y) ? [128, 128, 128] : [0, 0, 0]) : WHITE
    })
    expect(peakPalette(img, 8)).toContain('#808080')
    expect(peakPalette(img, 8, { width: 100 })).not.toContain('#808080')
  })

  describe('a screen-printed poster: grainy, so few of its pixels are flat', () => {
    // Each channel off by up to `grain`, as a print's grain or a lossy save leaves it.
    const grainy = (w: number, h: number, grain: number, paint: (x: number, y: number) => Rgb) =>
      flat(w, h, (x, y) => paint(x, y).map((c, k) => Math.max(0, Math.min(255, Math.round(c + (hash(x * 3 + k, y) * 2 - 1) * grain)))) as Rgb)
    const mix = (a: Rgb, b: Rgb, t: number) => a.map((c, k) => Math.round(c + t * (b[k] - c))) as Rgb
    const ORANGE: Rgb = [232, 134, 79]
    const NAVY: Rgb = [1, 26, 62]
    const BROWN = mix(ORANGE, NAVY, 0.45)

    it('keeps a thin band of shading in the hair, though it sits between the hair and the outline', () => {
      // Orange hair on navy, with a 3 × 25 px brown shading band: 0.2% of the image, and on the line from orange to navy.
      const img = grainy(200, 200, 10, (x, y) => (x >= 50 && x < 150 && y >= 50 && y < 150 ? (y >= 90 && y < 93 && x >= 70 && x < 95 ? BROWN : ORANGE) : NAVY))
      expect(peakPalette(img, 8, { width: 200 }).some((c) => near(c, BROWN, 0.03))).toBe(true)
    })

    it('still leaves out the anti-aliased edge between the hair and the outline', () => {
      // The same hair as a disc, its 1 px rim blended orange to navy.
      const img = grainy(200, 200, 10, (x, y) => {
        const r = Math.hypot(x - 100, y - 100)
        return r < 50 ? ORANGE : r < 51 ? BROWN : NAVY
      })
      expect(peakPalette(img, 8, { width: 200 })).toHaveLength(2)
    })

    it("doesn't take the bands of a blurred edge for solid colours, smooth as they are", () => {
      // A navy disc on cream, its edge blurred about 6 px: every step of the slope is small, so each band is solid by its neighbours.
      const CREAM: Rgb = [240, 232, 216]
      const BLUE: Rgb = [27, 58, 107]
      const img = flat(300, 300, (x, y) => mix(BLUE, CREAM, 1 / (1 + Math.exp(-(Math.hypot(x - 150, y - 150) - 90) / 3.5))))
      // One blend is picked with or without the solid test, as the color of a wide soft edge always was.
      const picked = peakPalette(img, 24, { width: 300 })
      expect(picked.filter((c) => !near(c, CREAM, 0.1) && !near(c, BLUE, 0.1)).length).toBeLessThanOrEqual(1)
    })

    it("doesn't pick a smudge on black that nobody can see, though OKLab puts it 0.07 away", () => {
      // Black and white, with a flat patch of #0b0000: 0.1% of the image.
      const img = flat(200, 200, (x, y) => (x >= 100 && y >= 100 ? WHITE : x >= 20 && x < 28 && y >= 20 && y < 25 ? [11, 0, 0] : [0, 0, 0]))
      expect(peakPalette(img, 8, { width: 200 })).toEqual(['#000000', '#ffffff'])
    })

    it("doesn't let a blend shut out a fill near it by being picked first", () => {
      // Light-blue water with a white crest, a 3 px blend band under it, and a small warm-gray face 0.068 from that blend.
      const BLUE: Rgb = [125, 161, 195]
      const FACE: Rgb = [200, 190, 185]
      const img = grainy(200, 200, 6, (x, y) => {
        if (x >= 20 && x < 35 && y >= 20 && y < 35) return FACE
        if (x >= 120 && x < 190 && y >= 10 && y < 80) return WHITE
        if (y < 100) return [28, 53, 92]
        if (y < 103) return WHITE
        return y < 106 ? mix(BLUE, WHITE, 0.55) : BLUE
      })
      expect(peakPalette(img, 8, { width: 200 }).some((c) => near(c, FACE, 0.03))).toBe(true)
    })

    it('lets a small solid fill take the place of a blend waiting under the cap', () => {
      // Navy over white, a soft 40-row navy-to-white ramp down one side (flat, never solid), and a 10 px red square.
      // Enlarged 2×, a poster's pale rain blends waited ahead of a red dress, and Logo's cap cut the dress.
      const NAVY: Rgb = [20, 40, 90]
      const RED: Rgb = [230, 50, 60]
      const img = flat(200, 200, (x, y) => {
        if (x >= 150 && x < 160 && y >= 150 && y < 160) return RED
        if (x >= 10 && x < 40 && y >= 80 && y < 120) return mix(NAVY, WHITE, (y - 80) / 40)
        return y < 100 ? NAVY : WHITE
      })
      expect(peakPalette(img, 3, { width: 200 }).some((c) => near(c, RED, 0.03))).toBe(true)
    })
  })
})

describe('small text on an illustration', () => {
  // A line of eight letter-sized rings, 1.5 px grey strokes anti-aliased on
  // white, beside the illustration's blue ink: under Logo's speck size (64 px)
  // each, with no pixel of their own sure of the grey.
  const GREY: Rgb = [107, 107, 107]
  const TW = 200
  const TH = 40
  const text = new Uint8Array(TW * TH * 4)
  for (let y = 0; y < TH; y++)
    for (let x = 0; x < TW; x++) {
      let ink = 0
      let blue = 0
      for (let sy = 0; sy < 4; sy++)
        for (let sx = 0; sx < 4; sx++) {
          const fx = x + (sx + 0.5) / 4
          const fy = y + (sy + 0.5) / 4
          const cx = 20 + 14 * Math.round((fx - 20) / 14)
          if (cx >= 20 && cx <= 118 && Math.abs(Math.hypot(fx - cx, fy - 20) - 3.5) < 0.75) ink++
          if (fx >= 140 && fx < 180 && fy >= 18 && fy < 21) blue++
        }
      const c = [0, 1, 2].map((k) => Math.round(255 + ((GREY[k] - 255) * ink + (INK[k] - 255) * blue) / 16))
      text.set([...c, 255], (y * TW + x) * 4)
    }
  const palette = ['#ffffff', '#568cb6', '#3c6c8c', '#6b6b6b']

  it('keeps every letter, in gray, at the default speck size', () => {
    const paths = pathsOf(traceInlay(text, TW, TH, { ...LOGO, mode: 'palette', palette }))
    expect(paths.filter((p) => p.fill === '#6b6b6b')).toHaveLength(8)
    expect(paths.filter((p) => p.fill === '#568cb6')).toHaveLength(1)
    expect(paths.filter((p) => p.fill === '#3c6c8c')).toHaveLength(0)
  })

  it('clears a blob with only transparency around it, however it contrasts', () => {
    const blob = new Uint8Array(40 * 40 * 4)
    for (let y = 18; y < 21; y++) for (let x = 18; x < 22; x++) blob.set([60, 108, 140, 255], (y * 40 + x) * 4)
    expect(pathsOf(traceInlay(blob, 40, 40, { ...LOGO, mode: 'palette', palette: ['#3c6c8c'] }))).toHaveLength(0)
  })

  it('still clears them when Speckle is raised past their size', () => {
    const paths = pathsOf(traceInlay(text, TW, TH, { ...LOGO, speckle: 30, mode: 'palette', palette }))
    expect(paths.filter((p) => p.fill === '#6b6b6b')).toHaveLength(0)
  })

  it('clears them from Speckle 25, under the slider cap of 32', () => {
    // The dot floor grows as speckle^2.5 / 90: 2 px at the default 8, past these letters' area at 25.
    const gray = (speckle: number) => pathsOf(traceInlay(text, TW, TH, { ...LOGO, speckle, mode: 'palette', palette })).filter((p) => p.fill === '#6b6b6b')
    expect(gray(24)).toHaveLength(8)
    expect(gray(25)).toHaveLength(0)
  })
})

describe('lines as strokes', () => {
  const strokesOf = (svg: string) => [...svg.matchAll(/<path d="([^"]*)" fill="none" stroke="([^"]*)" stroke-width="([^"]*)"/g)].map((m) => ({ d: m[1], stroke: m[2], width: Number(m[3]) }))
  const svg = traceInlay(px, W, H, { ...LOGO, speckle: 4, mode: 'palette', palette: peakPalette(px, 8, { width: W }), strokes: true })

  it('traces the outline as one stroked loop at the width drawn, and short marks as shapes', () => {
    const lines = strokesOf(svg)
    expect(lines).toHaveLength(1)
    expect(near(lines[0].stroke, INK, 0.06) || near(lines[0].stroke, DARK, 0.06)).toBe(true)
    expect(lines[0].width).toBeGreaterThan(2.5)
    expect(lines[0].width).toBeLessThan(3.6)
    // The hull's outline is one closed loop. The stem and the dash are under
    // eight times as long as wide, too short to tell from a letter's stroke.
    const subs = parsePath(lines[0].d)
    expect(subs).toHaveLength(1)
    expect(subs[0].closed).toBe(true)
    const marks = areaNear(svg, INK, 0.03) + areaNear(svg, DARK, 0.03)
    expect(marks).toBeGreaterThan(0.8 * (3 * 17 + 20 * 3))
    expect(marks).toBeLessThan(1.25 * (3 * 17 + 20 * 3))
  })

  it('lets the fills meet under the line', () => {
    // The pale fill reaches the middle of the outline: the hull inside its centreline, less the band, plus the moon.
    const hull = (148.5 - 31.5) * (158.5 - 91.5) - (148.5 - 31.5) * 15
    const pale = hull + Math.PI * 45 ** 2
    expect(areaNear(svg, PALE, 0.015)).toBeGreaterThan(0.95 * pale)
    expect(areaNear(svg, PALE, 0.015)).toBeLessThan(1.05 * pale)
  })

  it('keeps lettering too small to follow as shapes', () => {
    const W2 = 200
    const H2 = 40
    const text = new Uint8Array(W2 * H2 * 4)
    // Eight 1.5 px grey rings and a 3 px blue rule, anti-aliased on white.
    for (let y = 0; y < H2; y++)
      for (let x = 0; x < W2; x++) {
        let ink = 0
        let blue = 0
        for (let sy = 0; sy < 4; sy++)
          for (let sx = 0; sx < 4; sx++) {
            const fx = x + (sx + 0.5) / 4
            const fy = y + (sy + 0.5) / 4
            const cx = 20 + 14 * Math.round((fx - 20) / 14)
            if (cx >= 20 && cx <= 118 && Math.abs(Math.hypot(fx - cx, fy - 20) - 3.5) < 0.75) ink++
            if (fx >= 140 && fx < 190 && fy >= 18 && fy < 21) blue++
          }
        const c = [0, 1, 2].map((k) => Math.round(255 + ((107 - 255) * ink + (INK[k] - 255) * blue) / 16))
        text.set([...c, 255], (y * W2 + x) * 4)
      }
    const out = traceInlay(text, W2, H2, { ...LOGO, mode: 'palette', palette: ['#ffffff', '#568cb6', '#6b6b6b'], strokes: true })
    expect(pathsOf(out).filter((p) => p.fill === '#6b6b6b')).toHaveLength(8)
    expect(strokesOf(out).map((l) => l.stroke)).toEqual(['#568cb6'])
  })

  it('is ignored for photos, binary and pixel art', () => {
    const palette = peakPalette(px, 8, { width: W })
    for (const o of [{ photo: true }, { pixels: true }]) expect(strokesOf(traceInlay(px, W, H, { ...LOGO, mode: 'palette', palette, strokes: true, ...o }))).toHaveLength(0)
    expect(strokesOf(traceInlay(px, W, H, { ...LOGO, mode: 'binary', threshold: 'auto', strokes: true } as Parameters<typeof traceInlay>[3]))).toHaveLength(0)
  })

  /** A w × h image painted with RGBA per pixel, 4 × 4 samples each, so edges are anti-aliased. */
  const paint = (w: number, h: number, at: (x: number, y: number) => number[] | null, ground: number[] | null) => {
    const out = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const acc = [0, 0, 0, 0]
        for (let sy = 0; sy < 4; sy++)
          for (let sx = 0; sx < 4; sx++) {
            const c = at(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4) ?? ground
            if (!c) continue
            for (let k = 0; k < 3; k++) acc[k] += c[k]
            acc[3]++
          }
        out.set(acc[3] ? [...acc.slice(0, 3).map((v) => Math.round(v / acc[3])), Math.round((acc[3] / 16) * 255)] : [0, 0, 0, 0], (y * w + x) * 4)
      }
    return out
  }
  const BLACK = [20, 20, 20]
  /** A 3 px outline round a 120 × 80 card at (20, 20), with `inside` painted within. */
  const card = (x: number, y: number, inside: (x: number, y: number) => number[] | null) => {
    const inCard = x >= 20 && x < 140 && y >= 20 && y < 100
    if (!inCard) return null
    if (x < 23 || x >= 137 || y < 23 || y >= 97) return BLACK
    return inside(x, y)
  }
  const traceIt = (img: Uint8Array, palette: string[], extra = {}) => traceInlay(img, 160, 120, { ...LOGO, speckle: 4, mode: 'palette', palette, strokes: true, ...extra })

  it('finds lines on a transparent background, where the ink is the commonest color', () => {
    const img = paint(160, 120, (x, y) => card(x, y, () => null), null)
    const lines = strokesOf(traceIt(img, ['#141414']))
    expect(lines).toHaveLength(1)
    expect(parsePath(lines[0].d)[0].closed).toBe(true)
  })

  it('keeps an outline a line where a solid area of its ink runs into it, and the area a shape', () => {
    // A 40 × 30 block of the ink joined to the outline's inside, on a pale card.
    const img = paint(160, 120, (x, y) => card(x, y, (x, y) => (x < 63 && y < 53 ? BLACK : [226, 238, 246])), [255, 255, 255])
    const svg = traceIt(img, ['#ffffff', '#e2eef6', '#141414'])
    expect(strokesOf(svg)).toHaveLength(1)
    const block = pathsOf(svg).filter((p) => p.fill === '#141414')
    expect(block).toHaveLength(1)
    expect(area(block[0].d)).toBeGreaterThan(0.8 * 40 * 30)
  })

  it('draws rules of one ink as lines and its small lettering beside them as shapes', () => {
    // The card's 3 px outline, and inside it a row of 1.5 px rings in the same ink.
    const ring = (x: number, y: number) => {
      const cx = 40 + 14 * Math.round((x - 40) / 14)
      return cx <= 110 && Math.abs(Math.hypot(x - cx, y - 60) - 3.5) < 0.75 ? BLACK : null
    }
    const svg = traceIt(paint(160, 120, (x, y) => card(x, y, ring), [255, 255, 255]), ['#ffffff', '#141414'])
    const lines = strokesOf(svg)
    expect(lines).toHaveLength(1)
    expect(lines[0].width).toBeGreaterThan(2.5)
    expect(pathsOf(svg).filter((p) => p.fill === '#141414').length).toBeGreaterThanOrEqual(6)
  })

  it('takes wider lines as lines when the image was enlarged', () => {
    // The same card drawn twice the size: a 6 px outline, which at scale 1 is
    // wide enough to be a line already; at 10 px it needs the scale.
    const big = (w: number) => (x: number, y: number) => (x >= 20 && x < 140 && y >= 20 && y < 100 && (x < 20 + w || x >= 140 - w || y < 20 + w || y >= 100 - w) ? BLACK : null)
    const img = paint(160, 120, big(10), [255, 255, 255])
    expect(strokesOf(traceIt(img, ['#ffffff', '#141414']))).toHaveLength(0)
    const lines = strokesOf(traceIt(img, ['#ffffff', '#141414'], { scale: 2 }))
    expect(lines).toHaveLength(1)
    expect(lines[0].width).toBeGreaterThan(9)
  })

  it('keeps a dot on a line\'s end, like a flagpole\'s knob', () => {
    // A 3 px pole inside the card, ending in a dot 7 px across.
    const seg = (x: number, y: number) => {
      const t = Math.max(0, Math.min(1, (x - 50) / 55))
      return Math.hypot(x - 50 - 55 * t, y - 75 + 30 * t)
    }
    const pole = (x: number, y: number) => (seg(x, y) < 1.5 || Math.hypot(x - 108, y - 43) < 3.5 ? BLACK : null)
    const svg = traceIt(paint(160, 120, (x, y) => card(x, y, pole), [255, 255, 255]), ['#ffffff', '#141414'])
    expect(strokesOf(svg)).toHaveLength(1)
    const dots = pathsOf(svg).filter((p) => p.fill === '#141414')
    expect(dots).toHaveLength(1)
    const pts = parsePath(dots[0].d).flatMap((sp) => sp.nodes)
    const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length
    const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length
    expect(Math.hypot(cx - 108, cy - 43)).toBeLessThan(2)
  })
})
