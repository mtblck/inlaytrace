/**
 * Pauses inside the long stages (#371): an app's worker aborts a trace that a
 * newer request has made stale, and the abort lands at the next pause. So no
 * stage may run for long without one, and pausing must change no answer.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import jpeg from 'jpeg-js'
import { describe, expect, it } from 'vitest'
import { detectSymmetry, detectSymmetryAsync, toSvg, trace, traceAsync, type ImageLike, type TraceStage } from './index'

/** A photo (600 × 400), as decoded. */
function photo(): ImageLike {
  const d = jpeg.decode(readFileSync(join(__dirname, '../../../scripts/fixtures/photos/coffee.jpg')), { useTArray: true, formatAsRGBA: true })
  return { data: d.data, width: d.width, height: d.height }
}

describe('pauses inside long stages (#371)', () => {
  const img = photo()

  it.each(['illustration', 'poster', 'pixel'] as const)('%s: pauses inside each stage, and traces to the same bytes as trace', async (preset) => {
    const per = new Map<TraceStage, number>()
    const r = await traceAsync(img, { preset, onProgress: (s) => per.set(s.stage, (per.get(s.stage) ?? 0) + 1) })
    expect(toSvg(r)).toBe(toSvg(trace(img, { preset })))
    // A row or so of each pass over the image: hundreds of pauses, where there was one a stage (a few dozen picking the palette).
    for (const stage of ['label', 'regions'] as const) expect(per.get(stage)).toBeGreaterThan(100)
    expect(per.get('palette')).toBeGreaterThan(20)
  }, 30_000)

  it('stops soon after an abort in the middle of finding regions, the longest stage', async () => {
    const controller = new AbortController()
    let asked = 0
    const run = traceAsync(img, {
      preset: 'illustration',
      signal: controller.signal,
      onProgress: (s) => {
        // Queued as a worker's message would be: it is handled at the next hand-back.
        if (s.stage === 'regions' && !asked) {
          asked = performance.now()
          setImmediate(() => controller.abort())
        }
      },
    })
    await expect(run).rejects.toMatchObject({ name: 'AbortError' })
    // The whole stage takes about half a second here (ten times that at 3200 px); the abort lands well within it.
    expect(performance.now() - asked).toBeLessThan(150)
  })

  it('detectSymmetryAsync gives what detectSymmetry gives, and stops when aborted', async () => {
    expect(await detectSymmetryAsync(img.data, img.width, img.height)).toEqual(detectSymmetry(img.data, img.width, img.height))
    await expect(detectSymmetryAsync(img.data, img.width, img.height, { signal: AbortSignal.abort(new Error('stale')) })).rejects.toThrow('stale')
    const controller = new AbortController()
    const run = detectSymmetryAsync(img.data, img.width, img.height, { signal: controller.signal })
    setImmediate(() => controller.abort())
    await expect(run).rejects.toMatchObject({ name: 'AbortError' })
  })
})
