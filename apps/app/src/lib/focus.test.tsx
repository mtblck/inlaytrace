// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { rescueFocus, useDialogFocus, useRowFocusRescue } from './focus'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// jsdom does no layout, so offsetParent is always null there: count every attached row as shown.
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return this.parentElement } })
})

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  document.body.replaceChildren()
})

function Rows({ keys }: { keys: string[] }) {
  const list = useRef<HTMLDivElement>(null)
  const rowFocus = useRowFocusRescue(list, '[data-row-key] > button', keys)
  return (
    <>
      <div ref={list} {...rowFocus}>
        {keys.map((k) => (
          <div key={k} data-row-key={k}>
            <button>{k}</button>
          </div>
        ))}
      </div>
      <button data-elsewhere>elsewhere</button>
    </>
  )
}
const row = (k: string) => host.querySelector<HTMLButtonElement>(`[data-row-key="${k}"] > button`)!

describe('useRowFocusRescue', () => {
  it('gives focus to the row now in the deleted row’s place', () => {
    act(() => root.render(<Rows keys={['a', 'b', 'c']} />))
    act(() => row('b').focus())
    act(() => root.render(<Rows keys={['a', 'c']} />))
    expect(document.activeElement).toBe(row('c'))
  })

  it('gives focus to the last row when the last one was deleted', () => {
    act(() => root.render(<Rows keys={['a', 'b', 'c']} />))
    act(() => row('c').focus())
    act(() => root.render(<Rows keys={['a', 'b']} />))
    expect(document.activeElement).toBe(row('b'))
  })

  it('leaves focus alone once it has moved elsewhere', () => {
    act(() => root.render(<Rows keys={['a', 'b', 'c']} />))
    act(() => row('b').focus())
    const elsewhere = host.querySelector<HTMLButtonElement>('[data-elsewhere]')!
    act(() => elsewhere.focus())
    act(() => root.render(<Rows keys={['a', 'c']} />))
    expect(document.activeElement).toBe(elsewhere)
  })

  it('forgets the row when focus leaves to nothing, so a later delete takes no focus', () => {
    act(() => root.render(<Rows keys={['a', 'b', 'c']} />))
    act(() => row('b').focus())
    act(() => row('b').blur())
    act(() => root.render(<Rows keys={['a', 'c']} />))
    expect(document.activeElement).toBe(document.body)
  })
})

function Dialog({ step }: { step: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useDialogFocus(ref, step, 'dialog-title')
  return (
    <div ref={ref}>
      <h2 id="dialog-title">Guide</h2>
      <div data-guide-body>{step < 2 && <h3>Step {step}</h3>}</div>
    </div>
  )
}

describe('useDialogFocus', () => {
  it('focuses each step’s heading, or the title when a step has none', () => {
    act(() => root.render(<Dialog step={0} />))
    expect(document.activeElement?.textContent).toBe('Step 0')
    act(() => (document.activeElement as HTMLElement).blur())
    act(() => root.render(<Dialog step={2} />))
    expect(document.activeElement?.id).toBe('dialog-title')
  })

  it('gives focus back to the opener once it unmounts (Dismiss), and to the drawing if the opener is gone', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame'] })
    try {
      const opener = document.body.appendChild(document.createElement('button'))
      opener.focus()
      act(() => root.render(<Dialog step={2} />))
      act(() => root.render(<></>))
      vi.advanceTimersToNextFrame()
      expect(document.activeElement).toBe(opener)

      const stage = document.body.appendChild(document.createElement('div'))
      stage.dataset.stageRegion = ''
      stage.tabIndex = -1
      opener.focus()
      act(() => root.render(<Dialog step={2} />))
      opener.remove()
      act(() => root.render(<></>))
      vi.advanceTimersToNextFrame()
      expect(document.activeElement).toBe(stage)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('rescueFocus', () => {
  it('only takes focus that was lost', () => {
    const a = document.body.appendChild(document.createElement('button'))
    const b = document.body.appendChild(document.createElement('button'))
    a.focus()
    rescueFocus(b)
    expect(document.activeElement).toBe(a)
    a.blur()
    rescueFocus(b)
    expect(document.activeElement).toBe(b)
  })
})
