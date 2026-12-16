import { describe, expect, it } from 'vitest'
import { findChains } from './chains'
import { barRegions } from './fitting'
import { finish } from './pause'
import type { ThinLine } from './ridges'

const W = 120
const H = 90

/** Region 0 above a slanted seam, 1 below it, and 2 where `inside` says, turned 30 degrees about the middle. */
function regions(inside: (along: number, across: number) => boolean) {
  const comp = new Int32Array(W * H)
  const area = [0, 0, 0]
  const c = Math.cos(Math.PI / 6)
  const s = Math.sin(Math.PI / 6)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const dx = x + 0.5 - 60
      const dy = y + 0.5 - 45
      const along = dx * c - dy * s
      const across = dx * s + dy * c
      const r = inside(along, across) ? 2 : across < 0 ? 0 : 1
      comp[y * W + x] = r
      area[r]++
    }
  return { comp, area }
}

function barsOf({ comp, area }: ReturnType<typeof regions>) {
  const taken = new Map<number, ThinLine>()
  barRegions(finish(findChains(comp, W, H)), comp, W, area, 1, taken)
  return taken
}

describe('barRegions', () => {
  it('reads a small slanted bar between two shapes as a line with one width', () => {
    const bar = barsOf(regions((along, across) => Math.abs(along) <= 18 && Math.abs(across) <= 2.5)).get(2)
    expect(bar).toBeDefined()
    expect(bar!.width).toBeGreaterThan(4.4)
    expect(bar!.width).toBeLessThan(5.6)
    const [a, , b] = bar!.pts
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThan(33)
    expect(Math.abs(Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 6) % Math.PI).toBeLessThan(0.05)
  })

  it('leaves a lens of the same size to its own outline', () => {
    expect(barsOf(regions((along, across) => (along / 18) ** 2 + (across / 4) ** 2 <= 1)).size).toBe(0)
  })
})
