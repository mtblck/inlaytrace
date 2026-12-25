import { describe, expect, it } from 'vitest'
import { components, RegionMap, VOID } from './regions'

/** The plain way: from each pixel not yet in a region, in raster order, a flood fill of its label. */
function flooded(labels: Int32Array, w: number, h: number, keep: (label: number) => boolean) {
  const comp = new Int32Array(w * h).fill(VOID)
  const compLabel: number[] = []
  const compArea: number[] = []
  for (let from = 0; from < w * h; from++) {
    if (comp[from] !== VOID || !keep(labels[from])) continue
    const id = compLabel.push(labels[from]) - 1
    comp[from] = id
    const stack = [from]
    let area = 0
    while (stack.length) {
      const i = stack.pop()!
      area++
      const x = i % w
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < w * h && comp[j] === VOID && labels[j] === labels[from]) (comp[j] = id), stack.push(j)
    }
    compArea.push(area)
  }
  return { comp, compLabel, compArea }
}

/** Repeatable noise: `kinds` labels, in blotches `grain` pixels across. */
function noise(w: number, h: number, kinds: number, grain: number, seed: number) {
  let s = seed
  const next = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
  const cells = Array.from({ length: w * h }, () => Math.floor(next() * kinds))
  return Int32Array.from({ length: w * h }, (_, i) => cells[Math.floor(Math.floor(i / w) / grain) * w + Math.floor((i % w) / grain)])
}

describe('components', () => {
  it('finds and numbers the regions a flood fill does', () => {
    for (const [w, h] of [[37, 29], [1, 40], [40, 1], [1, 1]])
      for (const kinds of [2, 3, 6])
        for (const grain of [1, 3])
          for (let seed = 1; seed <= 4; seed++) {
            const labels = noise(w, h, kinds, grain, seed)
            for (const keep of [() => true, (l: number) => l !== 1]) expect(components(labels, w, h, keep)).toEqual(flooded(labels, w, h, keep))
          }
  })

  it('keeps a row that starts outside every region apart from the row above', () => {
    // VOID pixels at the start of a row, after a row that ended in a region.
    const labels = Int32Array.from([0, 0, 0, VOID, VOID, 0, 0, 0, VOID])
    expect(components(labels, 3, 3, (l) => l >= 0)).toEqual(flooded(labels, 3, 3, (l) => l >= 0))
  })

  it('joins arms that only meet further down', () => {
    // A comb, its teeth joined by the last row: one region, numbered by its first tooth; the gaps are regions between.
    const w = 7
    const comb = Int32Array.from({ length: w * 5 }, (_, i) => (i >= w * 4 || (i % w) % 2 === 0 ? 1 : 0))
    expect(components(comb, w, 5, () => true)).toEqual(flooded(comb, w, 5, () => true))
    expect(components(comb, w, 5, (l) => l === 1).compArea).toEqual([4 * 4 + 7])
  })
})

describe('RegionMap', () => {
  it('finds the regions again only once the labels changed', () => {
    const labels = new Int32Array([0, 0, 1, 1])
    const map = new RegionMap(labels, 4, 1, () => true)
    const first = map.get()
    expect(map.get()).toBe(first)
    labels[1] = 1
    map.changed()
    expect(map.get().compArea).toEqual([1, 3])
  })
})
