// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOLD_MS, ToolGroup } from './ToolGroup'
import { installRadioGroups } from '../lib/radioGroups'
import type { RailTool } from './RailButton'
import { railSlots } from './Workspace'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Id = 'select' | 'nodes' | 'lasso' | 'pen'
const tool = (id: Id, group?: string): RailTool<Id> => ({ id, label: id, key: id[0].toUpperCase(), icon: null, group })
const group = [tool('select', 's'), tool('nodes', 's'), tool('lasso', 's')]

describe('railSlots', () => {
  it('puts tools side by side with the same group in one slot', () => {
    expect(railSlots([...group, tool('pen')]).map((s) => s.map((t) => t.id))).toEqual([['select', 'nodes', 'lasso'], ['pen']])
  })
})

describe('ToolGroup', () => {
  let host: HTMLDivElement
  let root: Root
  beforeEach(() => {
    vi.useFakeTimers()
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.useRealTimers()
  })
  const draw = (current: Id, onTool = vi.fn()) => {
    act(() => root.render(<ToolGroup tools={group} tool={current} onTool={onTool} slim={false} keys btn="" />))
    return onTool
  }
  const slot = () => host.querySelector<HTMLButtonElement>('[data-tool-group]')!
  const menu = () => document.querySelector('[data-tool-menu]')

  it('shows one that works when the first is off for this drawing, and no key for a tool without one', () => {
    const off = [{ ...group[0], disabled: 'Needs filled shapes' }, { ...group[1], key: '' }]
    act(() => root.render(<ToolGroup tools={off} tool="pen" onTool={vi.fn()} slim={false} keys btn="" />))
    expect([slot().textContent, slot().disabled, slot().getAttribute('aria-keyshortcuts')]).toEqual(['nodes', false, null])
    expect(slot().title).toMatch(/^nodes\. Hold/)
  })

  it('shows the tool in hand, and remembers it when another tool is picked', () => {
    draw('nodes')
    // Its name is the tool's alone: the hint about holding it is a description.
    expect(slot().textContent).toBe('nodes')
    expect(document.getElementById(slot().getAttribute('aria-describedby')!)?.textContent).toMatch(/^Hold/)
    draw('pen')
    expect(slot().textContent).toContain('nodes')
    expect(slot().getAttribute('aria-checked')).toBe('false')
  })

  it('a click picks the tool on show; a held press lists them all instead', () => {
    const onTool = draw('select')
    act(() => slot().click())
    expect(onTool).toHaveBeenCalledWith('select')
    onTool.mockClear()
    act(() => {
      slot().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
      vi.advanceTimersByTime(HOLD_MS + 10)
    })
    expect([...menu()!.querySelectorAll('[role="menuitemradio"]')].map((b) => b.textContent)).toEqual(['select', 'nodes', 'lasso'])
    // The click that ends the held press doesn't pick the tool on show.
    act(() => slot().click())
    expect(onTool).not.toHaveBeenCalled()
    act(() => menu()!.querySelector<HTMLButtonElement>('[data-tool-option="lasso"]')!.click())
    expect(onTool).toHaveBeenCalledWith('lasso')
    expect(menu()).toBeNull()
    // Held and let go off the slot, no click comes to it: the next one still picks.
    act(() => {
      slot().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
      vi.advanceTimersByTime(HOLD_MS + 10)
      document.elementFromPoint = () => null
      document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
      vi.advanceTimersByTime(10)
    })
    onTool.mockClear()
    act(() => slot().click())
    expect(onTool).toHaveBeenCalledWith('select')
  })

  it('opens with Alt + ↓ past the page’s own radio keys, and a key always gives the focus back', () => {
    const stop = installRadioGroups()
    act(() => root.render(<div role="radiogroup"><ToolGroup tools={group} tool="select" onTool={vi.fn()} slim={false} keys btn="" /></div>))
    const press = (key: string, more = {}) => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...more })))
    for (const way of ['Escape', 'ArrowLeft', 'q']) {
      slot().focus()
      press('ArrowDown', { altKey: true })
      expect(document.activeElement?.getAttribute('data-tool-option')).toBe('select')
      press('End')
      expect(document.activeElement?.getAttribute('data-tool-option')).toBe('lasso')
      press(way)
      expect(menu()).toBeNull()
      expect(document.activeElement).toBe(slot())
    }
    stop()
  })
})
