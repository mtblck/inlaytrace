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

const file = () => new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' })
const edits = { ...NO_EDITS, inks: { recolor: { '#ff0000': '#00ff00' }, removed: [] }, background: '#ffffff' }

describe('the saved session', () => {
  it('comes back after a reload: the image, its settings, its edits and its name', async () => {
    expect(await s.saveImage({ id: 'a', file: file(), name: 'logo.png' })).toBe(true)
    expect(await s.saveState({ id: 'a', settings: { ...settingsFor('photo'), colors: 9 }, edits, title: 'My logo' })).toBe(true)
    const back = await s.loadSession()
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
    const back = await s.loadSession()
    expect(back!.image.id).toBe('a')
    expect(back!.settings).toEqual(settingsFor('logo'))
    expect(back!.edits).toEqual(NO_EDITS)
    expect(back!.title).toBeNull()
  })

  it('is nothing until an image is saved, and nothing again once cleared', async () => {
    await s.saveState({ id: 'a', settings: settingsFor('logo'), edits })
    expect(await s.loadSession()).toBeNull()
    await s.saveImage({ id: 'a', file: file(), name: 'logo.png' })
    expect(await s.loadSession()).not.toBeNull()
    expect(await s.clearSession()).toBe(true)
    expect(await s.loadSession()).toBeNull()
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
