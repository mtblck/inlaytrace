import { strFromU8, unzipSync } from 'fflate'
import { beforeAll, describe, expect, it } from 'vitest'
import { optimize } from 'svgo/browser'
import { SVGO } from '../engine/svgo'
import { optimizeSvg, setOptimizer } from './save'
import { NO_INKS, type Doc, type DocPath } from './doc'
import { cutFile, dxfFile, epsFile, layersZip, objectsZip, pdfFile, pngFile, swatchesFile } from './exports'
import { ExportError, pageOf, svgFile, type Drawing } from './exportSvg'

// The trace worker's SVGO, run here.
beforeAll(() => setOptimizer(async (svg) => optimize(svg, SVGO).data))

const rect = (id: string, x: number, y: number, w: number, h: number, fill: string): DocPath => ({ id, fill, d: `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z` })

/** Two icons on a white sheet, exported at twice the drawing's size. */
const doc: Doc = { width: 100, height: 50, paths: [rect('bg', 0, 0, 100, 50, '#ffffff'), rect('a', 10, 10, 20, 30, '#ff0000'), rect('b', 60, 10, 30, 30, '#0000ff')] }
const drawing: Drawing = {
  name: 'badge',
  doc,
  edits: { inks: NO_INKS, background: null },
  sticker: null,
  size: { width: 200, height: 100, unit: 'px' },
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><!-- drawn --><path fill="#ff0000" d="M10 10h20v30H10z"/></svg>',
  optimized: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><path fill="red" d="M10 10h20v30H10z"/></svg>',
}
/** jsdom's Blob has no arrayBuffer or text. */
const bytes = (blob: Blob) => new Promise<Uint8Array>((res) => { const r = new FileReader(); r.onload = () => res(new Uint8Array(r.result as ArrayBuffer)); r.readAsArrayBuffer(blob) })
const text = async (blob: Blob) => strFromU8(await bytes(blob))
const unzip = async (blob: Blob) => Object.fromEntries(Object.entries(unzipSync(await bytes(blob))).map(([name, data]) => [name, strFromU8(data)]))

describe('exports', () => {
  it('saves the optimized SVG at the export size', async () => {
    const { blob, name } = await svgFile(drawing)
    expect(name).toBe('badge.svg')
    const svg = await text(blob)
    expect(svg).toContain('width="200"')
    expect(svg).toContain('height="100"')
    expect(svg).toContain('fill="red"')
  })

  it('asks again for an optimize cut short, and says so when it can\'t be done', async () => {
    let calls = 0
    setOptimizer(async (svg) => (++calls === 1 ? null : optimize(svg, SVGO).data))
    expect(await optimizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><!-- drawn --><path d="M0 0h1v1z"/></svg>')).not.toContain('drawn')
    expect(calls).toBe(2)
    setOptimizer(async () => null)
    await expect(optimizeSvg('<svg/>')).rejects.toThrow(ExportError)
    setOptimizer(async (svg) => optimize(svg, SVGO).data)
  })

  it('runs two exports one after the other, as the worker keeps one waiting export', async () => {
    // Like the worker's export channel: a new request pushes out the one still waiting (it gets null).
    let waiting: ((v: string | null) => void) | null = null
    setOptimizer(
      (svg) =>
        new Promise((resolve) => {
          waiting?.(null)
          waiting = resolve
          setTimeout(() => {
            if (waiting === resolve) waiting = null
            resolve(optimize(svg, SVGO).data)
          }, 5)
        }),
    )
    const [a, b] = await Promise.all([optimizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1v1z"/></svg>'), optimizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h2v2z"/></svg>')])
    expect(a).toContain('h1v1')
    expect(b).toContain('h2v2')
    setOptimizer(async (svg) => optimize(svg, SVGO).data)
  })

  it('optimizes the SVG in the worker when the preview has not finished', async () => {
    const svg = await text((await svgFile({ ...drawing, optimized: null })).blob)
    expect(svg).toContain('d="M10 10h20v30H10z"')
    expect(svg).not.toContain('drawn')
  })

  it("exports a sticker's whole page, not just the drawing", () => {
    const sticker = { backing: 'M-10 -5h120v60h-120z', fill: '#ffffff', cut: null, box: { x: -10, y: -5, width: 120, height: 60 } }
    expect(pageOf(drawing)).toEqual({ width: 200, height: 100, unit: 'px' })
    expect(pageOf({ ...drawing, sticker })).toEqual({ width: 240, height: 120, unit: 'px' })
  })

  it('writes each vector format under its own name and type', async () => {
    expect((await text(pdfFile(drawing).blob)).startsWith('%PDF-')).toBe(true)
    expect((await text(epsFile(drawing).blob)).startsWith('%!PS-Adobe')).toBe(true)
    expect(await text(dxfFile(drawing).blob)).toContain('SECTION')
    expect(await text(cutFile(drawing, 'svg').blob)).toContain('<svg')
    expect([pdfFile(drawing), epsFile(drawing), dxfFile(drawing, 'lines'), cutFile(drawing, 'svg'), cutFile(drawing, 'dxf')].map((f) => f.name)).toEqual(['badge.pdf', 'badge.eps', 'badge.dxf', 'badge-cut.svg', 'badge-cut.dxf'])
  })

  it('leaves removed colors out of the swatches', async () => {
    const file = swatchesFile({ ...drawing, edits: { inks: { ...NO_INKS, removed: ['#0000ff'] }, background: null } }, 'gpl')
    expect(file.name).toBe('badge-swatches.gpl')
    const gpl = await text(file.blob)
    expect(gpl).toMatch(/255\s+0\s+0/)
    expect(gpl).not.toMatch(/\b0\s+0\s+255/)
  })

  it('zips one SVG per ink, and the whole drawing', async () => {
    const { blob, name } = await layersZip(drawing)
    const files = await unzip(blob)
    expect(name).toBe('badge-layers.zip')
    expect(Object.keys(files)).toHaveLength(4)
    expect(files['badge-all.svg']).toContain('width="200"')
  })

  it("zips one SVG per object, cropped to it at the export's scale", async () => {
    const files = Object.values(await unzip((await objectsZip(drawing)).blob))
    expect(files).toHaveLength(2)
    expect(files[0]).toContain('width="40"')
    expect(files[0]).toContain('height="60"')
  })

  it('says why when there is no object to export, or the PNG would be too large', async () => {
    await expect(objectsZip({ ...drawing, doc: { ...doc, paths: [doc.paths[0]] } })).rejects.toThrow('Nothing to export')
    await expect(pngFile(drawing, 40, 300)).rejects.toThrow(ExportError)
    await expect(pngFile(drawing, 40, 300)).rejects.toThrow('8000 × 4000 is larger than browsers can draw')
  })
})

describe('the laser cut file with a kerf', () => {
  it('takes the kerf in mm at the export size: each piece grows by half of it, in the SVG and the DXF', async () => {
    // 100 drawing px exported 100 mm wide: 1 px a mm, so a 0.4 mm kerf grows the red piece's 10..30 to 9.8..30.2.
    const mm: Drawing = { ...drawing, size: { width: 100, height: 50, unit: 'mm' } }
    const svg = await text(cutFile(mm, 'svg', 'arcs', 0.4).blob)
    expect(svg).toContain('M9.8 9.8L30.2 9.8L30.2 40.2L9.8 40.2Z')
    // The sheet's own rectangle stays out, as with no kerf.
    expect(svg).not.toMatch(/M-0\.2 -0\.2/)
    const dxf = await text(cutFile(mm, 'dxf', 'lines', 0.4).blob)
    expect(dxf).toMatch(/\n9\.8\r?\n/)
    expect(dxf).toMatch(/\n30\.2\r?\n/)
  })
})
