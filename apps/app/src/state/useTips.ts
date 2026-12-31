import { useEffect, useState } from 'react'

const KEY = 'inlay:tips-seen'

const read = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
const write = (seen: string[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(seen))
  } catch {
    /* storage blocked: the tips show again next time */
  }
}

/**
 * First-run tips, one per step (StepHead): each shows on your first visit to
 * its step and not again, once you close it or move on. In place of the
 * guided trace's walk-through (ADR 0016). Kept on this device only.
 */
export function useTips(step: string, ready: boolean) {
  const [seen, setSeen] = useState(read)
  const shown = ready && !seen.includes(step)
  const close = (id = step) =>
    setSeen((s) => {
      if (s.includes(id)) return s
      const next = [...s, id]
      write(next)
      return next
    })
  // Leaving a step counts as having seen its tip.
  useEffect(() => {
    if (!shown) return
    return () => close(step)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per step shown
  }, [step, shown])
  return { shown, close: () => close() }
}
