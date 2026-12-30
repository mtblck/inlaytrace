import { describe, expect, it } from 'vitest'
import { parsePath } from './path'
import { tumblerWrap } from './tumbler'

const close = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol)

describe('tumblerWrap', () => {
  it('a straight tumbler is a rectangle its circumference wide', () => {
    const w = tumblerWrap({ top: 76, bottom: 76, height: 180 })
    expect(w.tapered).toBe(false)
    close(w.width, Math.PI * 76)
    expect(w.depth).toBe(180)
    expect(w.place({ x: 0, y: 10 })).toEqual({ x: w.width / 2, y: 10 })
  })

  it('a tapered tumbler keeps lengths on the cup: the top rim maps to an arc of the top circumference', () => {
    const t = { top: 90, bottom: 70, height: 160 }
    const w = tumblerWrap(t)
    expect(w.tapered).toBe(true)
    const slant = Math.hypot(t.height, (t.top - t.bottom) / 2)
    const outer = (slant * t.top) / (t.top - t.bottom)
    // Along the top rim: walking half the circumference either way reaches the band's two corners, on the outer radius.
    const apex = { x: w.width / 2, y: outer }
    for (const x of [-Math.PI * 45, 0, Math.PI * 45]) {
      const p = w.place({ x, y: 0 })
      close(Math.hypot(p.x - apex.x, p.y - apex.y), outer, 1e-6)
    }
    // Down the side: the bottom rim sits one slant nearer the apex.
    const b = w.place({ x: 0, y: t.height })
    close(Math.hypot(b.x - apex.x, b.y - apex.y), outer - slant, 1e-6)
    // An arc of length s on the cup is an arc of length s on the template.
    const a = w.place({ x: 10, y: 50 })
    const c = w.place({ x: -10, y: 50 })
    const r = outer - (50 * slant) / t.height
    const angle = Math.acos(((a.x - apex.x) * (c.x - apex.x) + (a.y - apex.y) * (c.y - apex.y)) / (r * r))
    close(angle * r, 20, 1e-6)
  })

  it("the outline is a closed band inside the template's box", () => {
    const w = tumblerWrap({ top: 90, bottom: 70, height: 160 })
    const [band] = parsePath(w.outline)
    expect(band.closed).toBe(true)
    for (const n of band.nodes) {
      expect(n.x).toBeGreaterThanOrEqual(-1e-3)
      expect(n.x).toBeLessThanOrEqual(w.width + 1e-3)
      expect(n.y).toBeGreaterThanOrEqual(-1e-3)
      expect(n.y).toBeLessThanOrEqual(w.depth + 1e-3)
    }
  })

  it('warp splits a long straight line into an arc', () => {
    const w = tumblerWrap({ top: 90, bottom: 70, height: 160 })
    const [line] = parsePath(w.warp('M-100 20L100 20'))
    expect(line.nodes.length).toBeGreaterThan(10)
    // Every point on the warped line is the same distance from the apex.
    const slant = Math.hypot(160, 10)
    const outer = (slant * 90) / 20
    const r = outer - (20 * slant) / 160
    for (const n of line.nodes) close(Math.hypot(n.x - w.width / 2, n.y - outer), r, 1e-2)
  })

  it('warp keeps a closed curve closed', () => {
    const w = tumblerWrap({ top: 90, bottom: 70, height: 160 })
    const [s] = parsePath(w.warp('M0 40C20 40 30 60 30 80C30 100 10 110 0 110C-20 110 -30 90 -30 80C-30 60 -20 40 0 40Z'))
    expect(s.closed).toBe(true)
    const first = s.nodes[0]
    const last = s.nodes[s.nodes.length - 1]
    expect(Math.hypot(first.x - last.x, first.y - last.y)).toBeGreaterThan(0.01)
  })

  it('a cup wider at the bottom flips the band', () => {
    const up = tumblerWrap({ top: 90, bottom: 70, height: 160 })
    const down = tumblerWrap({ top: 70, bottom: 90, height: 160 })
    close(up.width, down.width)
    // The narrow rim is on top for the second: its top center sits lower than the wide rim's would.
    expect(down.place({ x: 0, y: 0 }).y).toBeGreaterThan(up.place({ x: 0, y: 0 }).y)
  })

  it('refuses sizes that are not positive', () => {
    expect(() => tumblerWrap({ top: 0, bottom: 70, height: 160 })).toThrow()
  })
})
