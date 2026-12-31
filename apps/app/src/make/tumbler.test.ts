import { describe, expect, it } from 'vitest'
import { artFit, inUnit, wrapProblem, wrapSvg, WRAP_DEFAULTS } from './tumbler'
import { NO_INKS, type Doc } from '../lib/doc'

// A 100 × 50 drawing: a white background and a black bar across its middle.
const doc: Doc = {
  width: 100,
  height: 50,
  paths: [
    { id: 'bg', d: 'M0 0L100 0L100 50L0 50Z', fill: '#ffffff' },
    { id: 'bar', d: 'M10 20L90 20L90 30L10 30Z', fill: '#000000' },
  ],
}
const numbers = (s: string) => s.match(/-?\d+(\.\d+)?/g)!.map(Number)

describe('tumbler wraps', () => {
  it('a straight cup is a rectangle its circumference wide, sized in the unit, with the art centered', () => {
    const svg = wrapSvg(doc, NO_INKS, { ...WRAP_DEFAULTS, top: 80, bottom: 80, height: 100, art: 40 })
    expect(svg).toContain(`width="${Math.round(Math.PI * 80 * 1000) / 1000}mm"`)
    expect(svg).toContain('height="100mm"')
    expect(svg).toContain('id="wrap-outline"')
    // Background left out: only the bar, 64 wide (80 px at 0.8 per px) and centered on the wrap.
    expect(svg).not.toContain('#ffffff')
    const xs = numbers(svg.match(/<path d="([^"]+)" fill="#000000"/)![1]).filter((_, i) => i % 2 === 0)
    const mid = (Math.PI * 80) / 2
    expect(Math.min(...xs)).toBeCloseTo(mid - 32, 3)
    expect(Math.max(...xs)).toBeCloseTo(mid + 32, 3)
  })

  it('a tapered cup bends the art into an arc, wider than its height', () => {
    const svg = wrapSvg(doc, NO_INKS, { ...WRAP_DEFAULTS, noBackground: false })
    expect(svg).toContain('#ffffff')
    const [w, h] = numbers(svg.match(/viewBox="([^"]+)"/)![1]).slice(2)
    expect(w).toBeGreaterThan(Math.PI * 72)
    expect(h).toBeGreaterThan(WRAP_DEFAULTS.height)
  })

  it('says what is wrong with sizes that can’t make a wrap', () => {
    expect(wrapProblem({ ...WRAP_DEFAULTS, top: NaN })).toMatch(/diameters/)
    expect(wrapProblem({ ...WRAP_DEFAULTS, art: 200 })).toMatch(/taller/)
    expect(() => wrapSvg(doc, NO_INKS, { ...WRAP_DEFAULTS, height: 0 })).toThrow(/diameters/)
    expect(wrapProblem(WRAP_DEFAULTS)).toBeNull()
  })

  it('warns when the art goes more than halfway round, and converts units', () => {
    expect(artFit({ ...WRAP_DEFAULTS, art: 80 }, { width: 400, height: 50 }).past).toBe(true)
    expect(artFit({ ...WRAP_DEFAULTS, art: 40 }, doc).past).toBe(false)
    const inches = inUnit(WRAP_DEFAULTS, 'in')
    expect(inches).toMatchObject({ unit: 'in', top: 3.54, height: 4.72 })
    expect(inUnit(inches, 'mm').top).toBeCloseTo(89.9, 1)
  })
})
