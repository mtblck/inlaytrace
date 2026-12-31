/** Target size: the search for trace settings whose SVG fits under a size, and how far it has got. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SizeRun } from '../components/controls/TargetSize'
import { TracePool } from '../engine/pool'
import { finerFor, maxTraceEdge, type Settings } from '../engine/presets'
import type { Candidate } from '../engine/targetSize'
import { paintOut, type TextRun } from '../engine/text/match'
import { pixelsOf, type Source } from '../lib/image'
import { withText } from '../lib/svg'

export function useSizeSearch() {
  // The search runs dozens of traces: on workers of its own, several at once, so tracing stays responsive.
  const pool = useMemo(() => new TracePool(), [])
  useEffect(() => () => pool.dispose(), [pool])
  const [run, setRun] = useState<SizeRun | null>(null)

  /** Stop the search, or put its result away: it was for another image or other settings. */
  const cancel = useCallback(() => {
    pool.dispose()
    setRun(null)
  }, [pool])

  /** Search from `from` for settings that fit `source`'s SVG under `kb`. `text` is set as type rather than traced. */
  const find = async (kb: number, from: Settings, source: Source, text: TextRun[]) => {
    const { rgba, width, height, upscale: scale } = pixelsOf(source, maxTraceEdge(from.preset), from.preset !== 'pixel', finerFor(from))
    // Recognized text is the same whatever the settings: it's painted out of what
    // the search traces, and its markup counts against the target.
    if (text.length) paintOut(rgba, width, height, text, width / source.bitmap.width)
    const textBytes = text.length ? withText({ width: width / scale, height: height / scale, paths: [] }, text, source.bitmap.width).paths.reduce((n, p) => n + p.d.length + 30, 0) : 0
    const withTextBytes = (c: Candidate): Candidate => ({ ...c, bytes: c.bytes + textBytes })
    const target = Math.round(kb * 1024)
    setRun({ target, from, tried: 0, best: null, result: null })
    const res = await pool.fitSize(rgba, width, height, from, Math.max(1, target - textBytes), (tried, best) => setRun((r) => (r && r.from === from ? { ...r, tried, best: withTextBytes(best) } : r)), scale)
    setRun((r) => {
      if (!r || r.from !== from) return r // canceled, or another search started
      if (res?.type === 'sized') {
        const result = { ...res.result, start: withTextBytes(res.result.start), best: withTextBytes(res.result.best) }
        return { ...r, tried: result.tried, best: result.best, result }
      }
      return { ...r, error: res?.type === 'error' ? res.message : 'The search stopped.' }
    })
  }
  return { run, find, cancel }
}
