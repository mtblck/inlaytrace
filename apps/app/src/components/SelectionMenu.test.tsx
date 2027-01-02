// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DocPath } from '../lib/doc'
import { menuItems, SelectionMenu, type SelectionMenuProps } from './SelectionMenu'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const square = (id: string, x: number, extra: Partial<DocPath> = {}): DocPath => ({ id, fill: '#ff0000', d: `M${x} 0L${x + 10} 0L${x + 10} 10L${x} 10Z`, ...extra })
const noop = () => {}
const base = { breakable: false, grouped: false, onGroup: noop, onUngroup: noop, onEditNodes: noop }
const labels = (paths: DocPath[], extra = {}) => menuItems({ ...base, paths, ...extra }).map((g) => g.map((i) => i.label))

describe('menuItems', () => {
  it('offers Combine for two filled shapes, not with a line among them', () => {
    expect(labels([square('a', 0), square('b', 20)])[0]).toEqual(['Unite', 'Subtract', 'Intersect', 'Divide'])
    expect(labels([square('a', 0), square('b', 20, { stroke: 2 })]).flat()).not.toContain('Unite')
  })

  it('offers the clip mask for two things or more, and its release', () => {
    const two = [square('a', 0), square('b', 20)]
    const masks = (extra: object) => labels(two, extra).flat().filter((l) => l.includes('mask'))
    expect(masks({})).toEqual([])
    expect(masks({ maskable: true })).toEqual(['Use top as mask'])
    expect(masks({ masked: true })).toEqual(['Release mask'])
  })

  it('names what one shape would tidy into, and offers Edit nodes', () => {
    const flat = labels([square('a', 0)]).flat()
    expect(flat).toContain('Tidy into a rectangle')
    expect(flat).toContain('Edit nodes')
    expect(flat).toEqual(expect.arrayContaining(['Duplicate', 'Flip horizontal', 'Flip vertical']))
    expect(flat.at(-1)).toBe('Delete')
  })
  it('offers Outline stroke on a line only', () => {
    expect(labels([square('a', 0)]).flat()).not.toContain('Outline stroke')
    expect(labels([square('a', 0, { stroke: 2 })]).flat()).toContain('Outline stroke')
  })
  it('offers to join lines, or in Direct select the ends picked', () => {
    const lines = square('a', 0, { stroke: 2, d: 'M0 0L9 0L9 9M20 0L30 0' })
    const find = (nodes?: { sub: number; index: number }[]) => menuItems({ ...base, paths: [lines], nodes }).flat().find((i) => /Join ends|Close line/.test(i.label))
    expect(find()).toMatchObject({ label: 'Join ends', command: { kind: 'join' } })
    const ends = [{ sub: 0, index: 2 }, { sub: 1, index: 0 }]
    expect(find(ends)).toMatchObject({ label: 'Join ends', command: { kind: 'join', nodes: ends } })
    expect(find([ends[0]])).toMatchObject({ label: 'Close line' })
    expect(find([])).toBeUndefined()
  })
  it('counts what Delete takes, and offers Group, Ungroup and Break apart when they apply', () => {
    const flat = labels([square('a', 0), square('b', 20)], { breakable: true, grouped: true }).flat()
    expect(flat).toEqual(expect.arrayContaining(['Break apart', 'Group', 'Ungroup', 'Delete 2 shapes']))
  })
  it('says “an ellipse”, and deletes just the nodes in Direct select', () => {
    const oval = 'M0 5C0 2.2 4.5 0 10 0C15.5 0 20 2.2 20 5C20 7.8 15.5 10 10 10C4.5 10 0 7.8 0 5Z'
    expect(labels([square('a', 0, { d: oval })]).flat()).toContain('Tidy into an ellipse')
    expect(labels([square('a', 0)], { onDeleteNodes: noop }).flat().at(-1)).toBe('Delete nodes')
  })
})

describe('SelectionMenu', () => {
  let host: HTMLDivElement
  let root: Root
  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })
  const open = (over: Partial<SelectionMenuProps> = {}) => {
    const props: SelectionMenuProps = { ...base, at: { x: 10, y: 10 }, paths: [square('a', 0), square('b', 20)], onClose: vi.fn(), onPreview: vi.fn(), onCommand: vi.fn(async () => null), ...over }
    act(() => root.render(<SelectionMenu {...props} />))
    return props
  }
  const key = (k: string) => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })))

  it('focuses the first item, previews what is focused from the keyboard and moves with the arrow keys', () => {
    // Opened by a right-click: the first item has focus, but the drawing waits for a hover or a key.
    const q = open()
    expect(document.activeElement?.textContent).toBe('Unite')
    expect(q.onPreview).not.toHaveBeenCalled()
    act(() => root.render(<></>))
    const p = open({ at: { x: 10, y: 10, keys: true } })
    expect(document.activeElement?.textContent).toBe('Unite')
    expect(p.onPreview).toHaveBeenLastCalledWith({ kind: 'combine', op: 'unite' })
    key('ArrowDown')
    expect(document.activeElement?.textContent).toBe('Subtract')
    key('End')
    expect(document.activeElement?.textContent).toBe('Delete 2 shapes')
    key('ArrowDown')
    expect(document.activeElement?.textContent).toBe('Unite')
  })
  it('does the command and closes, or stays open to say why not', async () => {
    const p = open()
    await act(async () => (document.activeElement as HTMLElement).click())
    expect(p.onCommand).toHaveBeenCalledWith({ kind: 'combine', op: 'unite' })
    expect(p.onClose).toHaveBeenCalled()
    const q = open({ onCommand: vi.fn(async () => 'These shapes don’t all overlap.'), onClose: vi.fn() })
    await act(async () => {
      const item = host.querySelector('[data-menu-item="Intersect"]') as HTMLElement
      item.focus()
      item.click()
    })
    expect(q.onClose).not.toHaveBeenCalled()
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('overlap')
    // Focus stays on the item, so the arrow keys still move through the menu.
    expect(document.activeElement?.getAttribute('data-menu-item')).toBe('Intersect')
  })
  it('closes on Escape and on a press outside', () => {
    const p = open()
    key('Escape')
    expect(p.onClose).toHaveBeenCalledTimes(1)
    act(() => void document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })))
    expect(p.onClose).toHaveBeenCalledTimes(2)
  })
})
