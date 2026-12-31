// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { rescueFocus, useRowFocusRescue } from './focus'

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
