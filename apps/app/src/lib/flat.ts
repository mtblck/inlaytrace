/** The drawing as its files have it: its clip masks worked in (maskFlat.ts, loaded when there is one). */
import { useEffect, useState } from 'react'
import { buildSvg, type Doc } from './doc'
import type { Drawing } from './exportSvg'
import { hasMask } from './mask'
import { ExportError } from './save'

/** `lines`: keep cropped lines as lines, for files that draw them with no width. */
export async function flatDoc(doc: Doc, lines = false): Promise<Doc> {
  if (!hasMask(doc)) return doc
  try {
    return await (await import('./maskFlat')).flatten(doc, lines)
  } catch {
    throw new ExportError('Couldn’t crop the shapes to their clip mask: that part of the app didn’t load. Check the connection and try again, or release the mask.')
  }
}

export async function flatDrawing(d: Drawing, lines = false): Promise<Drawing> {
  const doc = await flatDoc(d.doc, lines)
  return doc === d.doc ? d : { ...d, doc, svg: buildSvg(doc, d.edits.inks, undefined, d.edits.background, d.sticker), optimized: null }
}

/** For a preview: the same, a moment behind while it's worked out (`pending`). */
export function useFlatDoc<D extends Doc | null>(doc: D, lines = false): { flat: D; pending: boolean } {
  const masked = !!doc && hasMask(doc)
  const [made, setMade] = useState<{ of: Doc; flat: Doc } | null>(null)
  useEffect(() => {
    if (!masked || !doc) return
    let live = true
    // A nudge held down is one change, not one each.
    const timer = setTimeout(async () => {
      const flat = await flatDoc(doc, lines).catch(() => doc) // the download says why
      if (live) setMade({ of: doc, flat })
    }, 80)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [doc, masked, lines])
  if (!masked) return { flat: doc, pending: false }
  const last = made && made.of.width === doc?.width && made.of.height === doc.height ? made.flat : doc
  return { flat: last as D, pending: made?.of !== doc }
}
