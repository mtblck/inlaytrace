/** The Export panel's and dialog's actions: make the file (lib/exportSvg.ts, lib/exports.ts), save it, and say why when one can't be made. */
import { useEffect, useState } from 'react'
import { ExportError, svgFile, svgText, type Drawing, type DxfCurves, type ExportedFile } from '../lib/exportSvg'
import { save } from '../lib/save'
import type { SwatchFormat } from '../lib/swatches'
import { track } from '../lib/track'

/** Every format but SVG, fetched once there is a drawing. */
const formats = () => import('../lib/exports')

/** `drawing` is null until there is one; the buttons are disabled meanwhile, so each action has one. */
export function useExports(drawing: Drawing | null) {
  const [copied, setCopied] = useState(false)
  const [pngError, setPngError] = useState<string | null>(null)
  const [objectsError, setObjectsError] = useState<string | null>(null)
  const [layersError, setLayersError] = useState<string | null>(null)
  const [copyError, setCopyError] = useState<string | null>(null)

  const drawn = !!drawing
  useEffect(() => {
    if (drawn) void formats().catch(() => {}) // tried again at a click
  }, [drawn])

  /** Save an export of the whole page, counting it as a sticker too when it is one. */
  const savePage = ({ blob, name }: ExportedFile) => {
    if (drawing?.sticker) track('sticker')
    save(blob, name)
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
    pdf: async () => drawing && savePage((await formats()).pdfFile(drawing)),
    eps: async () => drawing && savePage((await formats()).epsFile(drawing)),
    dxf: async (curves?: DxfCurves) => drawing && savePage((await formats()).dxfFile(drawing, curves)),
    cut: async (format: 'svg' | 'dxf', curves?: DxfCurves) => drawing && savePage((await formats()).cutFile(drawing, format, curves)),
    swatches: async (format: SwatchFormat) => {
      if (!drawing) return
      const { blob, name } = (await formats()).swatchesFile(drawing, format)
      save(blob, name)
    },
    layers: async () => {
      if (!drawing) return
      setLayersError(null)
      try {
        const { blob, name } = await (await formats()).layersZip(drawing)
        save(blob, name)
      } catch (error) {
        // Nothing here is the person's to fix but a retry: the part didn't load, or a layer couldn't be optimized.
        setLayersError(error instanceof ExportError ? error.message : 'Couldn’t make the layers zip. Try again.')
      }
    },
    objects: async () => drawing && orSay(setObjectsError, async () => (await formats()).objectsZip(drawing), ({ blob, name }) => save(blob, name)),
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
