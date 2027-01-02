import { readFileSync } from 'node:fs'
import paper from 'paper/dist/paper-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clipOf, pasteClip } from './clipboard'
import type { Doc, DocPath } from './doc'
import { parsePath, serializePath } from './pathdata'
import { checkEdits } from './sessionCheck'
import { fontFamilies, loadFont, renderText } from './textRender'
import { checkText, fingerprint, TEXT_DEFAULT, textOf, textScale, type TextInfo } from './textShape'
import { pathBounds, rotateAbout, transformShape } from './transform'

const FONTS = 'apps/app/public/models/fonts/'
const fetched = vi.fn(async (url: string) => {
  const file = url.slice(url.lastIndexOf('/') + 1)
  return new Response(readFileSync(FONTS + file))
})
vi.stubGlobal('fetch', fetched)
afterEach(() => fetched.mockClear())

const P = paper as unknown as Parameters<typeof renderText>[0]
const draft = (t: Partial<TextInfo> = {}) => ({ ...TEXT_DEFAULT, words: 'Text', at: [1, 0, 0, 1, 0, 0] as TextInfo['at'], ...t })
const set = async (t: Partial<TextInfo> = {}) => renderText(P, await loadFont(t.font ?? TEXT_DEFAULT.font), draft(t))
const shape = async (t: Partial<TextInfo> = {}): Promise<DocPath & { text: TextInfo }> => {
  const { d } = await set(t)
  return { id: 'a', d, fill: '#000000', text: { ...draft(t), of: fingerprint(d) } }
}

describe('setting text', () => {
  it('stands on its baseline at its size', async () => {
    const b = pathBounds((await set({ words: 'H', size: 100 })).d)!
    expect(b.y + b.h).toBeCloseTo(0, 1)
    // Montserrat's capitals are 0.7 of its size.
    expect(b.h).toBeCloseTo(70, 0)
  })
  it('starts, centers or ends each line at the same place', async () => {
    const mid = async (align: TextInfo['align']) => {
      const b = pathBounds((await set({ words: 'HIIH', align })).d)!
      return b.x + b.w / 2
    }
    expect(await mid('left')).toBeGreaterThan(40)
    expect(await mid('center')).toBeCloseTo(0, 0)
    expect(await mid('right')).toBeLessThan(-40)
  })
  it('spaces letters and lines', async () => {
    const wide = pathBounds((await set({ words: 'HH', size: 100, spacing: 50 })).d)!.w - pathBounds((await set({ words: 'HH', size: 100 })).d)!.w
    expect(wide).toBeCloseTo(50, 1)
    const b = pathBounds((await set({ words: 'H\nH', size: 100, leading: 2 })).d)!
    expect(b.y + b.h).toBeCloseTo(200, 1)
  })
  it('welds letters that overlap into one outline', async () => {
    const outlines = async (words: string, font: string) => parsePath((await set({ words, font, size: 100 })).d).length
    expect(await outlines('ll', 'Montserrat-700')).toBe(2)
    // A script font's letters join.
    expect(await outlines('nn', 'Pacifico-400')).toBe(1)
  })
  it('finds the accented letter for a letter and its accent typed apart', async () => {
    expect(await set({ words: 'e\u0301' })).toEqual(await set({ words: 'é' }))
  })
  it('says which characters the font doesn’t have, and sets the rest', async () => {
    const r = await set({ words: 'Aж 字' })
    expect(r.missing).toEqual(['ж', '字'])
    expect(r.d).toBe((await set({ words: 'A' })).d)
    expect((await set({ words: '字' })).d).toBe('')
  })
  it('fetches a font once, and again if that failed', async () => {
    await Promise.all([loadFont('Anton-400'), loadFont('Anton-400')])
    expect(fetched).toHaveBeenCalledTimes(1)
    fetched.mockResolvedValueOnce(new Response(null, { status: 404 }))
    await expect(loadFont('Lobster-400')).rejects.toThrow()
    await expect(loadFont('Lobster-400')).resolves.toBeTruthy()
  })
  it('lists every family with its weights and kind', async () => {
    const all = await fontFamilies()
    expect(all.length).toBeGreaterThan(100)
    expect(all.find((f) => f.family === 'Montserrat')).toMatchObject({ kind: 'sans', styles: expect.arrayContaining([{ id: TEXT_DEFAULT.font, weight: 700 }]) })
    for (const f of all) expect(['sans', 'display', 'serif', 'script', 'mono']).toContain(f.kind)
  })
})

describe('a text’s words', () => {
  it('go with the shape as it’s moved, scaled and turned, so it’s set again in place', async () => {
    const p = await shape({ size: 100 })
    const m = rotateAbout({ x: 30, y: 10 }, 30)
    const moved = { ...p, ...transformShape(transformShape(p, { a: 2, b: 0, c: 0, d: 2, e: 5, f: 7 }), m) }
    const t = textOf(moved)!
    expect(t.words).toBe('Text')
    expect(textScale(t)).toBeCloseTo(2, 6)
    const again = pathBounds((await set(t)).d)!
    const now = pathBounds(moved.d)!
    for (const k of ['x', 'y', 'w', 'h'] as const) expect(again[k]).toBeCloseTo(now[k], 1)
  })
  it('are gone once the outlines are changed', async () => {
    const p = await shape()
    const subs = parsePath(p.d)
    subs[0].nodes[0].x += 5
    expect(textOf({ ...p, d: serializePath(subs) })).toBeNull()
    expect(transformShape({ ...p, d: serializePath(subs) }, { a: 1, b: 0, c: 0, d: 1, e: 5, f: 0 }).text).toBeUndefined()
  })
  it('come with a copy', async () => {
    const p = await shape()
    const doc: Doc = { width: 200, height: 100, paths: [p] }
    const { doc: next, selected } = pasteClip(doc, clipOf(doc, ['a'])!, { a: 1, b: 0, c: 0, d: 1, e: 20, f: 0 })
    const copy = textOf(next.paths.find((q) => q.id === selected[0])!)!
    expect([copy.words, copy.at[4]]).toEqual(['Text', 20])
  })
  it('come back with a saved session, checked', async () => {
    const p = await shape()
    const back = checkEdits({ inks: { recolor: {}, removed: [] }, doc: { width: 200, height: 100, paths: [p] } }).doc!.paths[0]
    expect(textOf(back)).toEqual(p.text)
    // Scaled up and then typed small, or the other way: its own size is past what the field takes, and it's kept.
    for (const size of [0.4, 6000]) expect(checkText({ ...p.text, size })?.size).toBe(size)
    for (const bad of [{ font: '../../x-400' }, { size: -1 }, { size: '9' }, { words: '' }, { words: 'x'.repeat(501) }, { align: 'middle' }, { at: [1, 0, 0, 1, 0] }, { at: [1, 0, 0, 1, 0, null] }]) expect(checkText({ ...p.text, ...bad })).toBeUndefined()
    expect(checkText('words')).toBeUndefined()
  })
})
