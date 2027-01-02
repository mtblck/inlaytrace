import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadParts, onDemand } from './onDemand'

const Hello = ({ name }: { name: string }) => <p>Hello {name}</p>

let host: HTMLElement
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

describe('onDemand', () => {
  it('loads a part when it is first drawn, once', async () => {
    const load = vi.fn(async () => Hello)
    const Part = onDemand(load)
    expect(load).not.toHaveBeenCalled()
    await act(async () => root.render([createElement(Part, { key: 1, name: 'one' }), createElement(Part, { key: 2, name: 'two' })]))
    expect(host.textContent).toBe('Hello oneHello two')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('draws a part that was fetched ahead at once', async () => {
    const Part = onDemand(async () => Hello)
    await act(async () => loadParts())
    act(() => root.render(<Part name="there" />))
    expect(host.textContent).toBe('Hello there')
  })

  it('says so when a part does not load, and tries again the next time it is drawn', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const load = vi.fn(async () => Hello)
    load.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const Part = onDemand(load)
    await act(async () => root.render(<Part name="there" />))
    expect(host.querySelector('[role=alert]')?.textContent).toContain('didn’t load')
    await act(async () => root.render(null))
    await act(async () => root.render(<Part name="there" />))
    expect(host.textContent).toBe('Hello there')
  })

  it('says so over the page for a part drawn in an <svg>, where HTML never shows', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Part = onDemand(async () => Promise.reject(new TypeError('Failed to fetch')) as Promise<typeof Hello>, { inSvg: true })
    await act(async () => root.render(<svg><Part name="there" /></svg>))
    const note = document.querySelector('[role=alert]')
    expect([note instanceof HTMLElement, note?.closest('svg')]).toEqual([true, null])
  })

  it('leaves a fault in the part itself to the page', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Part = onDemand(async () => (): never => {
      throw new Error('a bug')
    })
    await expect(act(async () => root.render(<Part />))).rejects.toThrow('a bug')
  })
})
