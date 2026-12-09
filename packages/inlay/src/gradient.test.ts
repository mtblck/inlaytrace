/**
 * Gradient fills: soft shading split into bands of tints is put back together
 * as one shape with a gradient, and nothing else is.
 */
import { describe, expect, it } from 'vitest'
import { colorAt, fitShading, shadings } from './gradient'
import { toSvg, traceRaw as trace } from './inlay'
import type { Rgb } from './palette'

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * Math.max(0, Math.min(1, t))) as Rgb
const hex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
const SKY_TOP: Rgb = [47, 111, 181]
const SKY_LOW: Rgb = [188, 217, 242]
const SUN_IN: Rgb = [246, 194, 107]
const SUN_OUT: Rgb = [192, 87, 28]

function image(w: number, h: number, paint: (x: number, y: number) => Rgb) {
  const px = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = paint(x + 0.5, y + 0.5)
      px.set([...c.map(Math.round), 255], (y * w + x) * 4)
    }
  return px
}

/** Tints of a ramp, as a palette quantizer would pick them. */
const tints = (a: Rgb, b: Rgb, n: number) => Array.from({ length: n }, (_, i) => hex(mix(a, b, (i + 0.5) / n)))

describe('fitting', () => {
  it('finds a radial change of hue alone', () => {
    // Red to green at constant R + G + B: no change of brightness for the fit to follow.
    const xs: number[] = []
    const ys: number[] = []
    const cs: Rgb[] = []
    for (let y = 0; y < 60; y++)
      for (let x = 0; x < 60; x++) {
        xs.push(x)
        ys.push(y)
        cs.push(mix([220, 20, 60], [20, 220, 60], Math.hypot(x - 30, y - 30) / 42))
      }
    const fit = fitShading(xs, ys, cs)!
    expect(fit.gradient.type).toBe('radial')
    expect(fit.rms).toBeLessThan(2)
  })

  it('finds a linear gradient', () => {
    const xs: number[] = []
    const ys: number[] = []
    const cs: Rgb[] = []
    for (let y = 0; y < 40; y++)
      for (let x = 0; x < 60; x++) {
        xs.push(x)
        ys.push(y)
        cs.push(mix(SKY_TOP, SKY_LOW, (x + y) / 98))
      }
    const fit = fitShading(xs, ys, cs)!
    expect(fit.gradient.type).toBe('linear')
    expect(fit.rms).toBeLessThan(1)
    for (const [x, y] of [
      [0, 0],
      [30, 20],
      [59, 39],
    ])
      expect(Math.hypot(...colorAt(fit.gradient, x, y).map((v, k) => v - mix(SKY_TOP, SKY_LOW, (x + y) / 98)[k]))).toBeLessThan(2)
  })

  it('finds a radial gradient and its center', () => {
    const xs: number[] = []
    const ys: number[] = []
    const cs: Rgb[] = []
    for (let y = 0; y < 60; y++)
      for (let x = 0; x < 60; x++) {
        if (Math.hypot(x - 30, y - 30) > 28) continue
        xs.push(x)
        ys.push(y)
        cs.push(mix(SUN_IN, SUN_OUT, Math.hypot(x - 22, y - 24) / 40))
      }
    const fit = fitShading(xs, ys, cs)!
    expect(fit.gradient.type).toBe('radial')
    if (fit.gradient.type !== 'radial') return
    expect(Math.hypot(fit.gradient.cx - 22, fit.gradient.cy - 24)).toBeLessThan(1)
    expect(fit.rms).toBeLessThan(1.5)
  })
})

describe('stops', () => {
  // A brand gradient through four colors, its stops where a designer put them, not evenly spaced.
  const STOPS: [number, Rgb][] = [
    [0, [255, 201, 60]],
    [0.35, [255, 94, 98]],
    [0.7, [176, 58, 242]],
    [1, [58, 111, 242]],
  ]
  const brand = (t: number): Rgb => {
    const k = Math.max(1, STOPS.findIndex(([at]) => t <= at))
    return mix(STOPS[k - 1][1], STOPS[k][1], (t - STOPS[k - 1][0]) / (STOPS[k][0] - STOPS[k - 1][0]))
  }
  const sample = (paint: (t: number) => Rgb) => {
    const xs: number[] = []
    const ys: number[] = []
    const cs: Rgb[] = []
    for (let y = 0; y < 40; y++)
      for (let x = 0; x < 100; x++) {
        xs.push(x + 0.5)
        ys.push(y + 0.5)
        cs.push(paint((x + 0.5) / 100))
      }
    return { xs, ys, cs }
  }

  it('sit where the color turns, not evenly spaced', () => {
    const { xs, ys, cs } = sample(brand)
    const fit = fitShading(xs, ys, cs)!
    expect(fit.gradient.type).toBe('linear')
    const offsets = fit.gradient.stops.map((s) => s.offset)
    expect(offsets).toHaveLength(4)
    expect(offsets[1]).toBeCloseTo(0.35, 1)
    expect(offsets[2]).toBeCloseTo(0.7, 1)
    // Evenly spaced stops are several levels off on both sides of each turn.
    expect(fit.rms).toBeLessThan(1.5)
  })

  it('stay evenly spaced where that draws the shade as well', () => {
    const { xs, ys, cs } = sample((t) => mix(mix(SKY_TOP, SKY_LOW, t * 2), mix(SKY_LOW, SUN_OUT, t * 2 - 1), t < 0.5 ? 0 : 1))
    const fit = fitShading(xs, ys, cs)!
    expect(fit.gradient.stops.map((s) => s.offset)).toEqual([0, 0.5, 1])
  })

  it('never close in on a hard edge to draw it as a steep fade', () => {
    // Two flat colors side by side: no fade at all.
    const { xs, ys, cs } = sample((t) => (t < 0.42 ? SKY_TOP : SUN_OUT))
    const offsets = fitShading(xs, ys, cs)!.gradient.stops.map((s) => s.offset)
    for (let i = 1; i < offsets.length; i++) expect(offsets[i] - offsets[i - 1]).toBeGreaterThanOrEqual(0.2 - 1e-9)
  })
})

describe('oval fades', () => {
  const DARK: Rgb = [59, 63, 74]
  const PAGE: Rgb = [244, 241, 234]
  const sample = (paint: (x: number, y: number) => Rgb | null) => {
    const xs: number[] = []
    const ys: number[] = []
    const cs: Rgb[] = []
    for (let y = 0; y < 80; y++)
      for (let x = 0; x < 160; x++) {
        const c = paint(x, y)
        if (!c) continue
        xs.push(x)
        ys.push(y)
        cs.push(c)
      }
    return [xs, ys, cs] as const
  }

  it('finds a flat oval shadow: its center, its long radius and its squash', () => {
    const far = (x: number, y: number) => Math.hypot((x - 80) / 60, (y - 40) / 18)
    const fit = fitShading(...sample((x, y) => (far(x, y) < 0.9 ? mix(DARK, PAGE, far(x, y)) : null)))!
    const g = fit.gradient
    expect(g.type).toBe('radial')
    if (g.type !== 'radial') return
    expect(fit.rms).toBeLessThan(2)
    expect(Math.hypot(g.cx - 80, g.cy - 40)).toBeLessThan(1)
    expect(g.transform).toBeDefined()
    // Squashed to 18/60 down the page, and not across it.
    expect(g.transform![0]).toBeCloseTo(1, 1)
    expect(g.transform![3]).toBeCloseTo(0.3, 1)
    for (const [x, y] of [
      [80, 40],
      [110, 40],
      [80, 49],
      [100, 46],
    ])
      expect(Math.hypot(...colorAt(g, x, y).map((v, k) => v - mix(DARK, PAGE, far(x, y))[k]))).toBeLessThan(4)
  })

  it('finds one turned on its side', () => {
    const turn = Math.PI / 6
    const far = (x: number, y: number) => {
      const p = (x - 80) * Math.cos(turn) + (y - 40) * Math.sin(turn)
      const q = -(x - 80) * Math.sin(turn) + (y - 40) * Math.cos(turn)
      return Math.hypot(p / 50, q / 20)
    }
    const fit = fitShading(...sample((x, y) => (far(x, y) < 0.9 ? mix(DARK, PAGE, far(x, y)) : null)))!
    expect(fit.rms).toBeLessThan(2)
    expect(fit.gradient.transform).toBeDefined()
    for (const [x, y] of [
      [80, 40],
      [105, 55],
      [70, 50],
    ])
      expect(Math.hypot(...colorAt(fit.gradient, x, y).map((v, k) => v - mix(DARK, PAGE, far(x, y))[k]))).toBeLessThan(4)
  })

  it('is written to the SVG as a circle with a plain six-number matrix', () => {
    const far = (x: number, y: number) => Math.hypot((x - 80) / 60, (y - 40) / 18)
    const g = fitShading(...sample((x, y) => (far(x, y) < 0.9 ? mix(DARK, PAGE, far(x, y)) : null)))!.gradient
    const svg = toSvg({ width: 160, height: 80, paths: [{ d: 'M20 22L140 22L140 58L20 58Z', fill: '#999999', gradient: g }] })
    const m = /<radialGradient id="[^"]+" gradientUnits="userSpaceOnUse" cx="[\d.]+" cy="[\d.]+" r="[\d.]+" gradientTransform="matrix\(([^)]*)\)">/.exec(svg)
    expect(m).not.toBeNull()
    const numbers = m![1].split(' ')
    expect(numbers).toHaveLength(6)
    // Plain decimals: no exponent, no NaN, as the app's reader and every SVG viewer take them.
    for (const v of numbers) expect(v).toMatch(/^-?\d+(\.\d+)?$/)
    expect(numbers.map(Number)).toEqual(g.transform!.map((v) => Math.round(v * 1e5) / 1e5))
    // A squash too small to matter is written as 0, not 1e-7.
    const tiny = toSvg({ width: 10, height: 10, paths: [{ d: 'M0 0L9 0L9 9Z', fill: '#999999', gradient: { ...g, transform: [1, 1e-7, -1e-7, 0.3, 0, 28] } }] })
    expect(tiny).toContain('gradientTransform="matrix(1 0 0 0.3 0 28)"')
  })

  it('keeps a round one round', () => {
    const far = (x: number, y: number) => Math.hypot(x - 80, y - 40) / 36
    const fit = fitShading(...sample((x, y) => (far(x, y) < 0.9 ? mix(DARK, PAGE, far(x, y)) : null)))!
    expect(fit.gradient.type).toBe('radial')
    expect(fit.gradient.transform).toBeUndefined()
  })

  it('and a straight one straight', () => {
    const fit = fitShading(...sample((x, y) => mix(DARK, PAGE, (x + y) / 240)))!
    expect(fit.gradient.type).toBe('linear')
  })
})

describe('bands of one shade', () => {
  const W = 200
  const H = 80
  const WHITE: Rgb = [255, 255, 255]
  const FROM: Rgb = [255, 122, 89]
  const TO: Rgb = [255, 209, 102]
  const inside = (x: number, y: number) => x >= 20 && x < 180 && y >= 20 && y < 60
  const ramp = (x: number) => mix(FROM, TO, (x - 20) / 160)
  /** The regions' flat colors: the mean of their pixels, as a palette's tints would be. */
  const means = (px: Uint8Array, comp: Int32Array, n: number) => {
    const sums = Array.from({ length: n }, () => [0, 0, 0, 0])
    comp.forEach((id, i) => {
      for (let k = 0; k < 3; k++) sums[id][k] += px[i * 4 + k]
      sums[id][3]++
    })
    return sums.map((t) => t.slice(0, 3).map((v) => v / t[3]) as Rgb)
  }
  const regions = (label: (x: number, y: number) => number) => Int32Array.from({ length: W * H }, (_, i) => label(i % W, Math.floor(i / W)))

  it('are no gradient where a stem ends on a shelf of another color, however a JPEG blurs its end', () => {
    // A green stem, itself shaded along its length, ends on a tan shelf (lit a little toward its far edge), and its
    // last pixels fade into the tan.
    // Measured against how far apart green and tan are, that fade passed for a soft boundary: stem and shelf were
    // fitted as one shade, and the stem's lower end was drawn brown.
    const TOP: Rgb = [84, 104, 36]
    const LOW: Rgb = [118, 138, 52]
    const TAN: Rgb = [217, 126, 62]
    const LIT: Rgb = [237, 146, 76]
    const stem = (x: number, y: number) => x >= 54 && x < 66 && y >= 70 && y < 140
    const shelf = (x: number, y: number) => x >= 44 && x < 76 && y >= 140 && y < 156
    const w = 120
    const h = 200
    const px = image(w, h, (x, y) => {
      // A JPEG's noise on both, a few levels either way.
      const n = ((Math.floor(x) * 7 + Math.floor(y) * 13) % 9) - 4
      const noisy = (c: Rgb): Rgb => [c[0] + n, c[1] + n, c[2] + n]
      const green = mix(TOP, LOW, (y - 70) / 60)
      if (stem(x, y)) return noisy(mix(green, TAN, (y - 132) / 9))
      return shelf(x, y) ? noisy(mix(TAN, LIT, (y - 140) / 16)) : WHITE
    })
    const comp = Int32Array.from({ length: w * h }, (_, i) => (stem(i % w, Math.floor(i / w)) ? 1 : shelf(i % w, Math.floor(i / w)) ? 2 : 0))
    const colors = means(px, comp, 3)
    expect(shadings(px, w, h, comp, 3, (id) => colors[id])).toEqual([])
  })

  it('are one gradient though their seam runs along the rim for a stretch', () => {
    // The left band reaches 20 px into the right one along the top row: those cracks step to the white above.
    const px = image(W, H, (x, y) => (inside(x, y) ? ramp(x) : WHITE))
    const comp = regions((x, y) => (!inside(x, y) ? 0 : x < 100 || (y === 20 && x < 120) ? 1 : 2))
    const colors = means(px, comp, 3)
    const found = shadings(px, W, H, comp, 3, (id) => colors[id])
    expect(found.length).toBe(1)
    expect([...found[0].comps].sort()).toEqual([1, 2])
  })

  it('stay one gradient under a highlight that fades into them on one side', () => {
    const PALE: Rgb = [255, 244, 214]
    // A pale block, hard on three sides, fading into the shade over 12 px on its left.
    const block = (x: number, y: number) => x >= 60 && x < 76 && y >= 22 && y < 58
    const px = image(W, H, (x, y) => (!inside(x, y) ? WHITE : block(x, y) ? mix(ramp(x), PALE, (x - 60) / 12) : ramp(x)))
    const comp = regions((x, y) => (!inside(x, y) ? 0 : block(x, y) && x >= 66 ? 3 : x < 100 ? 1 : 2))
    const colors = means(px, comp, 4)
    const found = shadings(px, W, H, comp, 4, (id) => colors[id])
    expect(found.length).toBe(1)
    expect([...found[0].comps].sort()).toEqual([1, 2])
  })

  it('stay one gradient under a small soft-edged shadow, which is left out of it', () => {
    const DARK: Rgb = [90, 40, 30]
    // A dark blob that fades into the shade on every side: softly joined to it however the seam is read.
    const blob = (x: number, y: number) => Math.max(0, Math.min(1, (12 - Math.hypot(x - 70, y - 40)) / 8))
    const px = image(W, H, (x, y) => (!inside(x, y) ? WHITE : mix(ramp(x), DARK, blob(x, y))))
    const comp = regions((x, y) => (!inside(x, y) ? 0 : blob(x + 0.5, y + 0.5) > 0.5 ? 3 : x < 100 ? 1 : 2))
    const colors = means(px, comp, 4)
    const found = shadings(px, W, H, comp, 4, (id) => colors[id])
    expect(found.length).toBe(1)
    expect([...found[0].comps].sort()).toEqual([1, 2])
    expect(found[0].gradient.type).toBe('linear')
  })

  it('do the same in a small shade, which is fitted on all its pixels at once', () => {
    // Under 1,200 pixels, so there is no first fit on a quarter of them.
    const w = 100
    const h = 36
    const DARK: Rgb = [90, 40, 30]
    const within = (x: number, y: number) => x >= 15 && x < 85 && y >= 10 && y < 26
    const shade = (x: number) => mix(FROM, TO, (x - 15) / 70)
    const blob = (x: number, y: number) => Math.max(0, Math.min(1, (9 - Math.hypot(x - 38, y - 18)) / 8))
    const px = image(w, h, (x, y) => (!within(x, y) ? WHITE : mix(shade(x), DARK, blob(x, y))))
    const comp = Int32Array.from({ length: w * h }, (_, i) => {
      const x = i % w
      const y = Math.floor(i / w)
      return !within(x, y) ? 0 : blob(x + 0.5, y + 0.5) > 0.5 ? 3 : x < 50 ? 1 : 2
    })
    const colors = means(px, comp, 4)
    const found = shadings(px, w, h, comp, 4, (id) => colors[id])
    expect(found.length).toBe(1)
    expect([...found[0].comps].sort()).toEqual([1, 2])
  })

  it('stay in bands under a shadow that covers too much of them to leave out', () => {
    const DARK: Rgb = [90, 40, 30]
    // The same blob, over a third of the shade: that is not a shade with something on it.
    const blob = (x: number, y: number) => Math.max(0, Math.min(1, (34 - Math.hypot(x - 80, y - 40)) / 8))
    const px = image(W, H, (x, y) => (!inside(x, y) ? WHITE : mix(ramp(x), DARK, blob(x, y))))
    const comp = regions((x, y) => (!inside(x, y) ? 0 : blob(x + 0.5, y + 0.5) > 0.5 ? 3 : x < 100 ? 1 : 2))
    const colors = means(px, comp, 4)
    expect(shadings(px, W, H, comp, 4, (id) => colors[id])).toEqual([])
  })

  it('are no gradient when what they hold is a pattern, however softly they meet', () => {
    // Two regions that meet softly down the middle and ripple everywhere else: no gradient is near it.
    const ripple = (x: number, y: number) => 70 * Math.sin(x / 4) * Math.sin(y / 4) * Math.min(1, Math.abs(x - 100) / 30)
    const px = image(W, H, (x, y) => (!inside(x, y) ? WHITE : ([150 + ripple(x, y), 120 - ripple(x, y), 100] as Rgb)))
    const comp = regions((x, y) => (!inside(x, y) ? 0 : x < 100 ? 1 : 2))
    const colors = means(px, comp, 3)
    expect(shadings(px, W, H, comp, 3, (id) => colors[id])).toEqual([])
  })

  it('are one gradient each where two glows fade into the same flat panel, which stays as it is', () => {
    const PANEL: Rgb = [28, 34, 51]
    const LAMP: Rgb = [255, 233, 163]
    const far = (x: number, y: number) => Math.min(Math.hypot(x - 50, y - 40), Math.hypot(x - 150, y - 40))
    // Glows with no edge: the panel's region takes the last of each fade, and no one gradient draws both.
    const px = image(W, H, (x, y) => mix(LAMP, PANEL, far(x, y) / 36))
    const comp = regions((x, y) => {
      const ring = Math.floor(far(x + 0.5, y + 0.5) / 10)
      return ring > 2 ? 0 : 1 + ring + (x < 100 ? 0 : 3)
    })
    const colors = means(px, comp, 7)
    const found = shadings(px, W, H, comp, 7, (id) => colors[id])
    expect(found.map((f) => [...f.comps].sort()).sort()).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ])
    for (const f of found) expect(f.gradient.type).toBe('radial')
  })
})

describe('tracing', () => {
  const W = 240
  const H = 180
  // A sky shading down to pale, a shaded sun in it, and a flat house.
  const sun = (x: number, y: number) => Math.hypot(x - 168, y - 60) < 36
  const house = (x: number, y: number) => x >= 40 && x < 100 && y >= 110 && y < 170
  const paint = (x: number, y: number): Rgb => (house(x, y) ? [243, 237, 225] : sun(x, y) ? mix(SUN_IN, SUN_OUT, Math.hypot(x - 156, y - 48) / 60) : mix(SKY_TOP, SKY_LOW, y / H))
  const px = image(W, H, paint)
  const palette = [...tints(SKY_TOP, SKY_LOW, 4), ...tints(SUN_IN, SUN_OUT, 3), '#f3ede1']
  const opts = { mode: 'palette' as const, palette, speckle: 2, tolerance: 0.75, cornerAngle: 60 }

  it('draws bands of tints as one shape each, with a gradient', () => {
    const banded = trace(px, W, H, opts)
    const shaded = trace(px, W, H, { ...opts, gradients: true })
    expect(banded.paths.length).toBeGreaterThanOrEqual(8)
    expect(shaded.paths.length).toBe(3)
    const kinds = shaded.paths.map((p) => p.gradient?.type ?? 'flat').sort()
    expect(kinds).toEqual(['flat', 'linear', 'radial'])
    // The flat house keeps its colour; a shaded shape's fill is its average colour.
    expect(shaded.paths.find((p) => !p.gradient)!.fill).toBe('#f3ede1')
    expect(shaded.paths.every((p) => /^#[0-9a-f]{6}$/.test(p.fill))).toBe(true)
  })

  it('writes the gradients into the SVG', () => {
    const svg = toSvg(trace(px, W, H, { ...opts, gradients: true }))
    const ids = [...svg.matchAll(/Gradient id="([^"]+)" gradientUnits="userSpaceOnUse"/g)].map((m) => m[1])
    expect(ids).toHaveLength(2)
    for (const id of ids) expect(svg).toMatch(new RegExp(`fill="url\\(#${id}\\) #[0-9a-f]{6}"`))
    expect(svg).toMatch(/^<svg[^>]*>\n<defs>\n</)
    // Another drawing names its gradients differently, so both can sit in one page.
    const other = toSvg(trace(image(W, H, (x, y) => mix(SKY_TOP, SKY_LOW, x / W)), W, H, { ...opts, gradients: true }))
    const otherIds = [...other.matchAll(/Gradient id="([^"]+)"/g)].map((m) => m[1])
    expect(otherIds.length).toBeGreaterThan(0)
    expect(otherIds.some((id) => ids.includes(id))).toBe(false)
    expect(svg).toContain('<stop offset="0%" stop-color="#')
  })

  it('keeps a flat shape inside a shade', () => {
    // A flat disc in one of the sky's own tints, from lower down, stays a shape of its own.
    const DISC = mix(SKY_TOP, SKY_LOW, 150 / H)
    const disc = (x: number, y: number) => Math.hypot(x - 168, y - 60) < 30
    const px2 = image(W, H, (x, y) => (disc(x, y) ? DISC : mix(SKY_TOP, SKY_LOW, y / H)))
    const r = trace(px2, W, H, { ...opts, palette: tints(SKY_TOP, SKY_LOW, 4), gradients: true })
    expect(r.paths.filter((p) => p.gradient)).toHaveLength(1)
    expect(r.paths.filter((p) => !p.gradient)).toHaveLength(1)
  })

  it('leaves flat art alone', () => {
    const flat = image(W, H, (x, y) => (house(x, y) ? [243, 237, 225] : sun(x, y) ? SUN_OUT : y < 90 ? SKY_TOP : SKY_LOW))
    const flatOpts = { ...opts, palette: [hex(SKY_TOP), hex(SKY_LOW), hex(SUN_OUT), '#f3ede1'] }
    expect(toSvg(trace(flat, W, H, { ...flatOpts, gradients: true }))).toBe(toSvg(trace(flat, W, H, flatOpts)))
  })

  it('is off by default', () => {
    expect(trace(px, W, H, opts).paths.some((p) => p.gradient)).toBe(false)
  })
})

describe('painted art', () => {
  it("doesn't smear a face into the shadow beside it", () => {
    // Skin with a shadow along one side, drawn with a softened edge, and a palette
    // whose shadow colour is far off (as 16 peaks often are on a painted poster).
    const W = 160
    const H = 120
    const SKIN: Rgb = [240, 214, 172]
    const SHADOW: Rgb = [176, 150, 120]
    const px = image(W, H, (x, y) => mix(SKIN, SHADOW, (x - 110 + 3 * Math.sin(y / 9)) / 6))
    const r = trace(px, W, H, { mode: 'palette', palette: ['#f0d6ac', '#6c635c'], speckle: 2, tolerance: 0.75, cornerAngle: 60, gradients: true })
    expect(r.paths.some((p) => p.gradient)).toBe(false)
  })
})

describe('faint shading', () => {
  // A near-white background with a slight vignette (darker at the top left,
  // not along one straight ramp), banded by close tints, and a navy shape on it.
  const W = 240
  const H = 160
  const WHITE: Rgb = [253, 253, 254]
  const GREY: Rgb = [232, 232, 235]
  const navy = (x: number, y: number) => x >= 120 && x < 200 && y >= 80 && y < 130
  const vignette = (x: number, y: number): Rgb => (navy(x, y) ? [22, 33, 51] : mix(GREY, WHITE, Math.hypot(x / W, y / H) ** 0.7))
  const palette = ['#fdfdfe', '#f3f3f5', '#ebebed', '#162133']
  const opts = { mode: 'palette' as const, palette, speckle: 2, tolerance: 0.75, cornerAngle: 60 }

  it('traces a faint background gradient as one flat shape', () => {
    const r = trace(image(W, H, vignette), W, H, opts)
    expect(r.paths.map((p) => p.fill).sort()).toEqual(['#162133', '#fdfdfe'])
  })

  it('or as one shape still, where gradients are on', () => {
    const r = trace(image(W, H, vignette), W, H, { ...opts, gradients: true })
    expect(r.paths).toHaveLength(2)
  })

  it('keeps a pale fill on white, though as close', () => {
    // Its edge steps by the whole difference: a shape, not shading.
    const pale = (x: number, y: number) => Math.hypot(x - 60, y - 60) < 40
    const px = image(W, H, (x, y) => (navy(x, y) ? [22, 33, 51] : pale(x, y) ? [235, 235, 237] : pale(x - 3, y) ? [243, 243, 245] : WHITE))
    const r = trace(px, W, H, opts)
    expect(r.paths.map((p) => p.fill)).toContain('#ebebed')
  })

  it('keeps a pale fill on the vignette itself, in one of its own tints', () => {
    // In the lighter half, so its sharp edge parts it from the background's own bands.
    const disc = (x: number, y: number) => Math.hypot(x - 200, y - 40) < 25
    const r = trace(image(W, H, (x, y) => (disc(x, y) ? [235, 235, 237] : vignette(x, y))), W, H, opts)
    expect(r.paths.map((p) => p.fill).sort()).toEqual(['#162133', '#ebebed', '#fdfdfe'])
  })

  it('keeps every color when told to (your own palette)', () => {
    const r = trace(image(W, H, vignette), W, H, { ...opts, faint: false })
    expect(new Set(r.paths.map((p) => p.fill)).size).toBeGreaterThan(2)
  })
})
