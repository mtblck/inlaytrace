/** The Export panel's and dialog's actions: make the file (lib/exports.ts), save it, and say why when one can't be made. */
import { useState } from 'react'
import { cutFile, dxfFile, epsFile, ExportError, layersZip, objectsZip, pdfFile, pngFile, svgFile, svgText, swatchesFile, type Drawing, type DxfCurves, type ExportedFile } from '../lib/exports'
import { save } from '../lib/save'
import type { SwatchFormat } from '../lib/swatches'
import { track } from '../lib/track'

/** `drawing` is null until there is one; the buttons are disabled meanwhile, so each action has one. */
export function useExports(drawing: Drawing | null) {
  const [copied, setCopied] = useState(false)
  const [pngError, setPngError] = useState<string | null>(null)
  const [objectsError, setObjectsError] = useState<string | null>(null)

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
    pngError,
    objectsError,
    svg: async () => drawing && savePage(await svgFile(drawing)),
    png: async (scale: number, dpi: number) => drawing && orSay(setPngError, () => pngFile(drawing, scale, dpi), savePage),
    pdf: () => drawing && savePage(pdfFile(drawing)),
    eps: () => drawing && savePage(epsFile(drawing)),
    dxf: (curves?: DxfCurves) => drawing && savePage(dxfFile(drawing, curves)),
    cut: (format: 'svg' | 'dxf', curves?: DxfCurves) => drawing && savePage(cutFile(drawing, format, curves)),
    swatches: (format: SwatchFormat) => {
      if (!drawing) return
      const { blob, name } = swatchesFile(drawing, format)
      save(blob, name)
    },
    layers: async () => {
      if (!drawing) return
      const { blob, name } = await layersZip(drawing)
      save(blob, name)
    },
    objects: async () => drawing && orSay(setObjectsError, () => objectsZip(drawing), ({ blob, name }) => save(blob, name)),
    copy: async () => {
      if (!drawing) return
      await navigator.clipboard.writeText(await svgText(drawing))
      track('copied')
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    },
  }
}
