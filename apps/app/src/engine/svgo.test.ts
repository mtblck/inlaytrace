import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { SVGO } from './svgo'

describe('SVGO', () => {
  it("is the command line's --optimize too (packages/inlay/bin/svgo.mjs)", async () => {
    // A plain .mjs with no types: imported by URL, which TypeScript doesn't resolve.
    const cli: { SVGO: unknown } = await import(/* @vite-ignore */ pathToFileURL(join(__dirname, '../../../../packages/inlay/bin/svgo.mjs')).href)
    expect(cli.SVGO).toEqual(SVGO)
  })
})

describe('what the export keeps', () => {
  it('keeps stroke-width="1": cutting software that skips the default draws the line as an outline', async () => {
    const { optimize } = await import('svgo')
    const out = optimize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M1 1L9 9" fill="none" stroke="#000000" stroke-width="1"/></svg>', SVGO).data
    expect(out).toMatch(/stroke-width="1"/)
  })
})
