// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { settingsFor, type Settings } from '../engine/presets'
import { NO_EDITS, NO_INKS, removeInk, type Edits } from '../lib/doc'
import type { Source } from '../lib/image'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const store = vi.hoisted(() => ({ loadSession: vi.fn(), saveImage: vi.fn(async () => true), saveState: vi.fn(async () => true), clearSession: vi.fn(async () => true), forgetImage: vi.fn(async () => true) }))
vi.mock('../lib/session', () => ({ ...store, newSessionId: () => 'new-id' }))
const load = vi.hoisted(() => vi.fn())
vi.mock('../lib/image', async (original) => ({ typed: (await original<typeof import('../lib/image')>()).typed, loadSource: load }))
vi.mock('../lib/track', () => ({ track: vi.fn() }))
const handoff = vi.hoisted(() => ({ takeHandoff: vi.fn(), dropHandoff: vi.fn(async () => true) }))
vi.mock('../lib/handoff', () => handoff)

const { useSavedSession, useSession } = await import('./useSession')

const logo = settingsFor('logo')
const imageOf = (name: string) => ({ name, url: `blob:${name}` }) as Source
const file = (name: string) => new File(['x'], name)
const withoutRed: Edits = { ...NO_EDITS, inks: removeInk(NO_INKS, '#ff0000') }
const saved = (edits = withoutRed) => ({ image: { id: 'old-id', file: file('old.png'), name: 'old' }, settings: logo, edits, title: 'My logo' })

let root: Root
let session: ReturnType<typeof useSession>
const onOpened = vi.fn()
function Probe({ restoreFirst, dropped = false, settings, traced }: { restoreFirst: boolean; dropped?: boolean; settings: Settings; traced: boolean }) {
  session = useSession({ restoreFirst, dropped, onOpened })
  useSavedSession(session, settings, traced)
  return null
}
const show = (props: Partial<Parameters<typeof Probe>[0]> = {}) => act(async () => root.render(<Probe restoreFirst={false} settings={logo} traced={false} {...props} />))
const open = (name: string) => act(async () => session.open(file(name), name))

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  store.loadSession.mockResolvedValue(null)
  handoff.takeHandoff.mockResolvedValue(null)
  load.mockImplementation(async (_file: Blob, name: string) => imageOf(name))
  URL.revokeObjectURL = vi.fn()
  root = createRoot(document.createElement('div'))
})
afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
})

describe('restoring', () => {
  it('brings back the image, its name and its edits, and hands the app its settings', async () => {
    store.loadSession.mockResolvedValue(saved())
    await show({ restoreFirst: true })
    expect(session.source?.name).toBe('old')
    expect(session.name).toBe('My logo')
    expect(session.edits).toEqual(withoutRed)
    expect(session.note).toBe('restored')
    expect(session.canUndo).toBe(false)
    expect(session.counted.current).toBe(false)
    expect(onOpened.mock.calls[0][1].restore.settings).toBe(logo)
  })

  it('does not store the image again, and keeps saving under its id', async () => {
    store.loadSession.mockResolvedValue(saved())
    await show({ restoreFirst: true })
    await show({ restoreFirst: true, traced: true })
    await act(async () => void vi.advanceTimersByTime(600))
    expect(store.saveImage).not.toHaveBeenCalled()
    expect(store.saveState).toHaveBeenCalledWith(expect.objectContaining({ id: 'old-id', title: 'My logo' }))
  })

  it('stores a copy from another tab again, in this tab', async () => {
    store.loadSession.mockResolvedValue({ ...saved(), copy: true })
    await show({ restoreFirst: true })
    await show({ restoreFirst: true, traced: true })
    expect(store.saveImage).toHaveBeenCalledWith(expect.objectContaining({ id: 'old-id', name: 'old' }))
  })

  it('loses to a file opened while the saved one was still loading', async () => {
    let arrive!: (s: unknown) => void
    store.loadSession.mockReturnValue(new Promise((r) => (arrive = r)))
    await show({ restoreFirst: true })
    await open('dropped')
    await act(async () => arrive(saved()))
    expect(session.source?.name).toBe('dropped')
    expect(session.edits).toBe(NO_EDITS)
  })

  it('leaves the saved session alone when asked to start empty', async () => {
    await show()
    expect(store.loadSession).not.toHaveBeenCalled()
    expect(session.source).toBeNull()
  })
})

describe('opening', () => {
  it('drops a slow open that finishes after a newer one', async () => {
    await show()
    let arrive!: (s: Source) => void
    load.mockReturnValueOnce(new Promise((r) => (arrive = r)))
    let slow!: Promise<void>
    act(() => void (slow = session.open(file('slow'), 'slow')))
    await open('quick')
    await act(async () => (arrive(imageOf('slow')), slow))
    expect(session.source?.name).toBe('quick')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:slow')
    expect(onOpened).toHaveBeenCalledTimes(1)
  })

  it('leaves the image on screen when the next one cannot be read', async () => {
    await show()
    await open('first')
    load.mockRejectedValueOnce(new Error('That file is not an image.'))
    await open('broken')
    expect(session.source?.name).toBe('first')
    expect(session.error).toBe('That file is not an image.')
    await open('second')
    expect(session.error).toBeNull()
  })

  it('a download gives nothing when something else opened meanwhile', async () => {
    await show()
    let arrive!: (b: Blob) => void
    let got!: Promise<Blob | null>
    act(() => void (got = session.fetchFile(() => new Promise((r) => (arrive = r)), 'No sample.')))
    await open('dropped')
    arrive(file('sample'))
    expect(await got).toBeNull()
  })

  it('opening an SVG again keeps the name you gave it', async () => {
    await show()
    await open('drawing')
    act(() => session.rename('Badge'))
    await act(async () => session.reopen('keep'))
    expect(load.mock.lastCall![2]).toBe('keep')
    expect(session.name).toBe('Badge')
  })
})

describe('edits', () => {
  const color = (background: string, key?: string) => act(() => session.commit((e) => ({ ...e, background }), key))

  it('undo and redo one step at a time, with a drag as one step', async () => {
    await show()
    await open('a')
    color('#111111')
    color('#222222', 'drag')
    color('#333333', 'drag')
    act(() => session.step('undo'))
    expect(session.edits.background).toBe('#111111')
    act(() => session.step('undo'))
    expect(session.canUndo).toBe(false)
    act(() => session.step('redo'))
    act(() => session.step('redo'))
    expect(session.edits.background).toBe('#333333')
    expect(session.canRedo).toBe(false)
  })

  it('start afresh with another image', async () => {
    await show()
    await open('a')
    color('#111111')
    await open('b')
    expect(session.edits).toBe(NO_EDITS)
    expect(session.canUndo).toBe(false)
  })
})

describe('saving', () => {
  it('waits for the first trace, then stores the image once', async () => {
    await show()
    await open('a')
    expect(store.saveImage).not.toHaveBeenCalled()
    await show({ traced: true })
    await show({ traced: true, settings: { ...logo, colors: 3 } })
    expect(store.saveImage).toHaveBeenCalledTimes(1)
    expect(session.note).toBe('saved')
  })

  it('says so when the browser refuses the image, and forgets the one before', async () => {
    store.saveImage.mockResolvedValueOnce(false)
    await show()
    await open('a')
    await show({ traced: true })
    expect(store.forgetImage).toHaveBeenCalled()
    expect(session.note).toBe('unsaved')
  })

  it('saves at once when the page goes, so a reload keeps the last change', async () => {
    await show()
    await open('a')
    await show({ traced: true })
    act(() => session.commit((e) => ({ ...e, background: '#123456' })))
    window.dispatchEvent(new Event('pagehide'))
    expect(store.saveState).toHaveBeenCalledWith(expect.objectContaining({ id: 'new-id', edits: expect.objectContaining({ background: '#123456' }) }))
  })
})

describe('starting over', () => {
  it('leaves a file opened while the saved session was being cleared on screen', async () => {
    await show()
    await open('a')
    let cleared!: (ok: boolean) => void
    store.clearSession.mockReturnValueOnce(new Promise((r) => (cleared = r)))
    const reset = vi.fn()
    let clearing!: Promise<void>
    act(() => void (clearing = session.clear(reset)))
    await open('b')
    await act(async () => (cleared(true), clearing))
    expect(session.source?.name).toBe('b')
    expect(reset).not.toHaveBeenCalled()
  })

  it('forgets the saved session and everything on screen, and saves nothing after', async () => {
    await show()
    await open('a')
    await show({ traced: true })
    act(() => (session.commit((e) => ({ ...e, background: '#123456' })), session.rename('Badge')))
    const reset = vi.fn()
    await act(async () => session.clear(reset))
    expect(store.clearSession).toHaveBeenCalled()
    expect(reset).toHaveBeenCalled()
    expect(session.source).toBeNull()
    expect(session.edits).toBe(NO_EDITS)
    expect(session.name).toBe('image')
    store.saveState.mockClear()
    window.dispatchEvent(new Event('pagehide'))
    await act(async () => void vi.advanceTimersByTime(1000))
    expect(store.saveState).not.toHaveBeenCalled()
  })

  it('says so when the browser kept the saved copy', async () => {
    await show()
    await open('a')
    store.clearSession.mockResolvedValueOnce(false)
    await act(async () => session.clear(vi.fn()))
    expect(session.source).toBeNull()
    expect(session.error).toMatch(/didn’t delete the saved copy/)
  })
})

describe('an image dropped on the site', () => {
  it('opens in place of the saved session, and is not a restore', async () => {
    store.loadSession.mockResolvedValue(saved())
    handoff.takeHandoff.mockResolvedValue({ file: file('dropped.png'), name: 'dropped.png' })
    await show({ restoreFirst: true, dropped: true })
    expect(session.source?.name).toBe('dropped.png')
    expect(session.note).toBeNull()
    expect(store.loadSession).not.toHaveBeenCalled()
    expect(handoff.dropHandoff).not.toHaveBeenCalled()
  })

  it('says so when nothing came through, and restores nothing', async () => {
    store.loadSession.mockResolvedValue(saved())
    await show({ restoreFirst: true, dropped: true })
    expect(session.source).toBeNull()
    expect(session.error).toMatch(/didn’t come through/)
    expect(store.loadSession).not.toHaveBeenCalled()
  })

  it('is dropped when the app starts any other way, and at Start over', async () => {
    await show({ restoreFirst: true })
    expect(handoff.dropHandoff).toHaveBeenCalledOnce()
    await act(async () => session.clear(() => {}))
    expect(handoff.dropHandoff).toHaveBeenCalledTimes(2)
  })
})
