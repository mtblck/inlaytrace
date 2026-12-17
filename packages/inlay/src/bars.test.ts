import { Resvg } from '@resvg/resvg-js'
import jpeg from 'jpeg-js'
import { describe, expect, it } from 'vitest'
import { findChains } from './chains'
import { barRegions, underStrokes } from './fitting'
import { trace } from './index'
import { parsePath } from './path'
import { finish } from './pause'
import { ontoThin, type ThinLine } from './ridges'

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
  // The picture: each region in a flat color of its own.
  const shades: [number, number, number][] = [
    [232, 231, 236],
    [163, 227, 197],
    [44, 58, 101],
    [250, 250, 250],
  ]
  barRegions(finish(findChains(comp, W, H)), comp, W, area, 1, taken, { at: (p) => shades[comp[Math.floor(p.y) * W + Math.floor(p.x)]], of: (r) => shades[r] })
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

  it('gives a bar whose pixels show round ends the outline of a pill', () => {
    const square = barsOf(regions((along, across) => Math.abs(along) <= 18 && Math.abs(across) <= 2.5)).get(2)!
    expect(square.round).toBe(false)
    const pill = barsOf(regions((along, across) => Math.abs(across) <= 2.5 && (Math.abs(along) <= 15.5 || Math.hypot(Math.abs(along) - 15.5, across) <= 2.5))).get(2)!
    expect(pill.round).toBe(true)
    // A point past the end and off to one side lands on the half circle there, not on a square corner.
    const [a, , b] = pill.pts
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    const dir = { x: (b.x - a.x) / len, y: (b.y - a.y) / len }
    const tip = { x: b.x + dir.x * 0.5, y: b.y + dir.y * 0.5 }
    const center = { x: tip.x - (dir.x * pill.width) / 2, y: tip.y - (dir.y * pill.width) / 2 }
    const corner = { x: tip.x - (dir.y * pill.width) / 2, y: tip.y + (dir.x * pill.width) / 2 }
    const on = ontoThin(pill, corner)
    expect(Math.hypot(on.x - center.x, on.y - center.y)).toBeCloseTo(pill.width / 2, 5)
    expect(Math.hypot(on.x - corner.x, on.y - corner.y)).toBeGreaterThan(0.5)
  })

  it('leaves a row of teeth, as long and as full as a bar, to its own outline', () => {
    // One side straight, the other scalloped 2 px deep every 8 px.
    expect(barsOf(regions((along, across) => Math.abs(along) <= 16 && across >= -4 && across <= 3 + 2 * Math.sin((along * Math.PI) / 4))).size).toBe(0)
  })

  it('leaves a lens of the same size to its own outline', () => {
    expect(barsOf(regions((along, across) => (along / 18) ** 2 + (across / 4) ** 2 <= 1)).size).toBe(0)
  })

  it('leaves a bar with a mark inside it to its own outline: the mark moved onto the bar would cover it', () => {
    const r = regions((along, across) => Math.abs(along) <= 18 && Math.abs(across) <= 2.5)
    // A 2 x 2 px glint in the middle of the bar, a region of its own.
    for (const [x, y] of [[59, 44], [60, 44], [59, 45], [60, 45]]) {
      expect(r.comp[y * W + x]).toBe(2)
      r.comp[y * W + x] = 3
      r.area[2]--
    }
    r.area.push(4)
    expect(barsOf(r).get(2)).toBeUndefined()
  })
})

describe('underStrokes', () => {
  it('moves an edge that runs under a stroke onto the stroke, and leaves one that only crosses it', () => {
    const under = underStrokes([[{ x: 10, y: 20.4 }, { x: 70, y: 20.4 }]], W, H)
    const chain = (pts: { x: number; y: number }[]) => ({ pts, closed: false, left: 0, right: 1, from: 0, to: 1 }) as never
    const along = Array.from({ length: 30 }, (_, k) => ({ x: 15 + 2 * k, y: k % 2 ? 21 : 20 }))
    const moved = under(chain(along))!
    expect(moved).toBeDefined()
    expect(moved[0]).toEqual(along[0])
    for (const p of moved.slice(1, -1)) expect(p.y).toBeCloseTo(20.4, 5)
    const across = Array.from({ length: 30 }, (_, k) => ({ x: 40, y: 5 + k }))
    expect(under(chain(across))).toBeUndefined()
    // A small shape that sits on the stroke keeps its outline: moved onto the line it would have no area.
    expect(under({ ...(chain(along) as object), closed: true } as never)).toBeUndefined()
  })
})

describe('a pill in a trace', () => {
  it('ends on half circles where the shapes on both sides meet it', () => {
    // A light case over a green base, and on their seam a navy slot with round ends, 30 px long and 6 px wide.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90"><rect width="120" height="90" fill="#e8e7ec"/><rect y="45" width="120" height="45" fill="#a3e3c5"/><rect x="45" y="42" width="30" height="6" rx="3" fill="#2c3a65"/></svg>`
    const r = new Resvg(svg, { fitTo: { mode: 'width', value: 120 }, background: '#ffffff', font: { loadSystemFonts: false } }).render()
    const px = Uint8Array.from(r.pixels)
    // Dimmed pixels and a JPEG's loss, so the trace reads it as a JPEG.
    for (let i = 0; i < px.length; i += 20) for (let k = 0; k < 3; k++) px[i + k] = Math.max(0, px[i + k] - 20)
    const d = jpeg.decode(jpeg.encode({ data: px, width: r.width, height: r.height }, 90).data, { useTArray: true, formatAsRGBA: true })
    const out = trace({ data: d.data, width: d.width, height: d.height }, { preset: 'logo' })
    const slot = out.paths.filter((p) => {
      const [red, green, blue] = [1, 3, 5].map((k) => parseInt(p.fill.slice(k, k + 2), 16))
      return red < 90 && green < 100 && blue > 60 && blue < 140
    })
    expect(slot).toHaveLength(1)
    const nodes = parsePath(slot[0].d).flatMap((sub) => sub.nodes)
    // Every node lies on the pill: within its half width (and a little) of the slot's middle line, the ends too.
    for (const n of nodes) {
      const x = Math.min(72, Math.max(48, n.x))
      expect(Math.hypot(n.x - x, n.y - 45)).toBeLessThan(3.6)
    }
    // And the two seams end on its round ends, at the slot's height.
    const ends = nodes.filter((n) => Math.abs(n.y - 45) < 1 && (n.x < 47 || n.x > 73))
    expect(ends.length).toBeGreaterThanOrEqual(2)
  })
})
