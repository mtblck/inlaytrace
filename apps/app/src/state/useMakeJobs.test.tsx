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

const svgSource = { name: 'logo', url: 'blob:x', originalWidth: 10, originalHeight: 10, bitmap: {} as ImageBitmap, svg: {} } as unknown as Source
const doc: Doc = { width: 100, height: 50, paths: [{ id: 'a', d: 'M10 10L90 10L90 40L10 40Z', fill: '#000000' }] }

let jobs: ReturnType<typeof useMakeJobs>
function Harness({ source }: { source: Source | null }) {
  jobs = useMakeJobs(source, { doc, inks: NO_INKS, name: 'logo' })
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

  it('words a part that didn’t load for people', () => {
    expect(jobMessage(new TypeError('Failed to fetch dynamically imported module: /app/assets/engrave-x.js'))).toMatch(/didn’t load/)
    expect(jobMessage(new Error('Enter how tall the art should be.'))).toBe('Enter how tall the art should be.')
  })
})
