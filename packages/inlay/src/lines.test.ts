import { describe, expect, it } from 'vitest'
import { lineInk } from './lines'
import { trace } from './index'

/**
 * 200 × 160, a painted drawing: a dark blue-gray mug body (lightness ~60, 70 px
 * wide) and an orange pot (~120), each outlined in black 4 px wide, on white.
 * Line art's plain split takes the mug body as ink with its outline.
 */
function painted() {
  const width = 200
  const height = 160
  const data = new Uint8ClampedArray(width * height * 4)
  const inBox = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x >= x0 && x < x1 && y >= y0 && y < y1
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let c = [255, 255, 255]
      const mug = inBox(x, y, 20, 30, 90, 130)
      const pot = inBox(x, y, 110, 40, 180, 130)
      if (mug) c = [50, 62, 75]
      if (pot) c = [205, 105, 50]
      const edge = (x0: number, y0: number, x1: number, y1: number) => inBox(x, y, x0 - 2, y0 - 2, x1 + 2, y1 + 2) && !inBox(x, y, x0 + 2, y0 + 2, x1 - 2, y1 - 2)
      if (edge(20, 30, 90, 130) || edge(110, 40, 180, 130)) c = [10, 10, 10]
      data.set([...c, 255], (y * width + x) * 4)
    }
  return { data, width, height }
}

/** How many pixels of `rgba` are ink (dark) inside the box. */
function inkIn(rgba: ArrayLike<number>, width: number, x0: number, y0: number, x1: number, y1: number) {
  let n = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (rgba[(y * width + x) * 4]! < 128) n++
  return n
}

describe('lineInk (linesOnly)', () => {
  it('keeps the outlines of a painted drawing and leaves out its dark fill', () => {
    const img = painted()
    const found = lineInk(img.data, img.width, img.height)!
    expect(found).not.toBeNull()
    // The mug's middle is dark, but not darker than both its sides: no ink.
    expect(inkIn(found.rgba, img.width, 30, 40, 80, 120)).toBe(0)
    // Its outline, all four sides, is ink, at its drawn width (4 px), not wider.
    for (const [x0, y0, x1, y1] of [
      [18, 60, 22, 100],
      [88, 60, 92, 100],
      [40, 28, 70, 32],
      [40, 128, 70, 132],
    ] as const)
      expect(inkIn(found.rgba, img.width, x0, y0, x1, y1)).toBe((x1 - x0) * (y1 - y0))
    expect(inkIn(found.rgba, img.width, 23, 60, 25, 100)).toBe(0)
    // The radius covers the line (at least half its width) and stays well under the fill's.
    expect(found.radius).toBeGreaterThanOrEqual(2)
    expect(found.radius).toBeLessThan(20)
  })

  it('traces the drawing as outlines with lineart, where the plain split fills the mug', () => {
    const img = painted()
    const plain = trace(img, { preset: 'lineart' })
    const lines = trace(img, { preset: 'lineart', linesOnly: true })
    // Plain: the mug is one solid shape (no hole); lines only: two rings, each a shape with a hole.
    const holes = (r: typeof plain) => r.paths.reduce((n, p) => n + (p.d.match(/M/g)?.length ?? 0) - 1, 0)
    expect(holes(lines)).toBeGreaterThan(holes(plain))
  })

  it('finds no lines in an image with none, so the plain split is used', () => {
    const width = 80
    const height = 80
    const data = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < width * height; i++) data.set(i % width < 40 ? [0, 0, 0, 255] : [255, 255, 255, 255], i * 4)
    expect(lineInk(data, width, height)).toBeNull()
    // trace still draws the black half.
    expect(trace({ data, width, height }, { preset: 'lineart', linesOnly: true }).paths.length).toBeGreaterThan(0)
  })

  /** A white image with black (or gray, `v`) vertical lines: [x, width] each. */
  function stripes(width: number, height: number, lines: [number, number, number][]) {
    const data = new Uint8ClampedArray(width * height * 4).fill(255)
    for (const [x0, w, v] of lines) for (let y = 0; y < height; y++) for (let x = x0; x < x0 + w; x++) data.set([v, v, v, 255], (y * width + x) * 4)
    return data
  }

  it('keeps a line along the edge of the image', () => {
    const data = stripes(
      200,
      200,
      [0, 40, 80, 120, 160].map((x) => [x, 4, 0] as [number, number, number]),
    )
    const found = lineInk(data, 200, 200)!
    expect(inkIn(found.rgba, 200, 0, 0, 4, 200)).toBe(4 * 200)
    expect(inkIn(found.rgba, 200, 40, 0, 44, 200)).toBe(4 * 200)
  })

  it('keeps a gray line beside a black one at its own width', () => {
    const lines: [number, number, number][] = []
    for (let x = 10; x < 180; x += 30) lines.push([x, 4, 0], [x + 6, 3, 160])
    const found = lineInk(stripes(200, 200, lines), 200, 200)!
    expect(inkIn(found.rgba, 200, 16, 0, 19, 200)).toBe(3 * 200)
    expect(inkIn(found.rgba, 200, 14, 0, 16, 200)).toBe(0)
  })

  it('finds the same lines on an image past the search size (searched on a shrunk copy)', () => {
    // 2051 px wide (shrunk by 3, a partial block at the right edge): 8 px lines every 120 px, and a dark fill 300 px wide.
    const width = 2051
    const height = 300
    const lines: [number, number, number][] = []
    for (let x = 40; x < 1500; x += 120) lines.push([x, 8, 0])
    lines.push([1600, 300, 60])
    const data = stripes(width, height, lines)
    const found = lineInk(data, width, height)!
    expect(found).not.toBeNull()
    // Every line whole and no wider; the fill left out.
    for (let x = 40; x < 1500; x += 120) {
      expect(inkIn(found.rgba, width, x, 0, x + 8, height)).toBe(8 * height)
      expect(inkIn(found.rgba, width, x + 9, 0, x + 12, height)).toBe(0)
    }
    expect(inkIn(found.rgba, width, 1620, 0, 1880, height)).toBe(0)
    // The radius, scaled back from the copy, covers half the line.
    expect(found.radius).toBeGreaterThanOrEqual(4)
    expect(found.radius % 3).toBe(0)
  })
})
