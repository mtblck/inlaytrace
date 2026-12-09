import { describe, expect, it } from 'vitest'
import { inLanes, MAX_WORKERS, poolSize } from './pool'
import { measureCandidate, flatten, searchSize, walkSize } from './targetSize'
import { settingsFor } from './presets'

describe('pool size', () => {
  it('leaves a core for the page, and stays between 1 and the cap', () => {
    expect(poolSize(1)).toBe(1)
    expect(poolSize(2)).toBe(1)
    expect(poolSize(4)).toBe(3)
    expect(poolSize(16)).toBe(MAX_WORKERS)
  })
  it('runs one per 2 GB where the browser says how much memory there is', () => {
    expect(poolSize(8, 4)).toBe(2)
    expect(poolSize(8, 1)).toBe(1)
    expect(poolSize(8, 8)).toBe(MAX_WORKERS)
    expect(poolSize(8, undefined)).toBe(MAX_WORKERS)
  })
})

describe('lanes', () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

  it('runs one item per lane at a time and returns results in the items’ order', async () => {
    let running = 0
    let most = 0
    const out = await inLanes(['a', 'b', 'c'], 8, async (_lane, i) => {
      running++
      most = Math.max(most, running)
      await wait((8 - i) * 2) // later items finish first
      running--
      return `${i}`
    })
    expect(out).toEqual(['0', '1', '2', '3', '4', '5', '6', '7'])
    expect(most).toBe(3)
  })

  it('hands out no more items once stopped', async () => {
    let started = 0
    let stop = false
    await inLanes([1, 2], 10, async (_lane, i) => {
      started++
      if (i === 1) stop = true
      await wait(1)
    }, () => stop)
    expect(started).toBe(2)
  })
})

describe('target size across workers', () => {
  // A noisy blob, as in targetSize.test: room for every kind of move.
  const w = 64
  const h = 64
  const px = new Uint8Array(w * h * 4)
  let seed = 3
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = (Math.hypot(x - 32, y - 32) < 20) !== rand() < 0.05 ? 40 : 230
      px.set([v, v, v + 10, 255], (y * w + x) * 4)
    }
  const measure = (svg: string) => svg.length
  const from = { ...settingsFor('logo'), speckle: 0, smoothing: 0 }

  it('takes the same walk when candidates finish out of order', async () => {
    const one = await searchSize(px, w, h, from, 0.5 * (await searchSize(px, w, h, from, Infinity, measure)).start.bytes, measure)
    const reference = flatten(px)
    const target = 0.5 * one.start.bytes
    const steps: number[] = []
    const side = await walkSize(from, target, async (list) => {
      steps.push(list.length)
      // Each finishes after the ones listed after it.
      const done = list.map((s, i) => new Promise<ReturnType<typeof measureCandidate>>((r) => setTimeout(() => r(measureCandidate(px, w, h, s, measure, 1, reference)), (list.length - i) * 3)))
      return Promise.all(done)
    })
    expect(side).toEqual(one)
    expect(steps.some((n) => n > 1)).toBe(true)
  })

  it('stops when the evaluator does', async () => {
    expect(await walkSize(from, 1, async () => null)).toBeNull()
  })
})
