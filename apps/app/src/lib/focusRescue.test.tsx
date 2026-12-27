// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { focusLost, standIn, useFocusRescue } from './focusRescue'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Panel() {
  useFocusRescue()
  const [shown, setShown] = useState(true)
  const [grouped, setGrouped] = useState(true)
  return (
    <aside>
      <button>First</button>
      {shown && <button onClick={() => setShown(false)}>Delete</button>}
      <button disabled={!grouped} onClick={() => setGrouped(false)}>
        Ungroup
      </button>
      <button>Last</button>
    </aside>
  )
}

let root: Root
let host: HTMLDivElement
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === name)!
const click = async (name: string) => {
  const b = button(name)
  b.focus()
  await act(async () => b.click())
  await act(async () => void (await vi.advanceTimersByTimeAsync(300)))
}

beforeEach(() => {
  vi.useFakeTimers()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root.render(<Panel />))
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

describe('focus a click takes away', () => {
  it('moves to the next control when the clicked one is removed', async () => {
    await click('Delete')
    expect(document.activeElement?.textContent).toBe('Ungroup')
  })

  it('moves on when the clicked one turns itself off', async () => {
    await click('Ungroup')
    expect(document.activeElement?.textContent).toBe('Last')
  })

  it('leaves focus alone when the click took nothing away', async () => {
    await click('First')
    expect(document.activeElement?.textContent).toBe('First')
  })

  it('goes to a control put in the lost one’s place, and else to the one before', () => {
    const [a, gone, b] = [document.createElement('button'), document.createElement('button'), document.createElement('button')]
    host.append(a, b)
    expect(standIn([a, gone], 1, [a, b])).toBe(b)
    expect(standIn([a, gone], 1, [a])).toBe(a)
    expect(focusLost(document)).toBe(true)
    a.remove()
    b.remove()
  })
})
