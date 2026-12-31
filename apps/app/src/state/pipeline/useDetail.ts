/**
 * More detail in one area (lib/detail.ts): once a trace is in, the area painted with Clean up's Detail brush is
 * traced again at 2× on the worker's `detail` channel, and its shapes are set into the trace. The trace shows as it
 * is meanwhile, and a newer trace drops the work for this one. Clean up's modules (the strokes' replay) and
 * paper.js load only when an area is painted.
 */
import { useEffect, useMemo, useState } from 'react'
import type { TraceClient } from '../../engine/client'
import { toTraceOptions, type Settings } from '../../engine/presets'
import type { TextRun } from '../../engine/text/match'
import { hasDetail, type CleanupOp } from '../../lib/cleanup'
import type { Source } from '../../lib/image'
import { loadPaper } from '../../lib/paper'
import { parseTrace, type Trace } from '../../lib/svg'

export type Detail = ReturnType<typeof useDetail>
type Status = { kind: 'idle' } | { kind: 'working' } | { kind: 'error'; message: string }

/** `traced`: the trace as it came from the worker, with `text` set as type on top; `tracedWith`, its settings. */
export function useDetail(client: TraceClient, source: Source | null, traced: Trace | null, tracedWith: Settings | null, ops: CleanupOp[], text: TextRun[]) {
  const painted = hasDetail(ops)
  // Written out once per list: the strokes are what matter, and the effect below runs on a change of them only.
  const key = useMemo(() => (painted ? JSON.stringify(ops) : ''), [painted, ops])
  const [done, setDone] = useState<{ from: Trace; key: string; trace: Trace } | null>(null)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [retry, setRetry] = useState(0)
  const ready = !!done && done.from === traced && done.key === key

  useEffect(() => {
    if (ready) return
    if (!painted || !source || source.svg || !traced || !tracedWith) return void setStatus({ kind: 'idle' })
    let live = true
    setStatus({ kind: 'working' })
    void (async () => {
      const [{ detailStrokes }, detail, paper] = await Promise.all([import('../../lib/cleanupRun'), import('../../lib/detail'), loadPaper()])
      if (!live) return
      const strokes = detailStrokes(source, ops)
      const area = detail.areaOf(paper, strokes, traced.width, traced.height)
      if (!area) return void (setDone({ from: traced, key, trace: traced }), setStatus({ kind: 'idle' }))
      const box = detail.boxOf(area, traced.width, traced.height)
      const k = detail.scaleFor(box)
      // Not worth a trace of its own: the area is most of a big picture already traced at its largest.
      if (k < 1.25) return void (setDone({ from: traced, key, trace: traced }), setStatus({ kind: 'error', message: 'The painted area is too big to trace at more detail: paint a smaller one, or turn on Trace at 2× for the whole image.' }))
      const crop = detail.cropOf(source, traced, box, k, text)
      const options = toTraceOptions(tracedWith, (traced.width / source.bitmap.width) * k)
      // As many colors as the shapes round it have, taken to the trace's own below; every shape cut out, so none overlap.
      const colors = detail.paletteOf(paper, traced, area, text.length)
      if ('colors' in options && !options.palette && colors.near > 0) options.colors = Math.min(options.colors ?? colors.near, colors.near)
      if ('shapes' in options) options.shapes = 'tiled'
      const res = await client.detail(crop.rgba, crop.width, crop.height, options)
      if (!live || !res) return
      if (res.type !== 'traced') return void setStatus({ kind: 'error', message: `Tracing the painted area failed${res.type === 'error' ? `: ${res.message}` : ''}. The rest of the trace is as usual.` })
      const tiled = tracedWith.shapes === 'tiled'
      const grown = tiled ? area : (detail.areaOf(paper, strokes, traced.width, traced.height, detail.GROW) ?? area)
      setDone({ from: traced, key, trace: detail.setInDetail(paper, traced, detail.inPalette(parseTrace(res.svg), options.palette ? [] : colors.all), area, box, crop.width / box.width, { textPaths: text.length, tiled, grown }) })
      setStatus({ kind: 'idle' })
    })().catch((e: unknown) => live && setStatus({ kind: 'error', message: `Tracing the painted area failed: ${e instanceof Error ? e.message : String(e)}. The rest of the trace is as usual.` }))
    return () => void (live = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the strokes in `ops`; `retry` asks again
  }, [client, source, traced, tracedWith, key, retry, ready])

  return {
    /** The trace with the area set in, or as it came until that's ready. */
    trace: ready ? done.trace : traced,
    /** Whether an area is painted. */
    painted,
    /** The area being traced, or why it couldn't be. */
    status: painted ? status : ({ kind: 'idle' } as Status),
    retry: () => setRetry((n) => n + 1),
  }
}
