/**
 * What the Engrave, Plotter shading, Tumbler wrap, Stencil and 3D print cards (make/cards.ts) keep: their options
 * (and Laser cut's material preview, kerf and thin-part check), their downloads, the one being made, and a download that failed, said at
 * the top of the panel (SidePanel) whichever step is showing. Engrave and Plotter shading work
 * from the opened photo, the wrap and the 3D print from the drawing as it is now. Each card
 * has its own error, dropped when another image opens or its options change.
 */
import { useRef, useState } from 'react'
import { CUT_DEFAULTS, ENGRAVE_DEFAULTS, PRINT_DEFAULTS, SHADE_DEFAULTS, STENCIL_DEFAULTS, WRAP_DEFAULTS, type CutPreview, type CutSettings, type EngraveOptions, type PrintOptions, type ShadeOptions, type StencilOptions, type WrapOptions } from '../make/options'
import type { ExportSize } from '../lib/exportSize'
import { flatDoc } from '../lib/flat'
import type { Doc, InkEdits } from '../lib/doc'
import type { Source } from '../lib/image'
import { save } from '../lib/save'
import type { MakeCardId } from '../make/cards'

export type MakeFiles = { engraving: () => Promise<void>; shading: () => Promise<void>; wrap: () => Promise<void>; stencil: () => Promise<void>; model: () => Promise<void> }
type Job = 'engrave' | 'shading' | 'tumbler' | 'stencil' | 'print3d'
const JOBS: readonly Job[] = ['engrave', 'shading', 'tumbler', 'stencil', 'print3d']
const isJob = (card: MakeCardId): card is Job => (JOBS as readonly string[]).includes(card)

/** A failed download in words: a part of the app that didn't load says so, not "Failed to fetch dynamically imported module". */
export function jobMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/dynamically imported module|importing a module script|Failed to fetch/i.test(message)) return 'Couldn’t make that file: its part of the app didn’t load. Check the connection and try again.'
  return message
}

export function useMakeJobs(source: Source | null, drawing: { doc: Doc; inks: InkEdits; name: string; size: ExportSize; tiled?: boolean } | null) {
  const [engrave, setEngraveNow] = useState<EngraveOptions>(ENGRAVE_DEFAULTS)
  const [shade, setShadeNow] = useState<ShadeOptions>(SHADE_DEFAULTS)
  const [wrap, setWrapNow] = useState<WrapOptions>(WRAP_DEFAULTS)
  const [print, setPrintNow] = useState<PrintOptions>(PRINT_DEFAULTS)
  /** The Laser cut card's material preview. */
  const [cutOn, setCutOn] = useState<CutPreview>('off')
  const [cut, setCut] = useState<CutSettings>(CUT_DEFAULTS)
  const [stencil, setStencilNow] = useState<StencilOptions>(STENCIL_DEFAULTS)
  const [errors, setErrors] = useState<Partial<Record<Job, string>>>({})
  const [making, setMaking] = useState<Job | null>(null)
  // The guard itself, read at the click: state would let two clicks in one frame both through.
  const busy = useRef(false)
  // A new image starts with no errors.
  const [forSource, setForSource] = useState(source)
  if (source !== forSource) {
    setForSource(source)
    setErrors({})
  }
  const name = drawing?.name ?? source?.name ?? 'inlay'

  const attempt = async (job: Job, make: () => Promise<{ blob: Blob; name: string }>) => {
    // One file at a time: a second click while a big engraving is made does nothing.
    if (busy.current) return
    busy.current = true
    setErrors((e) => ({ ...e, [job]: undefined }))
    setMaking(job)
    try {
      // A moment for "Making the file…" to show before the work holds the page.
      await new Promise((r) => setTimeout(r, 30))
      const { blob, name } = await make()
      save(blob, name)
    } catch (error) {
      setErrors((e) => ({ ...e, [job]: jobMessage(error) }))
    } finally {
      busy.current = false
      setMaking(null)
    }
  }

  const files: MakeFiles = {
    engraving: () =>
      attempt('engrave', async () => {
        if (!source || source.svg) throw new Error('Engraving works from a photo or picture: open one, not an SVG.')
        return (await import('../make/engrave')).engraveFile(source.bitmap, engrave, name)
      }),
    shading: () =>
      attempt('shading', async () => {
        if (!source || source.svg) throw new Error('Plotter shading works from a photo or picture: open one, not an SVG.')
        return (await import('../make/shade')).shadeFile(source.bitmap, shade, name)
      }),
    wrap: () =>
      attempt('tumbler', async () => {
        if (!drawing) throw new Error('There’s no drawing to wrap yet.')
        const { wrapSvg } = await import('../make/tumbler')
        return { blob: new Blob([wrapSvg(await flatDoc(drawing.doc), drawing.inks, wrap)], { type: 'image/svg+xml' }), name: `${name}-wrap.svg` }
      }),
    stencil: () =>
      attempt('stencil', async () => {
        if (!drawing) throw new Error('There’s no drawing to cut a stencil from yet.')
        const { nothingToCut, stencilFor, stencilSvg } = await import('../make/stencilRun')
        const st = await stencilFor(drawing.doc, drawing.inks, drawing.size, stencil, !!drawing.tiled)
        if (!st.cut.length) throw new Error(nothingToCut(st, stencil.cut))
        return { blob: new Blob([stencilSvg(st, drawing.doc.width, drawing.size)], { type: 'image/svg+xml' }), name: `${name}-stencil.svg` }
      }),
    model: () =>
      attempt('print3d', async () => {
        if (!drawing) throw new Error('There’s no drawing to print yet.')
        return (await import('../make/print3d/file')).printFile(await flatDoc(drawing.doc), drawing.inks, print, name)
      }),
  }

  /** Changing a card's options drops its error: the next download is a new try. */
  const setEngrave = (next: (was: EngraveOptions) => EngraveOptions) => {
    setEngraveNow(next)
    setErrors((e) => ({ ...e, engrave: undefined }))
  }
  const setShade = (next: (was: ShadeOptions) => ShadeOptions) => {
    setShadeNow(next)
    setErrors((e) => ({ ...e, shading: undefined }))
  }
  const setWrap = (next: (was: WrapOptions) => WrapOptions) => {
    setWrapNow(next)
    setErrors((e) => ({ ...e, tumbler: undefined }))
  }
  const setStencil = (next: (was: StencilOptions) => StencilOptions) => {
    setStencilNow(next)
    setErrors((e) => ({ ...e, stencil: undefined }))
  }

  const setPrint = (next: (was: PrintOptions) => PrintOptions) => {
    setPrintNow(next)
    setErrors((e) => ({ ...e, print3d: undefined }))
  }

  return {
    /** The drawing's shapes don't overlap (make/options tracesTiled): the stencil is quicker to work out. */
    tiled: !!drawing?.tiled,
    engrave, setEngrave, shade, setShade, wrap, setWrap, print, setPrint, cutOn, setCutOn, cut, setCut, stencil, setStencil, files, making,
    errorFor: (card: MakeCardId) => (isJob(card) ? (errors[card] ?? null) : null),
  }
}
