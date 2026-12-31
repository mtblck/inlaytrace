// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jobMessage, useMakeJobs } from './useMakeJobs'
import { WRAP_DEFAULTS } from '../make/options'
import { NO_INKS, type Doc } from '../lib/doc'
import type { Source } from '../lib/image'
import { save } from '../lib/save'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../lib/save', () => ({ save: vi.fn() }))
// The engraving waits until a test lets it finish, as a big one holds the page.
let finish: () => void = () => {}
vi.mock('../make/engrave', () => ({ engraveFile: () => new Promise((done) => (finish = () => done({ blob: new Blob(['x']), name: 'photo-engrave.png' }))) }))

const photo = { name: 'photo', url: 'blob:p', originalWidth: 10, originalHeight: 10, bitmap: {} as ImageBitmap } as unknown as Source
const svgSource = { name: 'logo', url: 'blob:x', originalWidth: 10, originalHeight: 10, bitmap: {} as ImageBitmap, svg: {} } as unknown as Source
const doc: Doc = { width: 100, height: 50, paths: [{ id: 'a', d: 'M10 10L90 10L90 40L10 40Z', fill: '#000000' }] }

let jobs: ReturnType<typeof useMakeJobs>
function Harness({ source }: { source: Source | null }) {
  jobs = useMakeJobs(source, { doc, inks: NO_INKS, name: 'logo', size: { width: 100, height: 50, unit: 'mm' } })
  return null
}
let root: Root
beforeEach(() => {
  vi.mocked(save).mockClear()
  root = createRoot(document.createElement('div'))
})
afterEach(() => act(() => root.unmount()))

describe('Make jobs', () => {
  it('says why an opened SVG can’t be engraved, only for that card, and drops it when the options change', async () => {
    await act(() => root.render(<Harness source={svgSource} />))
    await act(() => jobs.files.engraving())
    expect(jobs.errorFor('engrave')).toMatch(/photo or picture/)
    expect(jobs.errorFor('tumbler')).toBeNull()
    expect(save).not.toHaveBeenCalled()
    await act(() => jobs.setEngrave((o) => ({ ...o, contrast: 0.5 })))
    expect(jobs.errorFor('engrave')).toBeNull()
  })

  it('saves the wrap, says what is wrong with sizes that can’t make one, and forgets it for a new image', async () => {
    await act(() => root.render(<Harness source={null} />))
    await act(() => jobs.files.wrap())
    expect(save).toHaveBeenCalledWith(expect.any(Blob), 'logo-wrap.svg')
    await act(() => jobs.setWrap(() => ({ ...WRAP_DEFAULTS, art: 500 })))
    await act(() => jobs.files.wrap())
    expect(jobs.errorFor('tumbler')).toMatch(/taller than the band/)
    expect(jobs.making).toBeNull()
    await act(() => root.render(<Harness source={svgSource} />))
    expect(jobs.errorFor('tumbler')).toBeNull()
  })

  it('saves the 3D print, says what is wrong only for that card, and drops it when the options change', async () => {
    await act(() => root.render(<Harness source={null} />))
    await act(() => jobs.files.model())
    expect(save).toHaveBeenCalledWith(expect.any(Blob), 'logo-relief.3mf')
    await act(() => jobs.setPrint((o) => ({ ...o, width: 5 })))
    await act(() => jobs.files.model())
    expect(jobs.errorFor('print3d')).toMatch(/width from 10/)
    expect(jobs.errorFor('tumbler')).toBeNull()
    expect(jobs.making).toBeNull()
    await act(() => jobs.setPrint((o) => ({ ...o, width: 50 })))
    expect(jobs.errorFor('print3d')).toBeNull()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('makes one file at a time: a second click while one is made does nothing', async () => {
    await act(() => root.render(<Harness source={photo} />))
    let first: Promise<void> = Promise.resolve()
    await act(async () => {
      first = jobs.files.engraving()
      // Clicked twice before React renders again: the second is ignored, and so is a wrap meanwhile.
      void jobs.files.engraving()
      void jobs.files.wrap()
      await new Promise((r) => setTimeout(r, 40))
    })
    expect(jobs.making).toBe('engrave')
    await act(async () => {
      finish()
      await first
    })
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith(expect.any(Blob), 'photo-engrave.png')
    expect(jobs.making).toBeNull()
  })

  it('words a part that didn’t load for people', () => {
    expect(jobMessage(new TypeError('Failed to fetch dynamically imported module: /app/assets/engrave-x.js'))).toMatch(/didn’t load/)
    expect(jobMessage(new Error('Enter how tall the art should be.'))).toBe('Enter how tall the art should be.')
    expect(jobMessage(new Error('prefetch hint ignored'))).toBe('prefetch hint ignored')
  })
})
