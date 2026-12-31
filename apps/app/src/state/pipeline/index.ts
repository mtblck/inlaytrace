/**
 * From the opened image to its optimized SVG, one step per file:
 *
 * 1. useCleaned: the Clean up changes made to the image;
 * 2. usePrepared: background removal, upscaling and finding text (the AI worker);
 * 3. useTrace: the trace, and what's measured for the hints, then
 *    useDetail: the area painted with Clean up's Detail brush traced again at 2×,
 *    and useSymmetric: the trace made exactly symmetrical when the image nearly is;
 * 4. useSticker: a backing behind the drawing;
 * 5. useOptimized: the drawing as it's exported.
 *
 * `usePipeline` runs the first three, which need only the image and the
 * settings. The last two work on the drawing with its edits, so the app calls
 * them once it has that. Each step gives null until it's ready, and a newer
 * image or setting drops whatever the older one was still doing.
 */
import { useEffect, useMemo } from 'react'
import { TraceClient } from '../../engine/client'
import { PrepClient } from '../../engine/prepClient'
import type { Settings } from '../../engine/presets'
import { pixelOps, type CleanupOp } from '../../lib/cleanup'
import { setOptimizer } from '../../lib/save'
import type { Source } from '../../lib/image'
import { useCleaned } from './useCleaned'
import { usePrepared } from './usePrepared'
import { useDetail } from './useDetail'
import { useSymmetric } from './useSymmetric'
import { useTrace, type TraceEvents } from './useTrace'

export { useOptimized } from './useOptimized'
export { useSticker } from './useSticker'

/**
 * `tracedOps` is the Clean up list to trace and `ops` the list as edited: they
 * differ while Clean up is open, which holds the trace still.
 */
/** `hold`: the trace is edited, so an upscaled image's trace waits to be asked for (usePrepared). `detached`: its shapes are, so a symmetry found isn't applied (useSymmetric). */
export function usePipeline(source: Source | null, tracedOps: CleanupOp[], ops: CleanupOp[], settings: Settings, { onError, hold = false, detached = false, ...events }: TraceEvents & { onError: (message: string) => void; hold?: boolean; detached?: boolean }) {
  const client = useMemo(() => new TraceClient(), [])
  useEffect(() => () => client.dispose(), [client])
  // Exports optimize in this worker too (lib/save.ts), on a channel the preview doesn't supersede.
  useEffect(() => {
    setOptimizer(async (svg) => {
      const r = await client.optimize(svg, 'export')
      return r?.type === 'optimized' ? r.svg : null
    })
    return () => setOptimizer(null)
  }, [client])
  const prepClient = useMemo(() => new PrepClient(), [])
  useEffect(() => () => prepClient.stop(), [prepClient])

  const { base, pixelJson } = useCleaned(source, tracedOps, onError)
  // Written out once per list, not per render: strokes make it long.
  const tracedJson = useMemo(() => JSON.stringify(tracedOps), [tracedOps])
  const opsJson = useMemo(() => JSON.stringify(ops), [ops])
  const opsPixelJson = useMemo(() => JSON.stringify(pixelOps(ops)), [ops])
  const pixelsStale = opsPixelJson !== pixelJson
  const { traceSource, traceText, ...prep } = usePrepared(prepClient, source, base, tracedOps, settings, !pixelsStale, hold)
  const traced = useTrace(client, base, traceSource, traceText, settings, events)
  const detail = useDetail(client, source, traceSource, traced.trace, traced.tracedWith, tracedOps, traceText)
  const symmetric = useSymmetric(detail.trace, traced.symmetry, { text: traceText.length > 0, detached, area: detail.painted, waiting: detail.status.kind === 'working' })

  return {
    client,
    /** The image as cleaned up, or null until it's ready. */
    base,
    /** The image that's traced: `base`, or the copy the AI steps made of it. */
    traceSource,
    /** Text found in the image, set as type rather than traced. */
    traceText,
    /** The Clean up list has changes the trace doesn't have yet, and whether any of them changes pixels. */
    cleanupStale: opsJson !== tracedJson,
    pixelsStale,
    prep,
    ...traced,
    /** The trace on screen: with the painted area at 2× (useDetail), and made symmetrical if the image nearly is (useSymmetric). */
    trace: symmetric.trace,
    detail,
    symmetric,
  }
}
