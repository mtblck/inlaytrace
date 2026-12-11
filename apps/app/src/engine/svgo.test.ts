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
