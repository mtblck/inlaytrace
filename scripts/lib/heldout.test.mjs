import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { colorMatch, heldout, inkMatch, otsu, pixelsOf, summarize } from './heldout.mjs'

const dir = join(dirname(fileURLToPath(import.meta.url)), '../fixtures/heldout')
const image = (levels) => ({ width: levels.length, height: 1, data: Uint8Array.from(levels.flatMap((v) => [v, v, v, 255])) })
const render = (levels) => ({ width: levels.length, height: 1, pixels: image(levels).data })

describe('the held-out images', () => {
  it('lists every file with its source, and nothing twice', () => {
    const all = heldout()
    expect(all.length).toBeGreaterThanOrEqual(30)
    expect(new Set(all.map((x) => x.id)).size).toBe(all.length)
    const readme = readFileSync(join(dir, 'README.md'), 'utf8')
    for (const x of all) {
      expect(existsSync(join(dir, x.input)), x.input).toBe(true)
      expect(readme).toContain(`\`${x.id}\``)
      expect(readme).toContain(x.source)
    }
  })

  it('compares a JPEG with clean artwork of the same size', () => {
    const { input, reference } = pixelsOf(heldout({ only: ['road-triangle'] })[0])
    expect([input.width, input.height]).toEqual([reference.width, reference.height])
    expect(input.data).not.toEqual(reference.data)
  })

  it('refuses a name or a kind it does not have', () => {
    expect(() => heldout({ only: ['nope'] })).toThrow('No such image: nope')
    expect(() => heldout({ kind: 'nope' })).toThrow('No such kind: nope')
  })
})

describe('the match', () => {
  it('allows 32 levels of difference in color', () => {
    expect(colorMatch(render([0, 32, 33, 255]), image([0, 0, 0, 255]))).toBe(75)
  })

  it('compares ink with ink, whatever the paper', () => {
    const page = image([40, 50, 200, 210])
    expect(otsu(page.data)).toBeGreaterThanOrEqual(50)
    expect(otsu(page.data)).toBeLessThan(200)
    expect(inkMatch(render([0, 0, 255, 255]), page)).toBe(100)
    expect(inkMatch(render([0, 255, 255, 255]), page)).toBe(75)
  })

  it('averages the match and adds up the rest', () => {
    expect(summarize([{ match: 90, nodes: 10, bytes: 5, ms: 1 }, { match: 100, nodes: 20, bytes: 5, ms: 2 }])).toEqual({ match: 95, nodes: 30, bytes: 10, ms: 3 })
  })
})
