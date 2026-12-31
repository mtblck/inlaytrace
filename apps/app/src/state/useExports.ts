/** The Export panel's and dialog's actions: make the file (lib/exportSvg.ts, lib/exports.ts), save it, and say why when one can't be made. */
import { useEffect, useState } from 'react'
import { ExportError, svgFile, svgText, type Drawing, type DxfCurves, type ExportedFile } from '../lib/exportSvg'
import { save } from '../lib/save'
import type { SwatchFormat } from '../lib/swatches'
import { track } from '../lib/track'
import { offThread, type OffThread } from '../lib/exportsClient'

/** PNG, which draws on a canvas, fetched once there is a drawing; the other formats are made in a worker. */
const formats = () => import('../lib/exports')

/** `drawing` is null until there is one; the buttons are disabled meanwhile, so each action has one. `kerf` (mm) is the Laser cut card's, for every laser cut file. */
export function useExports(drawing: Drawing | null, kerf = 0) {
  const [copied, setCopied] = useState(false)
  const [pngError, setPngError] = useState<string | null>(null)
  const [objectsError, setObjectsError] = useState<string | null>(null)
  const [layersError, setLayersError] = useState<string | null>(null)
  const [copyError, setCopyError] = useState<string | null>(null)
  /** PDF, EPS, DXF, the laser cut file or the swatches couldn't be made: most often their code didn't load. */
  const [fileError, setFileError] = useState<string | null>(null)

  const drawn = !!drawing
  useEffect(() => {
    if (!drawn) return
    // Fetched ahead, so a click still works if the connection drops; tried again at a click.
    void formats().catch(() => {})
    void offThread().catch(() => {})
  }, [drawn])

  /** Save an export of the whole page, counting it as a sticker too when it is one. */
  const savePage = ({ blob, name }: ExportedFile) => {
    if (drawing?.sticker) track('sticker')
    save(blob, name)
  }
  /** A format made in the export worker (lib/exportsClient.ts), so a big drawing doesn't freeze the page: made and saved, or said why not, never a click that does nothing. */
  const fetched = async (make: (f: OffThread) => Promise<ExportedFile>, done: (file: ExportedFile) => void = savePage) => {
    setFileError(null)
    let f: OffThread
    try {
      f = await offThread()
    } catch {
      return setFileError('Couldn’t make that file: its part of the app didn’t load. Check the connection and try again.')
    }
    try {
      done(await make(f))
    } catch (error) {
      setFileError(error instanceof ExportError ? error.message : `Couldn’t make that file: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  /** `make` a file and hand it on; one that can't be made is said beside its button. */
  const orSay = async (setError: (message: string | null) => void, make: () => Promise<ExportedFile>, done: (file: ExportedFile) => void) => {
    setError(null)
    try {
      done(await make())
    } catch (error) {
      if (!(error instanceof ExportError)) throw error
      setError(error.message)
    }
  }

  return {
    copied,
    copyError,
    layersError,
    pngError,
    objectsError,
    svg: async () => drawing && orSay(setCopyError, () => svgFile(drawing), savePage),
    png: async (scale: number, dpi: number) => drawing && orSay(setPngError, async () => (await formats()).pngFile(drawing, scale, dpi), savePage),
    fileError,
    pdf: async () => drawing && fetched((f) => f.pdfFile(drawing)),
    eps: async () => drawing && fetched((f) => f.epsFile(drawing)),
    dxf: async (curves?: DxfCurves) => drawing && fetched((f) => f.dxfFile(drawing, curves)),
    cut: async (format: 'svg' | 'dxf', curves?: DxfCurves) => drawing && fetched((f) => f.cutFile(drawing, format, curves, kerf)),
    swatches: async (format: SwatchFormat) => drawing && fetched((f) => f.swatchesFile(drawing, format), ({ blob, name }) => save(blob, name)),
    layers: async () => {
      if (!drawing) return
      setLayersError(null)
      try {
        const { blob, name } = await (await offThread()).layersZip(drawing)
        save(blob, name)
      } catch (error) {
        // Nothing here is the person's to fix but a retry: the part didn't load, or a layer couldn't be optimized.
        setLayersError(error instanceof ExportError ? error.message : 'Couldn’t make the layers zip. Try again.')
      }
    },
    objects: async () => drawing && orSay(setObjectsError, async () => (await offThread()).objectsZip(drawing), ({ blob, name }) => save(blob, name)),
    copy: async () => {
      if (!drawing) return
      setCopyError(null)
      let text: string
      try {
        text = await svgText(drawing)
      } catch (error) {
        if (!(error instanceof ExportError)) throw error
        setCopyError(error.message)
        return
      }
      try {
        await navigator.clipboard.writeText(text)
      } catch {
        // Refused (no permission, or the page lost focus): the file is still a click away.
        setCopyError('Couldn’t copy: this browser blocked the clipboard. Download the SVG instead.')
        return
      }
      track('copied')
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    },
  }
}
