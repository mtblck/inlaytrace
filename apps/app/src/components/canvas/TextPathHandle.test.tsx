// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { TEXT_DEFAULT, fingerprint, type TextAlong } from '../../lib/textShape'
import { TextPathHandle } from './TextPathHandle'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let sent: { along: TextAlong; drag: number; land: () => void }[]
/** A square of 400 round its edge, clockwise from its top left, and a line. */
const SQUARE = 'M50 50L150 50L150 150L50 150Z'
const LINE = 'M0 100L200 100'
beforeEach(() => {
  sent = []
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})
const show = (along: TextAlong, paused = false) => {
  const d = 'M0 0L1 0L1 1Z'
  const shape = { id: 't', d, fill: '#000000', text: { ...TEXT_DEFAULT, words: 'Hi', at: [1, 0, 0, 1, 0, 0] as [number, number, number, number, number, number], along, of: fingerprint(d) } }
  act(() => root.render(<svg><TextPathHandle shape={shape} width={200} height={200} unit={1} hit={12} paused={paused} toSvg={(e) => ({ x: e.clientX, y: e.clientY })} onSlide={(_, along, drag) => new Promise((done) => sent.push({ along, drag, land: () => done(true) }))} /></svg>))
}
const el = () => host.querySelector<SVGGElement>('[data-text-handle]')!
/** Let what was sent be drawn, and what waited for it go. */
const land = () => act(async () => sent.at(-1)?.land())
const key = async (k: string, over: KeyboardEventInit = {}) => {
  act(() => void el().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...over })))
  await land()
}
const mouse = (type: string, x: number, y: number) => act(() => void el().dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true })))
const grip = () => ((c) => [Number(c.getAttribute('cx')), Number(c.getAttribute('cy'))] as const)(host.querySelector('[data-text-grip]')!)

it('slides and flips by keyboard, each press an undo, the words’ own way', async () => {
  show({ d: LINE, start: 0.5, off: 0, flip: false })
  await key('ArrowRight')
  await key('ArrowLeft', { shiftKey: true })
  await key('End')
  await key('Enter')
  expect(sent.map((s) => [s.along.start, s.along.flip])).toEqual([[0.51, false], [0.4, false], [1, false], [0.5, true]])
  expect(new Set(sent.map((s) => s.drag)).size).toBe(4)
  await key('Enter', { repeat: true })
  expect(sent).toHaveLength(4)
  show({ d: LINE, start: 0.25, off: 0, flip: true })
  expect(el().getAttribute('aria-valuetext')).toBe('75% along, flipped')
  await key('ArrowRight')
  await key('Home')
  expect(sent.slice(4).map((s) => s.along.start)).toEqual([0.24, 1])
})

it('goes on round a closed outline, and stops at a line’s ends', async () => {
  show({ d: SQUARE, start: 0.995, off: 0, flip: false })
  await key('ArrowRight')
  show({ d: LINE, start: 0.995, off: 0, flip: false })
  await key('ArrowRight')
  expect(sent.map((s) => s.along.start)).toEqual([0.005, 1])
})

it('drags along, one at a time and the newest next, and over to the other side', async () => {
  show({ d: LINE, start: 0.5, off: 0, flip: false })
  const [x, y] = grip()
  expect([x, y]).toEqual([expect.closeTo(100, 2), 136])
  mouse('pointerdown', x + 4, y)
  // A wobble isn't a drag.
  mouse('pointermove', x + 5, y)
  expect(sent).toHaveLength(0)
  for (const to of [110, 120, 140]) mouse('pointermove', to + 4, y)
  expect(sent.map((s) => s.along.start)).toEqual([expect.closeTo(0.55, 4)])
  // The handle is ahead of the words.
  expect(grip()[0]).toBeCloseTo(140, 1)
  await land()
  expect(sent.map((s) => s.along.start)).toEqual([0.55, 0.7].map((v) => expect.closeTo(v, 4)))
  await land()
  mouse('pointermove', 144, 80)
  expect(sent.at(-1)!.along).toMatchObject({ start: expect.closeTo(0.7, 4), flip: true })
  // It stays there, held from that side.
  await land()
  mouse('pointermove', 164, 90)
  expect(sent.at(-1)!.along).toMatchObject({ start: expect.closeTo(0.8, 4), flip: true })
  await land()
  mouse('pointerup', 164, 90)
  expect(new Set(sent.map((s) => s.drag)).size).toBe(1)
  mouse('pointermove', 20, 90)
  expect(sent).toHaveLength(4)
})

it('leaves a press to the Hand or Zoom', () => {
  show({ d: LINE, start: 0.5, off: 0, flip: false }, true)
  expect(el().style.pointerEvents).toBe('none')
})
