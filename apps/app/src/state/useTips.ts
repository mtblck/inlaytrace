import { useEffect, useRef, useState } from 'react'

const KEY = 'inlay:tips-seen'

const read = (): string[] => {
  try {
    // The guided trace's "Don't guide me next time", from before the tips: nothing reads it now.
    localStorage.removeItem('inlay:guide-skip')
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
 * its step and not again, once you close it or move on to another step. In
 * place of the guided trace's walk-through (ADR 0016). Kept on this device only.
 */
export function useTips(step: string, ready: boolean) {
  const [seen, setSeen] = useState(read)
  const shown = ready && !seen.includes(step)
  const mark = (id: string) => {
    if (seen.includes(id)) return
    const next = [...seen, id]
    write(next)
    setSeen(next)
  }
  // Moving on from a step whose tip was showing counts as having seen it (a step change, not the panel unmounting).
  const showing = useRef<string | null>(null)
  useEffect(() => {
    const was = showing.current
    showing.current = shown ? step : null
    if (was && was !== step && !seen.includes(was)) {
      const next = [...seen, was]
      write(next)
      setSeen(next)
    }
  }, [step, shown, seen])
  return { shown, close: () => mark(step) }
}
