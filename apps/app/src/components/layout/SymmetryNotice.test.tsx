// @vitest-environment jsdom
/**
 * Automatic symmetry (state/pipeline/useSymmetric) and what the canvas says about it, on the real paper.js core
 * build loaded under jsdom the way lib/boolean.test.ts does it.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type PaperNS from 'paper/dist/paper-core'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { scopeFor } from '../../lib/mirror'
import type { Trace } from '../../lib/svg'
import { useSymmetric, type Symmetric } from '../../state/pipeline/useSymmetric'
import type { FoundAxis } from '../../state/pipeline/useTrace'
import { SymmetryNotice, symmetryDoes } from './SymmetryNotice'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let paper: typeof PaperNS
vi.mock('../../lib/paper', () => ({ loadPaper: () => Promise.resolve(paper) }))
beforeAll(async () => {
  const inert: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'canvas' ? undefined : inert),
    apply: () => inert,
  })
  HTMLCanvasElement.prototype.getContext = (() => inert) as unknown as HTMLCanvasElement['getContext']
  const m = await import('paper/dist/paper-core')
  paper = ((m as unknown as { default?: typeof PaperNS }).default ?? m) as typeof PaperNS
})

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  localStorage.clear()
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const square = (x: number, y: number, s: number) => `M${x} ${y}L${x + s} ${y}L${x + s} ${y + s}L${x} ${y + s}Z`
// A red square on the left only: mirrored left onto right, a second one appears at x 70–90.
const lopsided: Trace = { width: 100, height: 100, paths: [{ d: square(0, 0, 100), fill: '#ffffff' }, { d: square(10, 40, 20), fill: '#ff0000' }] }
const axis = (score: number): FoundAxis => ({ orientation: 'vertical', position: 50, keep: 'start', score })

let seen: Symmetric
function Harness({ trace, found, text = false, detached = false, area = false, waiting = false }: { trace: Trace; found: FoundAxis | null; text?: boolean; detached?: boolean; area?: boolean; waiting?: boolean }) {
  seen = useSymmetric(trace, found, { text, detached, area, waiting })
  return <SymmetryNotice symmetric={seen} />
}
const show = async (p: Parameters<typeof Harness>[0]) => {
  await act(async () => root.render(<Harness {...p} />))
  // The paper.js import, then the mirror.
  await act(async () => {})
}
/** How far right the red shapes reach. */
const redRight = () => Math.max(...seen.trace!.paths.filter((p) => p.fill === '#ff0000').map((p) => new (scopeFor(paper).CompoundPath)({ pathData: p.d, insert: false }).bounds.right))
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === name)
const notice = () => host.querySelector('[data-symmetry-notice]')

describe('automatic symmetry', () => {
  it('makes a nearly exact image exactly symmetrical, says so, and keeps it as drawn when asked', async () => {
    const found = axis(0.99)
    await show({ trace: lopsided, found })
    expect(seen.applied).toBe(found)
    expect(redRight()).toBeCloseTo(90, 3)
    expect(notice()?.getAttribute('data-symmetry-notice')).toBe('applied')
    expect(notice()?.textContent).toContain('Made exactly symmetrical: the left half is mirrored onto the right (99% of the image matched).')
    await act(async () => button('Keep it as drawn')!.click())
    expect(seen.applied).toBeNull()
    expect(seen.trace).toBe(lopsided)
    expect(notice()).toBeNull()
  })

  it('offers an image under the bar instead, and applies it when asked', async () => {
    const found = axis(0.96)
    await show({ trace: lopsided, found })
    expect(seen.trace).toBe(lopsided)
    expect(notice()?.textContent).toContain('This image is nearly symmetrical (96% matches).')
    await act(async () => button('Make it symmetrical')!.click())
    await act(async () => {})
    expect(redRight()).toBeCloseTo(90, 3)
    expect(notice()?.getAttribute('data-symmetry-notice')).toBe('applied')
  })

  it('leaves stroked lines, text set as type and nothing found alone', async () => {
    const lines: Trace = { ...lopsided, paths: [{ d: 'M10 10L30 30', fill: '#000000', stroke: 2 }] }
    for (const p of [{ trace: lines, found: axis(0.99) }, { trace: lopsided, found: axis(0.99), text: true }, { trace: lopsided, found: null }]) {
      await show(p)
      expect(seen.trace).toBe(p.trace)
      expect(seen.applied ?? seen.offered).toBeNull()
      expect(notice()).toBeNull()
    }
  })

  it('starts on no hand-edited shapes, but stays once applied', async () => {
    await show({ trace: lopsided, found: axis(0.99), detached: true })
    expect(seen.applied ?? seen.offered).toBeNull()
    const found = axis(0.99)
    await show({ trace: lopsided, found })
    await show({ trace: lopsided, found, detached: true })
    expect(seen.applied).toBe(found)
    // The edited shapes keep it, so it can't be undone from here.
    expect(button('Keep it as drawn')).toBeUndefined()
  })

  it('only offers it with a Detail area painted, and waits for the area when asked', async () => {
    const found = axis(0.99)
    await show({ trace: lopsided, found, area: true, waiting: true })
    expect(seen.trace).toBe(lopsided)
    expect(notice()?.textContent).toContain("but a Detail area is painted, so it wasn't made exact by itself")
    await act(async () => button('Make it symmetrical')!.click())
    await act(async () => {})
    expect(seen.trace).toBe(lopsided)
    await show({ trace: lopsided, found, area: true })
    expect(redRight()).toBeCloseTo(90, 3)
  })

  it('gives focus to the drawing when a button takes itself away', async () => {
    const region = document.body.appendChild(Object.assign(document.createElement('div'), { tabIndex: -1 }))
    region.setAttribute('data-stage-region', '')
    await show({ trace: lopsided, found: axis(0.99) })
    const keep = button('Keep it as drawn')!
    keep.focus()
    await act(async () => keep.click())
    await act(() => new Promise((done) => setTimeout(done)))
    expect(document.activeElement).toBe(region)
    region.remove()
  })

  it('does nothing, and offers nothing, with it turned off', async () => {
    await show({ trace: lopsided, found: axis(0.99) })
    await act(async () => seen.setAuto(false))
    expect(seen.applied ?? seen.offered).toBeNull()
    expect(JSON.parse(localStorage.getItem('inlay-symmetry')!)).toEqual({ auto: false })
    await show({ trace: lopsided, found: axis(0.96) })
    expect(notice()).toBeNull()
  })

  it('says what a turn and the other halves do', () => {
    expect(symmetryDoes({ orientation: 'rotation', cx: 5, cy: 5, order: 5 })).toBe('the top slice is repeated 5 times around the center')
    expect(symmetryDoes({ orientation: 'horizontal', position: 5, keep: 'end' })).toBe('the bottom half is mirrored onto the top')
  })
})
