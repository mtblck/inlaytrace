/**
 * Pauses inside the long stages (#371): an app's worker aborts a trace that a
 * newer request has made stale, and the abort lands at the next pause. So no
 * stage may run for long without one, and pausing must change no answer.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import jpeg from 'jpeg-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
    // Two whole symmetry searches of the photo: 6.5 s on CI's runner.
  }, 30_000)
})

// Node takes setImmediate; a browser's worker has none and pauses with a message to itself, or failing that a timer.
describe('pauses without setImmediate, as in a browser', () => {
  afterEach(() => vi.unstubAllGlobals())
  const side = 160
  const data = new Uint8Array(side * side * 4)
  for (let i = 0; i < side * side; i++) {
    const x = i % side
    const y = Math.floor(i / side)
    const ink = (x - 80) ** 2 + (y - 80) ** 2 < 50 ** 2 || (x + y) % 23 < 2
    data.set(ink ? [30, 60, 140, 255] : [250, 248, 240, 255], i * 4)
  }
  const img: ImageLike = { data, width: side, height: side }
  const expected = toSvg(trace(img, { preset: 'illustration' }))

  it.each([
    ['a message to itself', { setImmediate: undefined }],
    ['a timer', { setImmediate: undefined, MessageChannel: undefined }],
  ] as const)('with %s: traces to the same bytes, and stops when aborted', async (_, stubs) => {
    for (const [name, value] of Object.entries(stubs)) vi.stubGlobal(name, value)
    expect(globalThis.setImmediate).toBeUndefined()
    expect(toSvg(await traceAsync(img, { preset: 'illustration' }))).toBe(expected)
    const stop = new AbortController()
    stop.abort()
    await expect(traceAsync(img, { preset: 'illustration', signal: stop.signal })).rejects.toThrow()
    // Aborted part way: the first pause after the abort stops it.
    const later = new AbortController()
    const run = traceAsync(img, { preset: 'illustration', signal: later.signal, onProgress: () => later.abort() })
    await expect(run).rejects.toThrow()
  })
})
