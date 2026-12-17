import { describe, expect, it } from 'vitest'
import { bandPoints } from './bands'
import type { Chain } from './chains'
import type { Rgb } from './palette'
import type { Pt } from './path'

/**
 * A light line `tall` px thick (down a column) between two dark shapes, slanting down to the right and drawn
 * anti-aliased; and the chain along its upper edge, as the pixels have it.
 */
function slanted(tall: number, w = 60, h = 40) {
  const mid = (x: number) => 10.3 + 0.2 * x
  const rgba = new Uint8ClampedArray(w * h * 4)
  const comp = new Int32Array(w * h)
  const top: number[] = []
  for (let x = 0; x < w; x++) {
    top.push(-1)
    for (let y = 0; y < h; y++) {
      const m = mid(x + 0.5)
      const cover = Math.max(0, Math.min(y + 1, m + tall / 2) - Math.max(y, m - tall / 2))
      const v = Math.round(20 + cover * 220)
      rgba.set([v, v, v, 255], (y * w + x) * 4)
      const on = cover >= 0.5
      comp[y * w + x] = on ? 1 : y < m ? 0 : 2
      if (on && top[x] < 0) top[x] = y
    }
  }
  const pts: Pt[] = [{ x: 0, y: top[0] }]
  for (let x = 1; x < w; x++) if (top[x] !== top[x - 1]) pts.push({ x, y: top[x - 1] }, { x, y: top[x] })
  pts.push({ x: w, y: top[w - 1] })
  const chain: Chain = { pts, closed: false, left: 0, right: 1, from: 0, to: 1, first: { x: 1, y: 0 }, last: { x: 1, y: 0 } }
  return { rgba, comp, w, h, chain, mid }
}

const rgbOf = (id: number): Rgb => (id === 1 ? [240, 240, 240] : [20, 20, 20])

describe('bandPoints', () => {
  it("places a thin line's edge half its width from its middle, between pixels", () => {
    const tall = 1.2
    const { rgba, comp, w, h, chain, mid } = slanted(tall)
    const band = bandPoints(chain, comp, w, h, rgba, rgbOf)
    expect(band).not.toBeNull()
    expect(band!.placed).toBeGreaterThan(30)
    // Away from the chain's ends, every point lies on the line's true upper edge, not on the pixel steps.
    let worst = 0
    for (const p of band!.pts.slice(4, -4)) worst = Math.max(worst, Math.abs(p.y - (mid(p.x) - tall / 2)))
    expect(worst).toBeLessThan(0.15)
  })

  it('leaves the edge of a broad shape alone', () => {
    const { rgba, comp, w, h, chain } = slanted(8)
    expect(bandPoints(chain, comp, w, h, rgba, rgbOf)).toBeNull()
  })
})
