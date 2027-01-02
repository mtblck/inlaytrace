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

  it('keeps a hairline a hairline in inches; art wider than the cup goes round overlaps', () => {
    const lines: Doc = { width: 1000, height: 1000, paths: [{ id: 'l', d: 'M100 500L900 500', fill: '#000000', stroke: 1 }] }
    const svg = wrapSvg(lines, NO_INKS, { ...inUnit(WRAP_DEFAULTS, 'in'), art: 3 })
    // 1 px on a 1,000 px drawing 3 in tall is 0.003 in, not rounded to 0.
    expect(svg).toContain('stroke-width="0.003"')
    // Dashes are in the wrap's units too.
    const dashed = wrapSvg({ ...lines, paths: [{ ...lines.paths[0], stroke: 10, line: { cap: 'butt', dash: [2, 1] } }] }, NO_INKS, { ...inUnit(WRAP_DEFAULTS, 'in'), art: 3 })
    expect(dashed).toContain('stroke-linecap="butt" stroke-linejoin="round" stroke-dasharray="0.06 0.03"')
    expect(artFit({ ...WRAP_DEFAULTS, art: 80 }, { width: 1000, height: 50 }).wraps).toBe(true)
  })
})
