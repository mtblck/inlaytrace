/** The first step: the image with its Clean up changes (#199) made. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { pixelOps, type CleanupOp } from '../../lib/cleanup'
import type { Source } from '../../lib/image'

/** `onError` hears why the changes couldn't be made; the original is traced instead. */
export function useCleaned(source: Source | null, ops: CleanupOp[], onError: (message: string) => void) {
  const failed = useRef(onError)
  failed.current = onError
  // Mask strokes (#204) change no pixels, so they're left out of the cleaned image's key: painting the mask doesn't run background removal again.
  const pixels = useMemo(() => pixelOps(ops), [ops])
  const pixelJson = useMemo(() => JSON.stringify(pixels), [pixels])
  const cleanKey = source && !source.svg && pixels.length ? `${source.url}|${pixelJson}` : null
  const [cleaned, setCleaned] = useState<{ key: string; source: Source } | null>(null)
  useEffect(() => {
    const drop = (prev: { source: Source } | null) => {
      if (prev && prev.source !== source) {
        URL.revokeObjectURL(prev.source.url)
        prev.source.bitmap.close()
      }
    }
    // Nothing to clean (none, or another image): let the last cleaned image go.
    if (!cleanKey || !source) return void setCleaned((prev) => (drop(prev), null))
    let live = true
    void import('../../lib/cleanupRun')
      .then((m) => m.cleanedSource(source, pixels))
      .then((s) => {
        if (!live) return void (URL.revokeObjectURL(s.url), s.bitmap.close())
        setCleaned((prev) => (drop(prev), { key: cleanKey, source: s }))
      })
      .catch((error) => {
        if (!live) return
        // Trace the original rather than nothing, and say why.
        failed.current(`Clean-up couldn’t be applied (${error instanceof Error ? error.message : String(error)}), so the original is traced.`)
        setCleaned((prev) => (drop(prev), { key: cleanKey, source }))
      })
    return () => {
      live = false
    }
    // The key names the source and the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanKey, source])
  /** The image the rest of the pipeline sees: the cleaned one once it's ready, or the original when there's nothing to clean. */
  const base = !source ? null : cleanKey ? (cleaned?.key === cleanKey ? cleaned.source : null) : source
  return { base, pixelJson }
}
