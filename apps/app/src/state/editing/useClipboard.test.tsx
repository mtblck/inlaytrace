// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Tool } from '../../components/Canvas'
import { docOf, NO_EDITS, visiblePaths, type Doc, type Edits } from '../../lib/doc'
import { pathBounds } from '../../lib/transform'
import { useCommands } from './useCommands'
import { useSelection } from './useSelection'
import { useShapeEdits } from './useShapeEdits'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const square = (id: string, x: number) => ({ id, fill: '#ff0000', d: `M${x} 0L${x + 10} 0L${x + 10} 10L${x} 10Z` })
const traced: Doc = { width: 640, height: 640, paths: [square('a', 0), square('b', 20)] }

let root: Root
let host: HTMLDivElement
let selection: ReturnType<typeof useSelection>
let commands: ReturnType<typeof useCommands>
let doc: Doc
const onError = vi.fn()

function Probe({ editing, tool }: { editing: boolean; tool: Tool }) {
  const [edits, setEdits] = useState<Edits>(NO_EDITS)
  doc = docOf(edits, traced)
  selection = useSelection({ doc, shown: visiblePaths(doc, edits.inks), edits, tool, onEdit: () => {} })
  const { editDoc } = useShapeEdits({ doc, traced, edits, commit: (f) => setEdits(f), tool, selection })
  commands = useCommands({ doc, selection, editDoc, shareEdges: true, inks: edits.inks, editing, again: null, remember: () => {}, onError })
  return <input aria-label="name" />
}
const show = (editing = true, tool: Tool = 'select') => act(() => root.render(<Probe editing={editing} tool={tool} />))

/** A clipboard event with this on it; resolves to the event and what was written. */
async function fire(type: 'copy' | 'cut' | 'paste', text = '', o: { files?: File[]; target?: EventTarget } = {}) {
  let written: string | null = null
  const e = Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
    clipboardData: { files: o.files ?? [], getData: () => text, setData: (_: string, t: string) => (written = t) },
  })
  await act(async () => void (o.target ?? document.body).dispatchEvent(e))
  return { e, written: written as string | null }
}
const until = (n: number) => vi.waitFor(async () => {
  await act(async () => {})
  expect(doc.paths).toHaveLength(n)
})
const lefts = () => doc.paths.map((p) => pathBounds(p.d)!.x)

beforeEach(() => {
  onError.mockClear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('the clipboard in Edit mode', () => {
  it('copies as SVG text and pastes a step further on each time, or in place with Shift', async () => {
    show()
    act(() => selection.select('a'))
    const { written } = await fire('copy')
    expect(written).toMatch(/^<svg/)
    await fire('paste', written!)
    await until(3)
    expect(selection.selectedIds).toHaveLength(1)
    await fire('paste', written!)
    await until(4)
    expect([...lefts()].sort((a, b) => a - b)).toEqual([0, 10, 20, 20])
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'V', metaKey: true, shiftKey: true })))
    await fire('paste', written!)
    await until(5)
    expect(lefts().filter((x) => x === 0)).toHaveLength(2)
    // In place was for that paste only.
    await fire('paste', written!)
    await until(6)
    expect(lefts().filter((x) => x === 0)).toHaveLength(2)
  })

  it('cuts, and pastes back where it was', async () => {
    show()
    act(() => selection.select('b'))
    const { written } = await fire('cut')
    expect(doc.paths.map((p) => p.id)).toEqual(['a'])
    await fire('paste', written!)
    await until(2)
    expect(lefts()).toEqual([0, 20])
  })

  it('doesn’t cut a whole shape while nodes are selected', async () => {
    show(true, 'nodes')
    act(() => selection.select('a'))
    act(() => selection.selectNodes([{ sub: 0, index: 0 }], 'set'))
    const { e } = await fire('cut')
    expect(e.defaultPrevented).toBe(false)
    expect(doc.paths).toHaveLength(2)
  })

  it('takes SVG copied elsewhere, and says when there is nothing in it', async () => {
    show()
    await fire('paste', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>')
    await until(3)
    await fire('paste', '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0 L')
    await vi.waitFor(() => expect(onError).toHaveBeenCalled())
    expect(doc.paths).toHaveLength(3)
  })

  it('leaves files, other text, text fields and the other modes alone', async () => {
    show()
    act(() => selection.select('a'))
    const { written } = await fire('copy')
    const field = host.querySelector('input')!
    expect((await fire('paste', '', { files: [new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' })] })).e.defaultPrevented).toBe(false)
    expect((await fire('paste', '')).e.defaultPrevented).toBe(false)
    expect((await fire('paste', 'hello')).e.defaultPrevented).toBe(false)
    expect((await fire('paste', written!, { target: field })).e.defaultPrevented).toBe(false)
    expect((await fire('copy', '', { target: field })).written).toBeNull()
    show(false)
    expect((await fire('paste', written!)).e.defaultPrevented).toBe(false)
    expect(doc.paths).toHaveLength(2)
  })
})

it('⌥-drag leaves the shape and drops a selected copy', async () => {
  show()
  act(() => selection.select('a'))
  await act(() => commands.dropCopy({ a: 1, b: 0, c: 0, d: 1, e: 50, f: 0 }))
  expect(lefts()).toEqual([0, 50, 20])
  expect(selection.selectedIds).toEqual([doc.paths[1].id])
})
