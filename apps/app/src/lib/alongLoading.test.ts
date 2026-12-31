// Its own file, so the band code (alongBands.ts) hasn't loaded yet when it starts.
import { expect, it } from 'vitest'
import { bandsReady, loadBands, onBandsReady, type AlongGradient } from './alongGradient'
import { buildSvg, docFromTrace, NO_INKS, type Doc } from './doc'
import { importSvg } from './svgImport'

const g: AlongGradient = { type: 'along', points: [[10, 50], [190, 50]], stops: [{ offset: 0, color: '#ff0000' }, { offset: 1, color: '#0000ff' }] }

it('writes the shape in its average color, keeping its line, until the band code has come', async () => {
  const doc: Doc = docFromTrace({ width: 200, height: 100, paths: [{ d: 'M0 0L200 0L200 100L0 100Z', fill: '#800080' }] })
  doc.paths = doc.paths.map((p) => ({ ...p, gradient: g }))
  expect(bandsReady()).toBe(false)
  let heard = 0
  const stop = onBandsReady(() => heard++)
  const before = buildSvg(doc, NO_INKS)
  expect(before).toContain('data-inlay-along="10,50')
  expect(before).toContain('fill="#800080"')
  expect(before).not.toContain('<linearGradient')
  expect(importSvg(before).trace.paths[0].gradient).toMatchObject({ type: 'along', points: [[10, 50], [190, 50]] })
  await loadBands()
  stop()
  expect(heard).toBe(1)
  expect((buildSvg(doc, NO_INKS).match(/<linearGradient /g) ?? []).length).toBeGreaterThan(8)
})
