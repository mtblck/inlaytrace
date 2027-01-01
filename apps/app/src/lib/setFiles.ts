/**
 * The Make card's file for every image of a set (ADR 0019), in one zip: each
 * image's drawing as the card makes it, with the card's options. An image's
 * drawing is its trace with its edits; Engrave and Plotter shading work from
 * the image itself. A file that makes a zip of its own (layers) is a folder
 * in the set's zip. Loads when the set's Download is clicked.
 */
import { unzipSync, zipSync } from 'fflate'
import { buildSvg, docFromTrace, docOf, NO_INKS, visiblePaths, type Doc, type Edits } from './doc'
import { parseTrace, type Trace } from './svg'
import { loadSource } from './image'
import { svgFile, type Drawing, type ExportedFile } from './exportSvg'
import { offThread } from './exportsClient'
import { sideOf, stickerOptions, withoutBackground, type StickerSettings } from './sticker'
import type { ExportSize } from './exportSize'
import { TraceClient } from '../engine/client'
import type { MakeCardId } from '../make/cards'
import { tracesTiled, type EngraveOptions, type PrintOptions, type ShadeOptions, type StencilOptions, type WrapOptions } from '../make/options'
import type { Settings } from '../engine/presets'

/** One image of the set, as the zip needs it. `drawing` is the one on screen, as it is. */
export type SetImage = { name: string; file: File; settings: Settings | null; edits: Edits | null; trace: Trace | string | null; drawing?: Drawing }

export type SetOptions = {
  card: MakeCardId
  /** The export width and unit, or null for each drawing's own size. */
  exportSize: { width: number; unit: ExportSize['unit'] } | null
  sticker: StickerSettings | null
  engrave: EngraveOptions
  shade: ShadeOptions
  wrap: WrapOptions
  print: PrintOptions
  stencil: StencilOptions
  kerf: number
}

/** The cards that work from the image, not the trace: every image of the set has a file, traced or not. */
export const fromImage = (card: MakeCardId) => card === 'engrave' || card === 'shading'

const baseName = (name: string, i: number) => name.replace(/\.[^.]+$/, '') || `image-${i + 1}`

/** An image's drawing as the card needs it: its trace with its edits, at the export size, with its sticker worked out when the card is Sticker. */
async function drawingOf(im: SetImage, o: SetOptions, client: () => TraceClient): Promise<Drawing> {
  if (im.drawing) return im.drawing
  if (!im.trace) throw new Error('It isn’t traced yet.')
  const traced = docFromTrace(typeof im.trace === 'string' ? parseTrace(im.trace) : im.trace)
  const doc: Doc = im.edits ? docOf(im.edits, traced) : traced
  const inks = im.edits?.inks ?? NO_INKS
  const background = im.edits?.background ?? null
  const size: ExportSize = o.exportSize ? { ...o.exportSize, height: (o.exportSize.width * doc.height) / doc.width } : { width: doc.width, height: doc.height, unit: 'px' }
  let sticker = null
  if (o.card === 'sticker' && o.sticker) {
    const art = withoutBackground(visiblePaths(doc, inks), doc.width, doc.height)
    const side = sideOf(art)
    if (side > 0) {
      const res = await client().sticker(doc.width, doc.height, art, { ...stickerOptions(o.sticker, side, doc.width, size), background: false })
      if (res?.type === 'error') throw new Error(res.message)
      if (res?.type === 'sticker') sticker = { backing: res.backing, fill: res.fill, cut: res.cut, box: res.box, cutColor: o.sticker.cutColor, cutContour: o.sticker.cutContour }
    }
  }
  return { name: im.name, doc, edits: { inks, background }, sticker, size, svg: buildSvg(doc, inks, undefined, background, sticker), optimized: null }
}

/** The card's file for one image. */
async function fileOf(im: SetImage, o: SetOptions, client: () => TraceClient): Promise<ExportedFile> {
  if (fromImage(o.card)) {
    const source = await loadSource(im.file, im.file.name)
    try {
      if (o.card === 'engrave') return await (await import('../make/engrave')).engraveFile(source.bitmap, o.engrave, im.name)
      return await (await import('../make/shade')).shadeFile(source.bitmap, o.shade, im.name)
    } finally {
      source.bitmap.close()
      URL.revokeObjectURL(source.url)
    }
  }
  const d = await drawingOf(im, o, client)
  switch (o.card) {
    case 'cricut':
    case 'screen-print':
      return (await offThread()).layersZip(d)
    case 'laser':
      return (await offThread()).cutFile(d, 'svg', 'arcs', o.kerf)
    case 'plotter':
      return (await offThread()).dxfFile(d)
    case 'tumbler': {
      const { wrapSvg } = await import('../make/tumbler')
      return { blob: new Blob([wrapSvg(d.doc, d.edits.inks, o.wrap)], { type: 'image/svg+xml' }), name: `${d.name}-wrap.svg` }
    }
    case 'stencil': {
      const { nothingToCut, stencilFor, stencilSvg } = await import('../make/stencilRun')
      const tiled = tracesTiled(!im.edits?.doc, im.settings ?? { preset: '', shapes: '' })
      const st = await stencilFor(d.doc, d.edits.inks, d.size, o.stencil, tiled)
      if (!st.cut.length) throw new Error(nothingToCut(st, o.stencil.cut))
      return { blob: new Blob([stencilSvg(st, d.doc.width, d.size)], { type: 'image/svg+xml' }), name: `${d.name}-stencil.svg` }
    }
    case 'print3d':
      return (await import('../make/print3d/file')).printFile(d.doc, d.edits.inks, o.print, d.name)
    default:
      return svgFile(d)
  }
}

/** A blob's bytes (FileReader where Blob has no arrayBuffer: jsdom's). */
const bytesOf = (blob: Blob) =>
  typeof blob.arrayBuffer === 'function'
    ? blob.arrayBuffer().then((b) => new Uint8Array(b))
    : new Promise<Uint8Array>((res, rej) => {
        const r = new FileReader()
        r.onload = () => res(new Uint8Array(r.result as ArrayBuffer))
        r.onerror = () => rej(r.error)
        r.readAsArrayBuffer(blob)
      })

/** `name`, or name-2, name-3… where it is taken. */
function unique(name: string, used: Set<string>) {
  const dot = name.lastIndexOf('.')
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  let out = name
  for (let k = 2; used.has(out); k++) out = `${stem}-${k}${ext}`
  used.add(out)
  return out
}

/**
 * The card's file for each image, in one zip, in the set's order. Images
 * whose file couldn't be made are left out and named in `failed`, with why.
 */
export async function setZip(images: SetImage[], o: SetOptions): Promise<{ zip: Uint8Array; count: number; failed: { name: string; message: string }[] }> {
  const held: { worker?: TraceClient } = {}
  // Only the Sticker card needs the worker, for each image's backing.
  const client = () => (held.worker ??= new TraceClient())
  const out: Record<string, Uint8Array> = {}
  const used = new Set<string>()
  const failed: { name: string; message: string }[] = []
  let count = 0
  try {
    for (const [i, im] of images.entries()) {
      const one = { ...im, name: baseName(im.name, i) }
      try {
        const f = await fileOf(one, o, client)
        const bytes = await bytesOf(f.blob)
        if (f.name.endsWith('.zip')) {
          // A zip of its own (layers) is a folder, named after the image.
          const folder = unique(one.name, used)
          for (const [n, b] of Object.entries(unzipSync(bytes))) out[`${folder}/${n}`] = b
        } else out[unique(f.name, used)] = bytes
        count++
      } catch (e) {
        failed.push({ name: one.name, message: e instanceof Error ? e.message : String(e) })
      }
    }
  } finally {
    held.worker?.dispose()
  }
  return { zip: zipSync(out, { level: 6 }), count, failed }
}


/**
 * The set's Download: the card's file for each image that has one to make
 * (a trace, or for Engrave and Plotter shading the image itself), zipped, and
 * a line naming any that couldn't be made.
 */
export async function zipSet(items: (Pick<SetImage, 'file' | 'settings' | 'edits' | 'drawing'> & { title: string | null; trace?: Trace | string | null })[], o: SetOptions) {
  const images = items.filter((i) => fromImage(o.card) || i.drawing || i.trace).map((i) => ({ name: i.title ?? i.file.name, file: i.file, settings: i.settings, edits: i.edits, trace: i.trace ?? null, drawing: i.drawing }))
  const { zip, count, failed } = await setZip(images, o)
  const note = failed.length ? `${failed.length === 1 ? 'One file' : `${failed.length} files`} couldn’t be made: ${failed.map((l) => `${l.name} (${l.message})`).join('; ')}` : null
  const file = count ? { blob: new Blob([zip as BlobPart], { type: 'application/zip' }), name: `inlay-${count}-${o.card === 'print' ? 'images' : o.card}.zip` } : null
  return { file, note }
}
