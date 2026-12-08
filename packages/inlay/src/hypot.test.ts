import { describe, expect, it } from 'vitest'
import { hypot2, hypot3 } from './hypot'

/** A tiny deterministic generator, so a failure repeats. */
function random(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

describe('hypot2 and hypot3', () => {
  it('give the same bits as Math.hypot', () => {
    const r = random(7)
    // Pixel offsets, half pixels, OKLab steps, channel differences, tiny and huge values.
    const kinds = [() => (r() - 0.5) * 2000, () => Math.round((r() - 0.5) * 600) / 2, () => (r() - 0.5) * 2, () => (r() - 0.5) * 1e-3, () => Math.round(r() * 255) - Math.round(r() * 255), () => (r() - 0.5) * 1e300]
    for (let k = 0; k < 300_000; k++) {
      const [x, y, z] = [kinds[k % 6](), kinds[(k * 7 + 3) % 6](), kinds[(k * 13 + 1) % 6]()]
      if (!Object.is(hypot2(x, y), Math.hypot(x, y))) expect([x, y, hypot2(x, y)]).toEqual([x, y, Math.hypot(x, y)])
      if (!Object.is(hypot3(x, y, z), Math.hypot(x, y, z))) expect([x, y, z, hypot3(x, y, z)]).toEqual([x, y, z, Math.hypot(x, y, z)])
    }
  })

  it('match it on zeros, infinities and NaN', () => {
    const special = [0, -0, 1, -1, 3, 4, 1e-300, 1e300, Infinity, -Infinity, NaN]
    for (const x of special)
      for (const y of special) {
        expect(hypot2(x, y)).toBe(Math.hypot(x, y))
        for (const z of special) expect(hypot3(x, y, z)).toBe(Math.hypot(x, y, z))
      }
  })
})
