/**
 * "Too thin to cut" (make/thinParts.ts) for the drawing on screen, while a
 * card that cuts (Laser cut, Cricut and Silhouette) is picked: the spots to
 * circle on the canvas and how many parts they are on, worked out in a
 * worker (make/thinWorker.ts) a moment after the drawing or the width last
 * changed. Null while it is off, or not worked out yet; 'failed' if it
 * couldn't run.
 */
import { useEffect, useState } from 'react'
import type { Doc, InkEdits } from '../lib/doc'
import { pxPerMm, type ExportSize } from '../lib/exportSize'
import type { ThinFound } from '../make/thinParts'
import { checkThin as check } from '../make/thinCheck'
import { drawableOf } from '../lib/exportSvg'
import { flatDoc } from '../lib/flat'

export { THIN_CARDS } from '../make/thinCheck'

export function useThinParts(o: { doc: Doc | null; inks: InkEdits; size: ExportSize; mm: number; on: boolean }): ThinFound | 'failed' | null {
  const { doc, inks, size, mm, on } = o
  const [spots, setSpots] = useState<{ for: unknown[]; found: ThinFound | 'failed' } | null>(null)
  const { width, height, unit } = size
  const key = [doc, inks, width, unit, mm]
  const live = on && !!doc && mm > 0
  useEffect(() => {
    if (!live || !doc) return
    let gone = false
    const t = setTimeout(async () => {
      try {
        const found = await check(drawableOf({ doc: await flatDoc(doc, true), edits: { inks, background: null }, sticker: null }), mm * pxPerMm(doc.width, { width, height, unit }))
        if (!gone) setSpots({ for: [doc, inks, width, unit, mm], found })
      } catch {
        // Its code didn't load, or it failed: said in the panel, and the files still download.
        if (!gone) setSpots({ for: [doc, inks, width, unit, mm], found: 'failed' })
      }
    }, 250)
    return () => {
      gone = true
      clearTimeout(t)
    }
  }, [live, doc, inks, width, height, unit, mm])
  if (!live || !spots || spots.for.some((v, i) => v !== key[i])) return null
  return spots.found
}
