// The IndexedDB layer itself, on fake-indexeddb: what a reload brings back, and when it brings back nothing.
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { settingsFor } from '../engine/presets'
import { NO_EDITS } from './doc'

type Session = typeof import('./session')
let s: Session

// A fresh database and a fresh module (it keeps one connection) for each test.
beforeEach(async () => {
  const { IDBFactory } = await import('fake-indexeddb')
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.resetModules()
  s = await import('./session')
})

/** The module as a reload (here, with no sessionStorage, a new tab) gets it; the database stays. */
async function reloaded() {
  vi.resetModules()
  s = await import('./session')
  return s
}
const file = () => new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' })
const edits = { ...NO_EDITS, inks: { recolor: { '#ff0000': '#00ff00' }, removed: [] }, background: '#ffffff' }

describe('the saved session', () => {
  it('comes back after a reload: the image, its settings, its edits and its name', async () => {
    expect(await s.saveImage({ id: 'a', file: file(), name: 'logo.png' })).toBe(true)
    expect(await s.saveState({ id: 'a', settings: { ...settingsFor('photo'), colors: 9 }, edits, title: 'My logo' })).toBe(true)
    const back = await (await reloaded()).loadSession()
    expect(back!.image.name).toBe('logo.png')
    expect(back!.image.file.type).toBe('image/png')
    expect(new Uint8Array(await back!.image.file.arrayBuffer())).toEqual(new Uint8Array([137, 80, 78, 71]))
    expect(back!.settings.preset).toBe('photo')
    expect(back!.settings.colors).toBe(9)
    expect(back!.edits.inks.recolor).toEqual({ '#ff0000': '#00ff00' })
    expect(back!.edits.background).toBe('#ffffff')
    expect(back!.title).toBe('My-logo') // made safe for file names
  })

  it('restores a state only onto the image it was saved with', async () => {
    await s.saveImage({ id: 'a', file: file(), name: 'logo.png' })
    await s.saveState({ id: 'b', settings: settingsFor('photo'), edits, title: 'Other' })
    const back = await (await reloaded()).loadSession()
    expect(back!.image.id).toBe('a')
    expect(back!.settings).toEqual(settingsFor('logo'))
    expect(back!.edits).toEqual(NO_EDITS)
    expect(back!.title).toBeNull()
  })

  it('is nothing until an image is saved, and nothing again once cleared', async () => {
    await s.saveState({ id: 'a', settings: settingsFor('logo'), edits })
    expect(await (await reloaded()).loadSession()).toBeNull()
    await s.saveImage({ id: 'a', file: file(), name: 'logo.png' })
    expect(await (await reloaded()).loadSession()).not.toBeNull()
    expect(await s.clearSession()).toBe(true)
    expect(await (await reloaded()).loadSession()).toBeNull()
  })

  it('quietly does nothing where there is no IndexedDB', async () => {
    vi.stubGlobal('indexedDB', undefined)
    vi.resetModules()
    s = await import('./session')
    expect(await s.saveImage({ id: 'a', file: file(), name: 'logo.png' })).toBe(false)
    expect(await s.saveState({ id: 'a', settings: settingsFor('logo'), edits })).toBe(false)
    expect(await s.loadSession()).toBeNull()
    expect(await s.clearSession()).toBe(false)
  })
})

// Each tab: its own sessionStorage (a reload keeps it, a new tab starts without)
// and its own session module, with the database and the Web Locks shared.
type Tab = { name: string; storage: Storage; s: Session }
const held = new Map<string, string>()
let current = ''
const fakeLocks = {
  request(name: string, opts: { ifAvailable?: boolean; signal?: AbortSignal }, cb: (lock: { name: string } | null) => unknown) {
    if (held.has(name)) {
      if (opts.ifAvailable) return Promise.resolve(cb(null))
      return Promise.reject(new DOMException('timed out', 'TimeoutError')) // the wait ran out
    }
    held.set(name, current)
    void cb({ name })
    return new Promise(() => {})
  },
  query: async () => ({ held: [...held.keys()].map((name) => ({ name })) }),
}
const storage = (from: Map<string, string> = new Map()) => {
  const m = new Map(from)
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), entries: m } as unknown as Storage
}
const copyOf = (st: Storage) => storage((st as unknown as { entries: Map<string, string> }).entries)
let tabs = 0
async function openTab(st = storage()): Promise<Tab> {
  vi.resetModules()
  return { name: `tab${++tabs}`, storage: st, s: await import('./session') }
}
async function on<T>(t: Tab, f: (s: Session) => Promise<T>): Promise<T> {
  vi.stubGlobal('sessionStorage', t.storage)
  current = t.name
  return f(t.s)
}
const closeTab = (t: Tab) => {
  for (const [k, v] of held) if (v === t.name) held.delete(k)
}
const reload = async (t: Tab) => (closeTab(t), openTab(t.storage))
const imageOf = (name: string) => new File([new Uint8Array([1])], name, { type: 'image/png' })
async function start(t: Tab, name: string) {
  await on(t, (s) => s.loadSession())
  await on(t, (s) => s.saveImage({ id: name, file: imageOf(name), name }))
  await on(t, (s) => s.saveState({ id: name, settings: settingsFor('logo'), edits, title: name }))
}

describe('one session per tab', () => {
  beforeEach(() => {
    held.clear()
    vi.stubGlobal('navigator', { locks: fakeLocks })
    let now = 1_000
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000))
  })

  it('keeps two open tabs apart: each reloads to its own image', async () => {
    let a = await openTab()
    let b = await openTab()
    await start(a, 'a.png')
    await start(b, 'b.png')
    a = await reload(a)
    b = await reload(b)
    expect((await on(a, (s) => s.loadSession()))!.image.name).toBe('a.png')
    expect((await on(b, (s) => s.loadSession()))!.image.name).toBe('b.png')
  })

  it('gives a new tab the session of a closed one, but not of one still open', async () => {
    const a = await openTab()
    await start(a, 'a.png')
    expect(await on(await openTab(), (s) => s.loadSession())).toBeNull()
    closeTab(a)
    const back = await on(await openTab(), (s) => s.loadSession())
    expect(back!.image.name).toBe('a.png')
    expect(back!.copy).toBe(false)
  })

  it('gives a duplicated tab a copy, which it saves in a slot of its own', async () => {
    const a = await openTab()
    await start(a, 'a.png')
    const dup = await openTab(copyOf(a.storage))
    const copy = await on(dup, (s) => s.loadSession())
    expect(copy!.image.name).toBe('a.png')
    expect(copy!.copy).toBe(true)
    await on(dup, (s) => s.saveImage({ id: 'c', file: imageOf('c.png'), name: 'c.png' }))
    expect((await on(await reload(a), (s) => s.loadSession()))!.image.name).toBe('a.png')
  })

  it('brings back a session saved before each tab had its own', async () => {
    const old = await openTab()
    // As the earlier version wrote it.
    const stored = await old.s.toStored({ id: 'x', file: imageOf('old.png'), name: 'old.png' })
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('img-to-svg', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('session')
      req.onsuccess = () => {
        const tx = req.result.transaction('session', 'readwrite')
        tx.objectStore('session').put(stored, 'image')
        tx.oncomplete = () => (req.result.close(), resolve())
        tx.onerror = () => reject(tx.error)
      }
    })
    const back = await on(old, (s) => s.loadSession())
    expect(back!.image.name).toBe('old.png')
    expect(back!.copy).toBe(false) // moved into this tab's slot, not copied
    expect(await on(await openTab(), (s) => s.loadSession())).toBeNull() // so a second tab doesn't bring it back too
    expect((await on(await reload(old), (s) => s.loadSession()))!.image.name).toBe('old.png')
  })

  it('saves to the slot it restores from, even when a save comes first', async () => {
    const a = await openTab()
    await start(a, 'a.png')
    closeTab(a)
    const b = await openTab()
    const restoring = on(b, (s) => s.loadSession())
    await on(b, (s) => s.saveImage({ id: 'b', file: imageOf('b.png'), name: 'b.png' }))
    await restoring
    expect((await on(await reload(b), (s) => s.loadSession()))!.image.name).toBe('b.png')
  })

  it('Start over clears this tab and closed tabs, and leaves other open tabs alone', async () => {
    const a = await openTab()
    const b = await openTab()
    const c = await openTab()
    await start(a, 'a.png')
    await start(b, 'b.png')
    await start(c, 'c.png')
    closeTab(b)
    expect(await on(c, (s) => s.clearSession())).toBe(true)
    expect(await on(await reload(c), (s) => s.loadSession())).toBeNull()
    expect(await on(await openTab(), (s) => s.loadSession())).toBeNull() // b's went too
    expect((await on(await reload(a), (s) => s.loadSession()))!.image.name).toBe('a.png')
  })

  it('keeps only the newest few closed tabs', async () => {
    const open = [await openTab(), await openTab(), await openTab(), await openTab()]
    for (const [i, t] of open.entries()) await start(t, `${i + 1}.png`)
    open.forEach(closeTab)
    // A new tab takes the newest, and saving its next image deletes all but the two newest left.
    const next = await openTab()
    expect((await on(next, (s) => s.loadSession()))!.image.name).toBe('4.png')
    await on(next, (s) => s.saveImage({ id: 'n', file: imageOf('next.png'), name: 'next.png' }))
    const names: string[] = []
    for (;;) {
      const back = await on(await openTab(), (s) => s.loadSession())
      if (!back) break
      names.push(back.image.name)
    }
    expect(names).toEqual(['3.png', '2.png'])
  })
})
