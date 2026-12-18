import { describe, expect, it } from 'vitest'
import { runTraceAsync, runTraceFull } from './run'
import { settingsFor, toTraceOptions } from './presets'

describe('runTraceAsync', () => {
  it('tells each stage once, in the tracer’s order, and traces as runTraceFull does', async () => {
    const w = 48
    const h = 32
    const px = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set((x - 16) ** 2 + (y - 16) ** 2 < 100 ? [214, 64, 32, 255] : x > 30 && y > 8 && y < 24 ? [40, 80, 200, 255] : [246, 242, 234, 255], (y * w + x) * 4)
    const options = toTraceOptions(settingsFor('logo'))
    const stages: string[] = []
    const told = await runTraceAsync(px.slice(), w, h, options, undefined, (s) => stages.push(s))
    const order = ['deblur', 'palette', 'label', 'clean', 'regions', 'fit', 'shapes']
    expect(stages.length).toBeGreaterThanOrEqual(3)
    expect(new Set(stages).size).toBe(stages.length)
    expect(stages).toEqual(order.filter((s) => stages.includes(s)))
    expect(told.svg).toBe(runTraceFull(px.slice(), w, h, options).svg)
    expect((await runTraceAsync(px.slice(), w, h, options)).svg).toBe(told.svg)
  })
})
