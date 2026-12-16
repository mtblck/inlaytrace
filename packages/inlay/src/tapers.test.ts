import { describe, expect, it } from 'vitest'
import { joinTapers } from './tapers'
import { fitChain, type Cubic } from './fit'
import type { Rgb } from './palette'

const W = 60
const H = 40
const GROUND: Rgb = [190, 192, 200]
const INK: Rgb = [4, 4, 6]

/** A picture and its labels, painted pixel by pixel: `at` gives each pixel's color and label. */
function picture(at: (x: number, y: number) => { rgb: Rgb; label: number }) {
  const rgba = new Uint8ClampedArray(W * H * 4)
  const labels = new Int32Array(W * H)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = at(x, y)
      rgba.set([...p.rgb, 255], (y * W + x) * 4)
      labels[y * W + x] = p.label
    }
  return { rgba, labels }
}
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/**
 * A wedge of ink along row 20: 9 px tall at x = 5, narrowing to 1 px by x = 30, then one pixel tall and fading
 * out to x = `to`. Where it fades (`dim` of the way back to the ground) the palette called it `as`.
 */
const wedge = (to: number, dim: number, as: number, gap?: [number, number]) =>
  picture((x, y) => {
    const half = x < 5 ? -1 : x <= 30 ? Math.round(((30 - x) / 25) * 4) : x <= to ? 0 : -1
    if (Math.abs(y - 20) > half) return { rgb: GROUND, label: 0 }
    const faded = x > 30 || (gap && x >= gap[0] && x <= gap[1])
    return faded ? { rgb: mix(INK, GROUND, dim), label: as } : { rgb: INK, label: 1 }
  })

describe('joinTapers', () => {
  const rgbs = [GROUND, INK, [96, 104, 120] as Rgb]

  it("follows a taper's fading pixels out to its point", () => {
    const { rgba, labels } = wedge(36, 0.45, 0)
    expect(joinTapers(labels, W, H, rgba, rgbs)).toBe(true)
    for (let x = 31; x <= 36; x++) expect(labels[20 * W + x]).toBe(1)
    // And no further, nor any wider.
    expect(labels[20 * W + 38]).toBe(0)
    expect(labels[19 * W + 34]).toBe(0)
  })

  it('joins a taper across the pixels where it dimmed into another shade', () => {
    // Its last stretch, x 31 to 36, is ink again past a dim gap the palette gave a slate.
    const { rgba, labels } = picture((x, y) => {
      const half = x < 5 ? -1 : x <= 26 ? Math.round(((30 - x) / 25) * 4) : x <= 36 ? 0 : -1
      if (Math.abs(y - 20) > half) return { rgb: GROUND, label: 0 }
      return x >= 27 && x <= 29 ? { rgb: mix(INK, GROUND, 0.5), label: 2 } : { rgb: INK, label: 1 }
    })
    expect(joinTapers(labels, W, H, rgba, rgbs)).toBe(true)
    for (let x = 20; x <= 36; x++) expect(labels[20 * W + x]).toBe(1)
  })

  it('leaves the gray gap between two dark shapes alone', () => {
    // Two keys a pixel apart; the gap's blur left dashes of a mid shade along it.
    const key: Rgb = [44, 58, 102]
    const mid: Rgb = [132, 157, 162]
    const { rgba, labels } = picture((x, y) => {
      if (y < 8 || y > 32 || x < 6 || x > 54) return { rgb: GROUND, label: 0 }
      if (y === 20) return x % 5 < 2 ? { rgb: mid, label: 2 } : { rgb: mix(mid, GROUND, 0.4), label: 0 }
      return { rgb: key, label: 1 }
    })
    const before = labels.slice()
    expect(joinTapers(labels, W, H, rgba, [GROUND, key, mid])).toBe(false)
    expect([...labels]).toEqual([...before])
  })

  it('does not take a stripe of another color for the taper of a brighter one', () => {
    // A blue stripe between black and navy, with a few cyan pixels at its end: the stripe is nearer cyan than
    // either side, all the way along.
    const blue: Rgb = [8, 130, 240]
    const cyan: Rgb = [30, 210, 250]
    const navy: Rgb = [28, 66, 120]
    const { rgba, labels } = picture((x, y) => {
      if (y < 19) return { rgb: INK, label: 1 }
      if (y > 21) return { rgb: navy, label: 3 }
      return x >= 50 ? { rgb: cyan, label: 2 } : { rgb: blue, label: 0 }
    })
    const before = labels.slice()
    joinTapers(labels, W, H, rgba, [blue, INK, cyan, navy])
    expect([...labels]).toEqual([...before])
  })

  it("folds a taper's last stretch, labeled a second black, into the taper", () => {
    const { rgba, labels } = wedge(38, 0, 2)
    expect(joinTapers(labels, W, H, rgba, [GROUND, INK, [3, 7, 16]])).toBe(true)
    for (let x = 31; x <= 38; x++) expect(labels[20 * W + x]).toBe(1)
  })
})

describe('a point two colors share', () => {
  it('gives each color its own side of the fading tip', () => {
    // A fang, its upper half ink and its lower half red, narrowing to a row of each by x = 30; past that both
    // fade for four pixels, which the palette called the ground.
    const RED: Rgb = [150, 20, 24]
    const { rgba, labels } = picture((x, y) => {
      const half = x < 5 ? -1 : x <= 30 ? Math.max(1, Math.round(((30 - x) / 25) * 4)) : x <= 34 ? 1 : -1
      const up = y < 20
      if (up ? 20 - y > half : y - 19 > half) return { rgb: GROUND, label: 0 }
      const own = up ? INK : RED
      return x > 30 ? { rgb: mix(own, GROUND, 0.5), label: 0 } : { rgb: own, label: up ? 1 : 2 }
    })
    expect(joinTapers(labels, W, H, rgba, [GROUND, INK, RED])).toBe(true)
    for (let x = 31; x <= 33; x++) {
      expect(labels[19 * W + x]).toBe(1)
      expect(labels[20 * W + x]).toBe(2)
    }
  })
})

describe('a point in a JPEG', () => {
  const far = (cubics: Cubic[], p: { x: number; y: number }) => Math.min(...cubics.flatMap((c) => [c[0], c[3]]).map((q) => Math.hypot(q.x - p.x, q.y - p.y)))
  // A taper 6 px wide at its base, 1.2 px at its end, 22 long, closed by a round end: what a
  // point's outline is once blur has taken its last pixels.
  const side = Array.from({ length: 45 }, (_, i) => ({ x: i / 2, y: 3 - (i * 2.4) / 44 }))
  const cap = Array.from({ length: 7 }, (_, i) => ({ x: 22 + 0.6 * Math.sin(((i + 1) * Math.PI) / 8), y: 0.6 * Math.cos(((i + 1) * Math.PI) / 8) }))
  const sliver = [...side, ...cap, ...side.map((p) => ({ x: p.x, y: -p.y })).reverse()]
  const o = { tolerance: 1, cornerAngle: 60, smoothing: 1, shapes: false, snap: false }

  it('keeps a node at the tip, no further out than the pixels that were followed go', () => {
    expect(far(fitChain(sliver, true, { ...o, lossy: true, tips: [{ x: 22, y: 0 }] }), { x: 22.6, y: 0 })).toBeLessThanOrEqual(1.5 + 1e-6)
    // Any other sliver's point is where its sides would meet, well past the round end.
    expect(far(fitChain(sliver, true, { ...o, lossy: true }), { x: 22.6, y: 0 })).toBeGreaterThan(2)
    expect(far(fitChain(sliver, true, o), { x: 22.6, y: 0 })).toBeGreaterThan(2)
  })
})

describe('a scalloped edge', () => {
  // 2 px each way every 8 px, a point per pixel: a row of teeth, the edge of a stamp.
  const wave = Array.from({ length: 81 }, (_, x) => ({ x, y: 2 * Math.sin((x * Math.PI) / 4) }))
  const swing = (cubics: Cubic[]) => {
    let lo = Infinity
    let hi = -Infinity
    for (const [a, b, c, d] of cubics)
      for (let t = 0; t <= 1; t += 0.05) {
        const y = (1 - t) ** 3 * a.y + 3 * (1 - t) ** 2 * t * b.y + 3 * (1 - t) * t * t * c.y + t ** 3 * d.y
        if (y < lo) lo = y
        if (y > hi) hi = y
      }
    return hi - lo
  }
  // Illustration's tolerance.
  const o = { tolerance: 0.75, cornerAngle: 60, shapes: false, snap: false }

  it('keeps its waves, where the smoothing over pixel steps would iron them flat', () => {
    expect(swing(fitChain(wave, false, o))).toBeGreaterThan(2.5)
  })

  it('is still smoothed in stacked shapes, whose bands wobble on their own', () => {
    expect(swing(fitChain(wave, false, { ...o, stacked: true }))).toBeLessThan(swing(fitChain(wave, false, o)) - 0.5)
  })

  it('leaves half a pixel of noise on a straight edge smoothed away', () => {
    const noisy = Array.from({ length: 81 }, (_, x) => ({ x, y: 0.4 * Math.sin(x * 1.7) }))
    expect(swing(fitChain(noisy, false, o))).toBeLessThan(0.5)
  })
})

describe('a row of teeth', () => {
  // A saw edge: `deep` px from trough to crest every 9 px, a point each half pixel.
  const saw = (deep: number) =>
    Array.from({ length: 145 }, (_, i) => {
      const x = i / 2
      const t = (x % 9) / 9
      return { x, y: deep * (t < 0.5 ? 2 * t : 2 - 2 * t) }
    })
  const o = { tolerance: 0.75, cornerAngle: 60, shapes: false, snap: false, lossy: true }
  /** How many of the saw's crests and troughs (every 4.5 px, the ends aside) have a node within 0.75 px. */
  const pointed = (deep: number) => {
    const nodes = fitChain(saw(deep), false, o).map((c) => c[0])
    let hits = 0
    for (let k = 2; k <= 13; k++) if (nodes.some((p) => Math.hypot(p.x - k * 4.5, p.y - (k % 2 ? deep : 0)) <= 0.75)) hits++
    return hits
  }

  it('gets a corner at every crest and trough when they stand 2 px or more apart', () => {
    expect(pointed(3.5)).toBe(12)
  })

  it('does not when the edge only wobbles by a pixel', () => {
    expect(pointed(1)).toBeLessThan(6)
  })
})
