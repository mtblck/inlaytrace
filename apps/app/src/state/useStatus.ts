import { useMemo, useState } from 'react'
import type { Source } from '../lib/image'
import { statsOf } from '../lib/svg'
import { useTraceLine } from '../lib/traceLines'
import { STAGE } from '../components/controls/Prepare'
import { useOptimized, type usePipeline } from './pipeline'

/** What the canvas is waiting on, the funny line while it traces, and the optimised file and its numbers. */
export function useStatus(pipeline: ReturnType<typeof usePipeline>, svg: string, source: Source | null) {
  const { client, trace, status, prep } = pipeline
  const { fresh, once: optimizedOnce } = useOptimized(client, svg, trace)
  const traceLine = useTraceLine(status.kind === 'tracing', pipeline.stage)
  /** What the canvas is waiting on, if anything. Optimising counts once per trace, not after every edit. */
  const busy =
    prep.status && !prep.status.behind
      ? STAGE[prep.status.stage]
      : status.kind === 'tracing'
        ? 'Tracing'
        : prep.status
          ? 'Upscaling for a sharper trace'
          : (status.kind === 'done' || status.kind === 'opened') && !fresh && !optimizedOnce
            ? 'Optimizing'
            : null
  /** What an image's first trace is waiting on, while there is nothing traced to show; null once there is, or it failed. */
  const firstTrace = source && !trace && status.kind !== 'error' ? (prep.status && !prep.status.behind ? STAGE[prep.status.stage] : 'Tracing') : null
  // Numbers come only from the optimised file. While a drag or a sweep keeps
  // changing the SVG, the last optimised numbers stay up rather than measuring
  // every intermediate state (20 ms a move on a busy trace).
  const freshStats = useMemo(() => (fresh ? statsOf(fresh) : null), [fresh])
  const [keptStats, setKeptStats] = useState<{ source: Source; stats: NonNullable<typeof freshStats> } | null>(null)
  if (freshStats && source && keptStats?.stats !== freshStats) setKeptStats({ source, stats: freshStats })
  const stats = freshStats ?? (keptStats?.source === source ? keptStats.stats : null)
  return { fresh, traceLine, busy, firstTrace, stats }
}
