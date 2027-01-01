import { strFromU8, unzipSync } from 'fflate'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { optimize } from 'svgo/browser'
import { SVGO } from '../engine/svgo'
import { setOptimizer } from './save'
import { baseName, downloadSet, failedNote, setZip, zipSet, type SetImage, type SetOptions } from './setFiles'
import { setItem, type SetItem } from './imageSet'
import { CUT_DEFAULTS, ENGRAVE_DEFAULTS, PRINT_DEFAULTS, SHADE_DEFAULTS, STENCIL_DEFAULTS, WRAP_DEFAULTS } from '../make/options'
import { NO_INKS } from './doc'
import { USES } from './uses'

const STICKER = USES.find((u) => u.id === 'sticker')!.sticker!

// The export worker's files, made here; Engrave's PNG and the sticker worker stand in.
vi.mock('../make/engrave', () => ({ engraveFile: async (_b: unknown, _o: unknown, name: string) => ({ blob: new Blob(['png']), name: `${name}-engrave.png` }) }))
vi.mock('./image', () => ({ loadSource: async () => ({ bitmap: { close() {} }, url: 'blob:x' }) }))
const sticker = vi.fn()
vi.mock('../engine/client', () => ({ TraceClient: class { sticker = sticker; dispose() {} } }))
const checkThin = vi.fn(async () => ({ parts: 0, spots: [] }))
vi.mock('../make/thinCheck', () => ({ THIN_CARDS: new Set(['laser', 'cricut']), checkThin: (...a: unknown[]) => checkThin(...(a as [])) }))
vi.mock('./save', async (orig) => ({ ...(await orig<typeof import('./save')>()), save: () => {} }))
vi.mock('./track', () => ({ track: () => {} }))
vi.mock('./exportsClient', async () => ({ offThread: async () => await import('./exports') }))
beforeAll(() => setOptimizer(async (svg) => optimize(svg, SVGO).data))

const square = (fill: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" viewBox="0 0 40 20"><path fill="#ffffff" d="M0 0H40V20H0Z"/><path fill="${fill}" d="M5 5H15V15H5Z"/><path fill="#0000ff" d="M25 5H35V15H25Z"/></svg>`
const image = (name: string, trace: string | null, extra: Partial<SetImage> = {}): SetImage => ({ name, file: new File(['x'], name, { type: 'image/png' }), settings: null, edits: null, trace, ...extra })
const options = (card: SetOptions['card'], more: Partial<SetOptions> = {}): SetOptions => ({ card, exportSize: null, sticker: null, engrave: ENGRAVE_DEFAULTS, shade: SHADE_DEFAULTS, wrap: WRAP_DEFAULTS, print: PRINT_DEFAULTS, stencil: STENCIL_DEFAULTS, kerf: CUT_DEFAULTS.kerf, thin: CUT_DEFAULTS.thin, ...more })
const files = (zip: Uint8Array) => Object.fromEntries(Object.entries(unzipSync(zip)).map(([n, b]) => [n, strFromU8(b)]))

describe('a set’s Download', () => {
  it('zips an SVG of each image in the set’s order, named after it, repeats kept apart', async () => {
    const got = await setZip([image('b.png', square('#ff0000')), image('a.jpg', square('#00ff00')), image('b.jpg', square('#ff0000'))], options('print'))
    expect(got.count).toBe(3)
    expect(Object.keys(files(got.zip))).toEqual(['b.svg', 'a.svg', 'b-2.svg'])
  })

  it('draws each image with its own edits, at the export size', async () => {
    const edits = { inks: { recolor: { '#0000ff': '#123456' }, removed: [] }, doc: null, background: null }
    const got = files((await setZip([image('logo.png', square('#ff0000'), { edits })], options('print', { exportSize: { width: 80, unit: 'px' } }))).zip)
    expect(got['logo.svg']).toContain('#123456')
    expect(got['logo.svg']).toMatch(/width="80"/)
    expect(got['logo.svg']).toMatch(/height="40"/)
  })

  it('makes the card’s file: a cut file each for Laser cut, a folder of layers each for Cricut', async () => {
    const two = [image('one.png', square('#ff0000')), image('two.png', square('#00ff00'))]
    expect(Object.keys(files((await setZip(two, options('laser'))).zip))).toEqual(['one-cut.svg', 'two-cut.svg'])
    const layers = Object.keys(files((await setZip(two, options('cricut'))).zip))
    expect(layers.filter((n) => n.startsWith('one/')).length).toBeGreaterThan(1)
    expect(layers).toContain('two/two-all.svg')
  })

  it('leaves out an image whose file can’t be made, and says which and why', async () => {
    const got = await setZip([image('good.png', square('#ff0000')), image('lost.png', null)], options('print'))
    expect(got.count).toBe(1)
    expect(got.failed).toEqual([{ name: 'lost', message: 'It isn’t traced yet.' }])
    expect(Object.keys(files(got.zip))).toEqual(['good.svg'])
  })

  it('uses the drawing on screen as it is', async () => {
    const drawing = { name: 'shown', doc: { width: 10, height: 10, paths: [] }, edits: { inks: NO_INKS, background: null }, sticker: null, size: { width: 10, height: 10, unit: 'px' as const }, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path fill="red" d="M1 1h2v2H1z"/></svg>', optimized: null }
    const got = files((await setZip([image('x.png', null, { drawing })], options('print'))).zip)
    expect(Object.keys(got)).toEqual(['shown.svg'])
  })

  it('names a file without folders or hidden names, and an unnamed one by its place', () => {
    expect(baseName('.png', 4)).toBe('image-5')
    expect(baseName('../logo/v2.png', 0)).toBe('logo-v2')
    expect(baseName('Bird: blue?.jpg', 0)).toBe('Bird- blue-')
  })

  it('makes Engrave’s file from each image itself, untraced ones too', async () => {
    const got = await setZip([image('photo.jpg', null), image('other.jpg', null)], options('engrave'))
    expect(got.count).toBe(2)
    expect(Object.keys(files(got.zip))).toEqual(['photo-engrave.png', 'other-engrave.png'])
  })

  it('gives each sticker its own image’s sticker options, the one on screen for an image never opened', async () => {
    const seen: string[] = []
    sticker.mockImplementation(async (_w: number, _h: number, _art: unknown, o: unknown) => (seen.push(JSON.stringify(o)), { type: 'sticker', backing: 'M0 0H40V20H0Z', fill: '#ffffff', cut: 'M0 0H40V20H0Z', box: { x: 0, y: 0, width: 40, height: 20 } }))
    const base = STICKER
    const mine = { ...base, margin: base.margin * 2 }
    const edits = { inks: NO_INKS, doc: null, background: null, sticker: mine }
    const got = await setZip([image('a.png', square('#ff0000'), { edits }), image('b.png', square('#00ff00'))], options('sticker', { sticker: base }))
    expect(got.count).toBe(2)
    expect(seen.length).toBe(2)
    expect(seen[0]).not.toBe(seen[1])
  })

  it('zipSet leaves out images with nothing to make, and names the zip for the card', async () => {
    const got = await zipSet([{ key: 'k', title: 'kept', file: new File(['x'], 'kept.png'), settings: null, edits: null, trace: square('#ff0000') }, { key: 'l', title: null, file: new File(['x'], 'later.png'), settings: null, edits: null, trace: null }], options('laser'))
    expect(got.file?.name).toBe('inlay-1-laser.zip')
    expect(got.note).toBeNull()
  })

  it('zipSet leaves out unticked images', async () => {
    const one = (key: string, out?: boolean) => ({ key, title: key, file: new File(['x'], `${key}.png`), settings: null, edits: null, trace: square('#ff0000'), out })
    const got = await zipSet([one('a'), one('b', true), one('c')], options('print'))
    expect(got.file?.name).toBe('inlay-2-images.zip')
    expect(Object.keys(unzipSync(new Uint8Array(await got.file!.blob.arrayBuffer())))).toEqual(['a.svg', 'c.svg'])
  })

  it('counts each image’s parts too thin to cut for a cut card, by key, at the thinnest width asked for', async () => {
    checkThin.mockClear()
    checkThin.mockResolvedValueOnce({ parts: 3, spots: [] }).mockResolvedValueOnce({ parts: 0, spots: [] })
    const got = await setZip([image('a.png', square('#ff0000'), { key: 'a' }), image('b.png', square('#00ff00'), { key: 'b' })], options('laser', { thin: 1, exportSize: { width: 40, unit: 'mm' } }))
    expect([...got.thin]).toEqual([['a', 3], ['b', 0]])
    // 40 px across 40 mm: 1 mm is 1 px.
    expect((checkThin.mock.calls[0] as unknown[])[1]).toBeCloseTo(1)
    checkThin.mockClear()
    expect((await setZip([image('a.png', square('#ff0000'), { key: 'a' })], options('print'))).thin.size).toBe(0)
    expect((await setZip([image('a.png', square('#ff0000'), { key: 'a' })], options('laser', { thin: 0 }))).thin.get('a')).toBe(0)
    expect(checkThin).not.toHaveBeenCalled()
  })

  it('still makes a cut file when the thin check can’t run', async () => {
    checkThin.mockRejectedValueOnce(new Error('no worker'))
    const got = await setZip([image('a.png', square('#ff0000'), { key: 'a' })], options('laser'))
    expect(got.count).toBe(1)
    // Not counted, so an earlier count isn't wiped by a check that didn't run.
    expect(got.thin.has('a')).toBe(false)
  })

  it('downloadSet marks thin parts only on images still as they were when the zip started', async () => {
    checkThin.mockResolvedValue({ parts: 2, spots: [] })
    const one = (key: string): SetItem => ({ ...setItem(new File(['x'], `${key}.png`), key), state: 'done', trace: square('#ff0000') })
    const a = one('a')
    const b = one('b')
    let list: SetItem[] = [a, b]
    const notes: (string | null)[] = []
    // b is traced again while the zip is made: its count is of the old trace.
    const setItems = (f: (l: SetItem[]) => SetItem[]) => (list = f(list.map((i) => (i.key === 'b' ? { ...i, gen: i.gen + 1 } : i))))
    await downloadSet([a, b], options('laser'), (n) => notes.push(n), setItems)
    checkThin.mockReset()
    checkThin.mockResolvedValue({ parts: 0, spots: [] })
    expect(list.map((i) => i.thin)).toEqual([2, undefined])
    expect(notes).toEqual([null])
  })

  it('says what couldn’t be made once per reason, with a few names', () => {
    const lost = ['a', 'b', 'c', 'd', 'e'].map((name) => ({ name, message: 'Nothing to draw.' }))
    expect(failedNote([...lost, { name: 'f', message: 'Too big.' }])).toBe('6 files couldn’t be made: Nothing to draw. (a, b, c and 2 more); Too big. (f)')
    expect(failedNote([])).toBeNull()
  })
})
