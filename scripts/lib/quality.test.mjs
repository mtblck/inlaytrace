import { describe, expect, it } from 'vitest'
import { report } from './quality.mjs'

const scores = ({ match = [98, 90], nodes = [100, 300], card = 190, faces = 500, right = 480 } = {}) => ({
  heldout: match.map((m, i) => ({ id: `image-${i}`, match: m, nodes: nodes[i] })),
  card: { card: { runs: [{ keptTotal: card }] } },
  faces: { faces: { runs: [{ kept: faces, right }] } },
})

describe('quality report', () => {
  it('passes the same scores', () => {
    const { text, worse } = report(scores(), scores())
    expect(worse).toEqual([])
    expect(text).toContain('| Match, 2 held-out images | 94.00% | 94.00% | 0.00 |')
    expect(text).toContain('No held-out image’s match moved.')
  })

  it('fails when the match falls on average, or on one image alone', () => {
    expect(report(scores(), scores({ match: [97.95, 89.95] })).worse).toEqual([expect.stringContaining('on average')])
    expect(report(scores(), scores({ match: [97.4, 90.7] })).worse).toEqual([expect.stringContaining('`image-0`')])
  })

  it('fails when fine details go, from the cards and faces together, or lose their color', () => {
    expect(report(scores(), scores({ card: 184, faces: 494 })).worse).toEqual([expect.stringContaining('12 fine details')])
    expect(report(scores(), scores({ right: 460 })).worse).toEqual([expect.stringContaining('right color')])
    expect(report(scores(), scores({ card: 185 })).worse).toEqual([])
  })

  it('fails when nodes pile up', () => {
    expect(report(scores(), scores({ nodes: [100, 320] })).worse).toEqual([expect.stringContaining('5.0% more nodes')])
  })

  it('compares only the images both runs have', () => {
    const head = scores({ match: [98, 90, 10], nodes: [100, 300, 9000] })
    expect(report(scores(), head).worse).toEqual([])
    expect(() => report(scores({ match: [], nodes: [] }), head)).toThrow('in common')
  })

  it('says how to accept a drop, and that one was', () => {
    const worse = scores({ faces: 400 })
    expect(report(scores(), worse).text).toContain('add the `quality-ok` label')
    expect(report(scores(), worse, true)).toMatchObject({ worse: [expect.any(String)], text: expect.stringContaining('Accepted with') })
  })
})
