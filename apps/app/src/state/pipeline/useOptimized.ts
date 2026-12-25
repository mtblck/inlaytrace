/** The last step: optimize the drawing in the worker once it stops changing, so the numbers shown are the numbers exported. */
import { useEffect, useState } from 'react'
import type { TraceClient } from '../../engine/client'
import type { Trace } from '../../lib/svg'

export function useOptimized(client: TraceClient, svg: string, trace: Trace | null) {
  const [optimized, setOptimized] = useState<{ from: string; svg: string; trace: Trace } | null>(null)
  useEffect(() => {
    if (!svg || !trace) return
    const timer = setTimeout(async () => {
      const res = await client.optimize(svg)
      if (res?.type === 'optimized') setOptimized({ from: svg, svg: res.svg, trace })
    }, 300)
    return () => clearTimeout(timer)
  }, [client, svg, trace])
  return {
    /** This very drawing optimized, or null until it is. */
    fresh: optimized?.from === svg ? optimized.svg : null,
    /** Whether any drawing of this trace has been optimized yet: edits after that don't hold anything up. */
    once: !!optimized && optimized.trace === trace,
  }
}
