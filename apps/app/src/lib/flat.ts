/** The drawing as its files have it: its clip masks worked in (maskFlat.ts, loaded when there is one). */
import { useEffect, useState } from 'react'
import { buildSvg, type Doc } from './doc'
import type { Drawing } from './exportSvg'
import { hasMask } from './mask'

/** `lines`: keep cropped lines as lines, for files that draw them with no width. */
export const flatDoc = async (doc: Doc, lines = false): Promise<Doc> => (hasMask(doc) ? (await import('./maskFlat')).flatten(doc, lines) : doc)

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
    flatDoc(doc, lines)
      .catch(() => doc) // paper.js didn't load: the download says so
      .then((flat) => live && setMade({ of: doc, flat }))
    return () => void (live = false)
  }, [doc, masked, lines])
  if (!masked) return { flat: doc, pending: false }
  return { flat: (made?.flat ?? doc) as D, pending: made?.of !== doc }
}
