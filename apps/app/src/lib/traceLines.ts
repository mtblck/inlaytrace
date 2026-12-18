/**
 * What the canvas says while a trace runs: the tracer's own step, told with a straight face.
 *
 * Each line names what that stage really does (inlaytrace's `TraceStage`), so a long trace
 * (Illustration at 2× takes most of a minute on a big poster) reads as progress, not a hang.
 * A stage that runs long moves on to its next line.
 */
import { useEffect, useRef, useState } from 'react'
import type { TraceStage } from 'inlaytrace'

/** Before the tracer has said anything: the pixels are on their way to it. */
export const TRACE_START = 'Laying out the tracing paper'

/** In the order the tracer works. Sentence case, no closing mark: the canvas adds the ellipsis. */
export const TRACE_LINES: Record<TraceStage, readonly string[]> = {
  deblur: ['Putting on reading glasses', 'Squinting at the fuzzy bits', 'Asking the blur to hold still'],
  palette: ['Counting the colors, then counting again', 'Deciding which blues are really the same blue', 'Mixing the paints'],
  label: ['Sorting every pixel into its color’s team', 'Taking attendance, pixel by pixel', 'Breaking up arguments between look-alike shades'],
  clean: ['Sweeping up stray specks', 'Sending lost pixels home', 'Tidying the edges with a very small broom'],
  regions: ['Drawing the borders and settling the disputes', 'Introducing shapes to their neighbors', 'Working out who shares a fence with whom'],
  fit: ['Persuading jagged edges to relax', 'Bending corners into curves', 'Following every outline with a steady hand'],
  shapes: ['Stacking the shapes in the right order', 'Gluing down the last few pieces', 'Signing the artwork'],
}

/** A stage shows each of its lines this long, in ms, before the next. */
export const LINE_MS = 3500

/** The line for `stage` after `ms` in it: its lines in turn, staying on the last. */
export function traceLine(stage: TraceStage | null, ms = 0): string {
  if (!stage) return TRACE_START
  const lines = TRACE_LINES[stage]
  return lines[Math.min(lines.length - 1, Math.max(0, Math.floor(ms / LINE_MS)))]
}

/** A line stays up at least this long, in ms: a small trace runs through its stages faster than anyone reads. */
export const HOLD_MS = 900

type Shown = { line: string; at: number; run: unknown }

/** What is on show after `line` is asked for at `at`: the line already up stays until it has had `HOLD_MS`, unless the run changed. */
export function held(shown: Shown | null, line: string, at: number, run?: unknown): Shown {
  if (shown && shown.run === run && (shown.line === line || at - shown.at < HOLD_MS)) return shown
  return { line, at, run }
}

/**
 * The line to show for the stage a running trace is in, moving on as the stage runs long.
 * Null when `tracing` is false. A line just shown is held for `HOLD_MS`, so quick stages are skipped, not flashed;
 * a new `run` (the guide's next card) starts afresh.
 */
export function useTraceLine(tracing: boolean, stage: TraceStage | null, run?: unknown): string | null {
  const [since, setSince] = useState(() => ({ stage, at: Date.now() }))
  const [now, setNow] = useState(() => Date.now())
  const shown = useRef<Shown | null>(null)
  if (since.stage !== stage) setSince({ stage, at: Date.now() })
  useEffect(() => {
    if (!tracing) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [tracing, stage])
  if (!tracing) {
    shown.current = null
    return null
  }
  // A stage just entered starts at its first line (`since` catches up on the next render).
  const line = traceLine(stage, since.stage === stage ? now - since.at : 0)
  shown.current = held(shown.current, line, Date.now(), run)
  return shown.current.line
}
