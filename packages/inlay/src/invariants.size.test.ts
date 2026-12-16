/**
 * Invariants at size: a 10k-hole halftone in linear time, and (INLAY_SLOW=1) a 3200 px trace.
 * The checker and the overview are in invariants.testkit.ts.
 */
import { describe, expect, it } from 'vitest'
import { trace, traceAsync } from './index'

import { coverage, fixtures, lossy, render } from './invariants.testkit'

// #356: every dot of a halftone is a hole in the shape under it, and dropping those holes once took time growing with
// their count squared: the shapes stage took 2 s at 10k holes (0.1 s cut out to tile), and minutes at 3200 px.
it('many holes: a 1200 px halftone (10k dots) assembles its shapes in linear time, covered', async () => {
  const w = 1200
  const data = new Uint8Array(w * w * 4)
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      // Square dots: round ones each try for a circle, 4 ms a dot, and that would be most of what this times.
      const dot = x % 12 >= 2 && x % 12 < 10 && y % 12 >= 2 && y % 12 < 10
      data.set(dot ? [200, 40, 40, 255] : [250, 250, 245, 255], (y * w + x) * 4)
    }
  const took: Record<string, number> = {}
  let stage = ''
  let since = performance.now()
  const r = await traceAsync(
    { data, width: w, height: w },
    {
      preset: 'logo',
      onProgress: (s) => {
        const now = performance.now()
        if (stage) took[stage] = (took[stage] ?? 0) + now - since
        ;[stage, since] = [s.stage, now]
      },
    },
  )
  took[stage] = (took[stage] ?? 0) + performance.now() - since
  expect(r.paths.length).toBeGreaterThan(10_000)
  // As a share of the trace, so a slow runner doesn't fail it: about 3% now, a third when it grew with the square.
  const all = Object.values(took).reduce((a, b) => a + b, 0)
  expect(took.shapes / all).toBeLessThan(0.15)
  // Gaps only: which of 10k shapes overlap which is more than this needs.
  expect(coverage(r, 0).gapAt).toEqual([])
})

// A 3200 px trace, timed, with the memory it took (resident, as typed arrays are most of it) and its gaps. Too slow
// for every CI run (about 10 s for the trace alone):
// INLAY_SLOW=1 npx vitest run invariants
describe.runIf(process.env.INLAY_SLOW)('size', () => {
  it('3200 px, Logo, through a JPEG: done in time, within memory, covered', () => {
    const img = lossy(render(fixtures.find((f) => f.name === 'painted')!.svg, 3200), 85)
    const before = process.memoryUsage().rss
    const t = performance.now()
    const r = trace(img, { preset: 'logo' })
    const ms = performance.now() - t
    const grew = (process.memoryUsage().rss - before) / 2 ** 20
    console.log(`3200 px Logo: ${Math.round(ms)} ms, resident +${Math.round(grew)} MB, ${r.paths.length} paths`)
    expect(ms).toBeLessThan(60_000)
    expect(grew).toBeLessThan(1024)
    // Gaps only: which shapes overlap which would take gigabytes at this size.
    expect(coverage(r, 0).gapAt).toEqual([])
  }, 180_000)
})
