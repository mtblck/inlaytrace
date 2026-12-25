import { describe, expect, it } from 'vitest'
import { report } from './speed.mjs'

const row = (name, base, head, same = true) => ({ name, base, head, same })

describe('speed report', () => {
  it('passes a build about as fast, and says the SVGs are the same', () => {
    const { text, slower } = report([row('a', 1000, 1050), row('b', 500, 480)])
    expect(slower).toBe(false)
    expect(text).toContain('| a | 1000 ms | 1050 ms | +5% | same |')
    expect(text).toContain('byte for byte the same')
  })

  it('fails when all the images together are over 10% slower', () => {
    expect(report([row('a', 1000, 1120), row('b', 1000, 1120)]).slower).toBe(true)
  })

  it('fails when one image alone is over 25% slower', () => {
    expect(report([row('a', 100, 130), row('b', 5000, 4500)]).slower).toBe(true)
  })

  it('counts the SVGs that changed', () => {
    expect(report([row('a', 100, 90, false), row('b', 100, 90)]).text).toContain('changed for 1 of 2 images')
  })

  it('says how to accept a slowdown, and that one was', () => {
    const rows = [row('a', 1000, 2000)]
    expect(report(rows).text).toContain('add the `slower-ok` label')
    expect(report(rows, true)).toMatchObject({ slower: true, text: expect.stringContaining('accepted with') })
  })
})
