/** A sticker's backing behind the drawing, worked out in the worker after the trace and each edit. */
import { useEffect, useMemo, useState } from 'react'
import type { StickerOptions } from 'inlaytrace'
import type { TraceClient } from '../../engine/client'
import { visiblePaths, type Doc, type InkEdits } from '../../lib/doc'
import { useFlatDoc } from '../../lib/flat'
import { sideOf, stickerOptions, withoutBackground, type StickerSettings, type StickerShapes } from '../../lib/sticker'
import type { ExportSize } from '../../lib/exportSize'

type ShownPath = ReturnType<typeof visiblePaths>[number]

/** `traced` is the trace the drawing started from: a backing made for another one is never shown. */
export function useSticker(client: TraceClient, doc: Doc | null, traced: Doc | null, drawn: ShownPath[], inks: InkEdits, settings: StickerSettings | null, size: ExportSize) {
  const on = settings != null
  // Round what shows: shapes cropped to their clip masks.
  const { flat, pending } = useFlatDoc(on ? doc : null)
  const shown = useMemo(() => (flat && flat !== doc ? visiblePaths(flat, inks) : drawn), [flat, doc, drawn, inks])
  /** With a sticker on, the shapes as drawn less the drawing's background, which the backing takes the place of. */
  const art = useMemo(() => (on && doc ? withoutBackground(shown, doc.width, doc.height) : shown), [on, doc, shown])
  const side = useMemo(() => (on ? sideOf(art) : 0), [on, art])
  const opts = useMemo(
    () => (settings && doc && side > 0 ? stickerOptions(settings, side, doc.width, size) : null),
    [settings, doc, side, size], // eslint-disable-line react-hooks/exhaustive-deps
  )
  /** The backing as worked out, with what it was worked out from: the trace, the shapes as drawn and the options. */
  const [made, setMade] = useState<{ for: Doc; shown: ShownPath[]; opts: StickerOptions; shapes: StickerShapes | null; error?: string } | null>(null)
  useEffect(() => {
    if (!opts || !doc || !traced || pending) return
    let live = true
    const timer = setTimeout(async () => {
      // The art, its background left out here (as drawn on the canvas and exported), not again in the worker.
      const res = await client.sticker(doc.width, doc.height, art, { ...opts, background: false })
      if (!live || !res) return
      const from = { for: traced, shown, opts }
      if (res.type === 'sticker') setMade({ ...from, shapes: { backing: res.backing, fill: res.fill, cut: res.cut, box: res.box } })
      // Failed: say so, rather than wait for a backing that won't come.
      else if (res.type === 'error') setMade({ ...from, shapes: null, error: res.message })
    }, 60)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [client, doc, traced, shown, art, opts, pending])
  // The last backing worked out for this trace, while a newer one is on its way; none for another image's.
  const current = opts && made?.for === traced && made.shapes?.backing ? made.shapes : null
  // The cut line's color and name aren't the worker's business: they go on here, so changing one draws at once.
  const cutColor = settings?.cutColor
  const cutContour = settings?.cutContour
  const sticker = useMemo(() => (current ? { ...current, cutColor, cutContour } : null), [current, cutColor, cutContour])
  /** A newer backing is on its way: exports wait for it, so they never save the one before a change. */
  const busy = !!opts && (pending || !(made?.for === traced && made.shown === shown && made.opts === opts))
  const error = opts && !busy ? (made?.error ?? null) : null
  // A new shape shows at once, whole until it's cropped.
  const artNow = useMemo(() => (pending && doc ? withoutBackground(drawn, doc.width, doc.height) : art), [pending, doc, drawn, art])
  return { sticker, art: artNow, side, busy, error }
}
