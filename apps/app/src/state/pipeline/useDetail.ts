/**
 * More detail in one area (lib/detail.ts): once a trace is in, the area painted with Clean up's Detail brush is
 * traced again at 2× on the worker's `detail` channel, and its shapes are set into the trace. The trace shows as it
 * is meanwhile, and a newer trace drops the work for this one. Clean up's modules (the strokes' replay) and
 * paper.js load only when an area is painted.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { TraceClient } from '../../engine/client'
import { toTraceOptions, type Settings } from '../../engine/presets'
import type { TextRun } from '../../engine/text/match'
import { hasDetail, type CleanupOp } from '../../lib/cleanup'
import type { Item } from '../../lib/detail'
import type { Source } from '../../lib/image'
import { loadPaper } from '../../lib/paper'
import { parseTrace, type Trace } from '../../lib/svg'

const pause = () => new Promise((done) => setTimeout(done))

export type Detail = ReturnType<typeof useDetail>
type Status = { kind: 'idle' } | { kind: 'working' } | { kind: 'error'; message: string; retry: boolean }
type Areas = { key: string; width: number; height: number; area: Item | null; grown: Item | null }

/**
 * `original`: the image as opened, whose proportions the Clean up list starts from; `source`, the one traced.
 * `traced`: the trace as it came from the worker, with `text` set as type on top; `tracedWith`, its settings.
 */
export function useDetail(client: TraceClient, original: Source | null, source: Source | null, traced: Trace | null, tracedWith: Settings | null, ops: CleanupOp[], text: TextRun[]) {
  const painted = hasDetail(ops)
  // Written out once per list: later crops and turns move the strokes, so the whole list stands for them.
  const key = useMemo(() => (painted ? JSON.stringify(ops) : ''), [painted, ops])
  const [done, setDone] = useState<{ from: Trace; key: string; trace: Trace } | null>(null)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [retry, setRetry] = useState(0)
  const ready = !!done && done.from === traced && done.key === key
  // The area depends only on the strokes and the trace's size, so a retrace with other settings reuses it.
  const areas = useRef<Areas | null>(null)

  useEffect(() => {
    if (ready || !painted || !original || !source || source.svg || !traced || !tracedWith) return void setStatus({ kind: 'idle' })
    let live = true
    setStatus({ kind: 'working' })
    void (async () => {
      const [{ detailStrokes }, detail, paper] = await Promise.all([import('../../lib/cleanupRun'), import('../../lib/detail'), loadPaper()])
      if (!live) return
      const { width, height } = traced
      const tiled = tracedWith.shapes === 'tiled'
      let a = areas.current
      if (!a || a.key !== key || a.width !== width || a.height !== height) {
        const strokes = detailStrokes(original, ops)
        const area = detail.areaOf(paper, strokes, width, height)
        // A little past the area, so no hairline shows between its shapes and their neighbors (not when tiled).
        a = areas.current = { key, width, height, area, grown: area && (detail.areaOf(paper, strokes, width, height, detail.GROW) ?? area) }
        await pause() // the booleans above are one long task; let the page draw before the next
        if (!live) return
      }
      const { area } = a
      if (!area) return void (setDone({ from: traced, key, trace: traced }), setStatus({ kind: 'idle' }))
      const box = detail.boxOf(area, width, height)
      const k = detail.scaleFor(box)
      // Not worth a trace of its own: the area is most of a big picture already traced at its largest.
      if (k < 1.25) return void (setDone({ from: traced, key, trace: traced }), setStatus({ kind: 'error', retry: false, message: 'The painted area is too big to trace at more detail. Paint a smaller one.' }))
      const crop = detail.cropOf(source, traced, box, k, text, tracedWith.preset === 'pixel')
      // The image is traced at its own size or larger, never smaller: the crop at k times that.
      const options = toTraceOptions(tracedWith, Math.max(1, width / source.bitmap.width) * k)
      // A set line width is in the trace's pixels: the crop's are k times smaller, and its lines are divided by k.
      if ('strokeWidth' in options && options.strokeWidth) options.strokeWidth *= k
      // As many colors as the shapes round it have, taken to the trace's own below; every shape cut out, so none overlap.
      const colors = detail.paletteOf(paper, traced, area, text.length)
      if ('colors' in options && !options.palette && colors.near > 0) options.colors = Math.min(options.colors ?? colors.near, colors.near)
      if ('shapes' in options) options.shapes = 'tiled'
      const res = await client.detail(crop.rgba, crop.width, crop.height, options)
      if (!live) return
      // Stopped by a newer trace, which runs this again once it's in.
      if (!res) return void setStatus({ kind: 'idle' })
      if (res.type !== 'traced') return void setStatus({ kind: 'error', retry: true, message: `Tracing the painted area failed${res.type === 'error' ? `: ${res.message}` : ''}. The rest of the trace is as usual.` })
      await pause()
      if (!live) return
      const grown = tiled ? area : (a.grown ?? area)
      setDone({ from: traced, key, trace: detail.setInDetail(paper, traced, detail.inPalette(parseTrace(res.svg), options.palette ? [] : colors.all), area, box, crop.width / box.width, { textPaths: text.length, tiled, grown }) })
      setStatus({ kind: 'idle' })
    })().catch((e: unknown) => live && setStatus({ kind: 'error', retry: true, message: `Tracing the painted area failed: ${e instanceof Error ? e.message : String(e)}. The rest of the trace is as usual.` }))
    return () => void (live = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the strokes in `ops`; `retry` asks again
  }, [client, original, source, traced, tracedWith, key, retry, ready])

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
