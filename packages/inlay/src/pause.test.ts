/**
 * Pauses inside the long stages (#371): an app's worker aborts a trace that a
 * newer request has made stale, and the abort lands at the next pause. So no
 * stage may run for long without one, and pausing must change no answer.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import jpeg from 'jpeg-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toSvg, trace, traceAsync, type ImageLike, type TraceStage } from './index'
import { detectSymmetry, detectSymmetryAsync } from './experimental'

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
  }, 90_000)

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
  }, 30_000)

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

// #375: chains that cross are fitted again in rounds after the fit, each round looking for crossings over the whole
// trace; it ran without a pause, 4 s at a time on 60 diagonal stripes at 3200 px (a straight line was entered in
// every grid cell of its box).
// Two 3200 px traces take over a minute on CI's runners: INLAY_SLOW=1 only.
describe.runIf(process.env.INLAY_SLOW)('pauses while fitting crossed chains again (#375)', () => {
  it('Logo at 3200 px: no long wait in the fit, and the same bytes as trace', async () => {
    // Sixty stripes across a 3200 px square, at 45°, their edges anti-aliased.
    const side = 3200
    const period = (2 * side) / 60
    const data = new Uint8Array(side * side * 4)
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        let blue = 0
        for (let s = 0; s < 4; s++) for (let t = 0; t < 4; t++) if (Math.floor((x + (s + 0.5) / 4 + y + (t + 0.5) / 4) / period) % 2) blue++
        const a = blue / 16
        data.set([Math.round(242 * (1 - a) + 42 * a), Math.round(193 * (1 - a) + 111 * a), Math.round(78 * (1 - a) + 151 * a), 255], (y * side + x) * 4)
      }
    const img: ImageLike = { data, width: side, height: side }

    let last = performance.now()
    let stage = ''
    let longest = 0
    const r = await traceAsync(img, {
      preset: 'logo',
      onProgress: (s) => {
        const now = performance.now()
        if (stage === 'fit' || s.stage === 'fit') longest = Math.max(longest, now - last)
        last = now
        stage = s.stage
      },
    })
    expect(toSvg(r)).toBe(toSvg(trace(img, { preset: 'logo' })))
    // 0.3 s on a laptop before #375, 4.6 s with its first rounds; now a few ms.
    expect(longest).toBeLessThan(1500) // loose, for slow runners
  }, 180_000)
})
