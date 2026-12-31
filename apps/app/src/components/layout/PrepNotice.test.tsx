// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Workspace } from '../../state/useWorkspace'
import { useTraceSettings } from '../../state/useTraceSettings'
import { settingsFor } from '../../engine/presets'
import { PrepNotice } from './PrepNotice'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

type Prep = Workspace['prep']
const prepWith = (p: Partial<Prep>) => ({ error: null, errorBlocks: false, retry: vi.fn(), ...p }) as unknown as Prep
const show = (prep: Prep, takeSharper: (() => void) | null = null) => act(() => root.render(<PrepNotice prep={prep} takeSharper={takeSharper} />))
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === name)
const notice = () => host.querySelector('[data-prep-notice]')

describe('the notice under the canvas', () => {
  it('says upscaling failed, and Try again runs it again', () => {
    const prep = prepWith({ error: 'Couldn’t download the upscaling model, so this is traced without upscaling.' })
    show(prep)
    expect(host.querySelector('[role=status]')?.textContent).toContain('traced without upscaling')
    act(() => button('Try again')!.click())
    expect(prep.retry).toHaveBeenCalledOnce()
  })

  it('leaves an error that stands in for the trace to the first trace', () => {
    show(prepWith({ error: 'The model could not be loaded.', errorBlocks: true }))
    expect(notice()).toBeNull()
  })

  it('offers a held upscaled trace, and Dismiss puts the notice away', () => {
    const take = vi.fn()
    show(prepWith({}), take)
    expect(notice()?.textContent).toContain('The upscaled image is ready')
    act(() => button('Trace the upscaled image')!.click())
    expect(take).toHaveBeenCalledOnce()
    act(() => button('Dismiss')!.click())
    expect(notice()).toBeNull()
    // The region stays, so what appears in it next is announced.
    expect(host.querySelector('[role=status]')).not.toBeNull()
  })
})

describe('taking the held upscaled trace', () => {
  function takeWith(detached: boolean) {
    const calls: string[] = []
    let pending: (() => void) | null = null
    const sharper = vi.fn(() => calls.push('sharper'))
    let take: (() => void) | null = null
    function Probe() {
      take = useTraceSettings({
        settings: settingsFor('logo'),
        setSettings: () => {},
        source: null,
        traceSource: null,
        traceText: [],
        sizeSearch: { cancel: () => {}, find: async () => {} } as never,
        guard: (_message, _confirm, then) => (detached ? (pending = then) : then()),
        detached,
        commit: (change) => calls.push(change({ inks: { recolor: {}, removed: [] }, doc: {} as never, background: null }).doc === null ? 'doc cleared' : 'doc kept'),
        clearSelection: () => calls.push('selection cleared'),
        setPicking: () => {},
        presetPicked: true,
        setPresetPicked: () => {},
        ownLook: { current: false },
        setGuessed: () => {},
        sharper,
      }).takeSharper
      return null
    }
    act(() => root.render(<Probe />))
    act(() => take!())
    return { calls, sharper, confirm: () => act(() => pending?.()) }
  }

  it('asks first when shapes are edited, then lets go of them and takes it', () => {
    const { calls, confirm } = takeWith(true)
    expect(calls).toEqual([])
    confirm()
    expect(calls).toEqual(['doc cleared', 'selection cleared', 'sharper'])
  })

  it('takes it at once when only colors are edited', () => {
    const { calls } = takeWith(false)
    expect(calls).toEqual(['sharper'])
  })
})
