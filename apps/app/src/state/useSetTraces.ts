/**
 * The background traces of a set (state/useImageSet.ts): every image but the
 * one on screen (or on its way there), a few at once, on a `TracePool` of the
 * set's own, which is put away once there's nothing left to trace. Each result
 * lands only if the image still wants it (same `gen`).
 */
import { useEffect, useRef, useState, type RefObject } from 'react'
import { poolSize, TracePool } from '../engine/pool'
import type { Settings } from '../engine/presets'
import type { SetItem } from '../lib/imageSet'
import type { Source } from '../lib/image'

/** A core is kept for the image on screen, whose re-traces you wait for: the set takes one worker fewer than a batch would. */
const setPool = () => new TracePool(Math.max(1, poolSize() - 1))

type Args = {
  items: SetItem[]
  itemsRef: RefObject<SetItem[]>
  /** The images not to trace: the one on screen, and the one being opened. */
  skip: () => (string | null)[]
  /** Lay a result into its image if its `gen` still matches; false when it didn't land. */
  land: (key: string, gen: number, change: Partial<SetItem> & { svg?: string }) => boolean
  pick: (source: Source) => Settings
}

export function useSetTraces({ items, itemsRef, skip, land, pick }: Args) {
  const pool = useRef<TracePool | null>(null)
  const running = useRef(false)
  const [rerun, setRerun] = useState(0)
  const pickRef = useRef(pick)
  pickRef.current = pick
  const wanted = (i: SetItem) => i.state === 'waiting' && !skip().includes(i.key)

  useEffect(() => {
    if (running.current || !items.some(wanted)) return
    running.current = true
    void import('../engine/batch')
      .then((m) => m.traceSet({ pool, items: () => itemsRef.current, wanted, land, pick: (s) => pickRef.current(s), start: setPool }))
      .then(
        () => {
          running.current = false
          setRerun((n) => n + 1)
        },
        // Its code didn't load: tried again when the images next change.
        () => (running.current = false),
      )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs again when the images change or a run ends; skip and land read refs
  }, [items, rerun])

  // The set ended (or the page went): stop tracing for it.
  useEffect(() => {
    if (items.length || !pool.current) return
    pool.current.dispose()
    pool.current = null
  }, [items.length])
  useEffect(
    () => () => {
      pool.current?.dispose()
      pool.current = null
    },
    [],
  )
}
