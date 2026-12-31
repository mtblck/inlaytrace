// The site's drop zone hands an image to the app through IndexedDB (fake-indexeddb here).
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { dropHandoff, giveHandoff, HANDOFF_FRESH_MS, HANDOFF_MAX_BYTES, takeHandoff } from './handoff'

beforeEach(async () => {
  const { IDBFactory } = await import('fake-indexeddb')
  vi.stubGlobal('indexedDB', new IDBFactory())
})

const png = () => new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' })

describe('the drop zone handoff', () => {
  it('opens the image once, with its name and type', async () => {
    expect(await giveHandoff(png())).toBe(true)
    const handed = await takeHandoff()
    expect(handed?.name).toBe('logo.png')
    expect(handed?.file.type).toBe('image/png')
    expect(new Uint8Array(await handed!.file.arrayBuffer())).toEqual(new Uint8Array([137, 80, 78, 71]))
    expect(await takeHandoff()).toBeNull()
  })

  it('drops one left waiting too long', async () => {
    await giveHandoff(png())
    expect(await takeHandoff(Date.now() + HANDOFF_FRESH_MS + 1000)).toBeNull()
    expect(await takeHandoff()).toBeNull()
  })

  it('says no when the browser has no storage, or the image is too large', async () => {
    const big = { size: HANDOFF_MAX_BYTES + 1 } as File
    expect(await giveHandoff(big)).toBe(false)
    vi.stubGlobal('indexedDB', undefined)
    expect(await giveHandoff(png())).toBe(false)
    expect(await takeHandoff()).toBeNull()
  })

  it('drops a handoff left over, and makes no database where there was none', async () => {
    expect(await dropHandoff()).toBe(true)
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain('inlay-handoff')
    await giveHandoff(png())
    expect(await dropHandoff()).toBe(true)
    expect(await takeHandoff()).toBeNull()
  })
})
