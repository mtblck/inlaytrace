/**
 * Automatic symmetry: when Inlay finds the image symmetrical (useTrace's
 * `symmetry`), the trace is mirrored or turned exactly, as the Mirror tool
 * does by hand (lib/mirror.ts). Done to the trace's shapes, not the image's
 * pixels: a trace of mirrored pixels still comes out a little lopsided (on the
 * score's emblem, 0.41% of it, against 0.00% this way).
 *
 * Applied by itself only when nearly all of the image matches (AUTO_SYMMETRY);
 * a drawing that differs more may differ on purpose, so it is offered instead.
 * Either way the canvas says so (layout/SymmetryNotice.tsx), with a way back.
 * Not for stroked lines (the booleans fill), text set as type, or a drawing
 * whose shapes were already edited by hand: Mirror is there for those. With a
 * Detail area painted (useDetail) it is only offered, since the half that is
 * mirrored over may hold the area; when made exact, that waits for the area.
 */
import { useEffect, useState } from 'react'
import { AUTO_SYMMETRY, mirrorTrace } from '../../lib/mirror'
import { loadPaper } from '../../lib/paper'
import { usePersisted } from '../../lib/persisted'
import type { Trace } from '../../lib/svg'
import type { FoundAxis } from './useTrace'

export type Symmetric = ReturnType<typeof useSymmetric>

/**
 * `detached`: the shapes have been edited by hand, so a symmetry found now isn't applied under them.
 * `area`: a Detail area is painted; `waiting`, it is still being traced, so `trace` will change.
 */
export function useSymmetric(trace: Trace | null, found: FoundAxis | null, { text, detached, area = false, waiting = false }: { text: boolean; detached: boolean; area?: boolean; waiting?: boolean }) {
  const [pref, setPref] = usePersisted('inlay-symmetry', { auto: true })
  /** Your answer for this image's symmetry: made exact, or kept as drawn. */
  const [choice, setChoice] = useState<{ found: FoundAxis; exact: boolean } | null>(null)
  const chosen = choice && choice.found === found ? choice.exact : null
  const [done, setDone] = useState<{ from: Trace; found: FoundAxis; trace: Trace } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const mirrorable = !!trace && !!found && !text && trace.paths.length > 0 && trace.paths.every((p) => !p.stroke && !p.transform)
  const ready = mirrorable && done?.from === trace && done.found === found
  // Once applied it stays through edits; it is only started on shapes nobody has edited.
  const want = mirrorable && (chosen ?? (pref.auto && !area && found.score >= AUTO_SYMMETRY)) && (ready || !detached)
  useEffect(() => {
    if (!want || ready || waiting || !trace || !found) return
    let live = true
    setError(null)
    loadPaper()
      .then((paper) => live && setDone({ from: trace, found, trace: mirrorTrace(paper, trace, found) }))
      .catch((e: unknown) => live && setError(`Making it symmetrical failed: ${e instanceof Error ? e.message : String(e)}. The trace is as drawn.`))
    return () => void (live = false)
  }, [want, ready, waiting, trace, found])
  const applied = want && ready
  return {
    /** The trace to show: made symmetrical, or as it came. */
    trace: applied ? done.trace : trace,
    /** The symmetry applied to the trace on screen. */
    applied: applied ? found : null,
    /** Whether it can still be undone here: not once the shapes are edited, which keep it (Undo takes the edits back). */
    undoable: !detached,
    /** It would have been made exact by itself, but a Detail area is painted. */
    held: area && found !== null && found.score >= AUTO_SYMMETRY,
    /** A symmetry found but not applied by itself: nearly symmetrical, under the bar. Not offered once you've answered, or with it turned off. */
    offered: mirrorable && !want && chosen === null && pref.auto && !detached ? found : null,
    error: want ? error : null,
    /** Whether a symmetry found applies by itself (kept in this browser). */
    auto: pref.auto,
    setAuto: (auto: boolean) => setPref({ auto }),
    /** Make this image's trace symmetrical, or keep it as drawn. */
    choose: (exact: boolean) => found && setChoice({ found, exact }),
  }
}
