import { strFromU8, unzipSync } from 'fflate'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { optimize } from 'svgo/browser'
import { SVGO } from '../engine/svgo'
import { setOptimizer } from './save'
import { fromImage, setZip, type SetImage, type SetOptions } from './setFiles'
import { CUT_DEFAULTS, ENGRAVE_DEFAULTS, PRINT_DEFAULTS, SHADE_DEFAULTS, STENCIL_DEFAULTS, WRAP_DEFAULTS } from '../make/options'
import { NO_INKS } from './doc'

// The export worker's files, made here.
vi.mock('./exportsClient', async () => ({ offThread: async () => await import('./exports') }))
beforeAll(() => setOptimizer(async (svg) => optimize(svg, SVGO).data))

const square = (fill: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" viewBox="0 0 40 20"><path fill="#ffffff" d="M0 0H40V20H0Z"/><path fill="${fill}" d="M5 5H15V15H5Z"/><path fill="#0000ff" d="M25 5H35V15H25Z"/></svg>`
const image = (name: string, trace: string | null, extra: Partial<SetImage> = {}): SetImage => ({ name, file: new File(['x'], name, { type: 'image/png' }), settings: null, edits: null, trace, ...extra })
const options = (card: SetOptions['card'], more: Partial<SetOptions> = {}): SetOptions => ({ card, exportSize: null, sticker: null, engrave: ENGRAVE_DEFAULTS, shade: SHADE_DEFAULTS, wrap: WRAP_DEFAULTS, print: PRINT_DEFAULTS, stencil: STENCIL_DEFAULTS, kerf: CUT_DEFAULTS.kerf, ...more })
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

  it('Engrave and Plotter shading work from the images, not their traces', () => {
    expect(fromImage('engrave')).toBe(true)
    expect(fromImage('shading')).toBe(true)
    expect(fromImage('laser')).toBe(false)
  })
})
