/** Under the canvas: the trace was made symmetrical by itself, or nearly is and could be (state/pipeline/useSymmetric). */
import type { Axis } from '../../lib/mirror'
import type { Symmetric } from '../../state/pipeline/useSymmetric'
import { CanvasNotice } from './CanvasNotice'

/** "the left half is mirrored onto the right", for an axis as found (its kept side is always the start). */
export function symmetryDoes(axis: Axis) {
  if (axis.orientation === 'rotation') return `the top slice is repeated ${axis.order} times around the center`
  const [kept, other] = axis.orientation === 'vertical' ? ['left', 'right'] : ['top', 'bottom']
  return `the ${axis.keep === 'start' ? kept : other} half is mirrored onto the ${axis.keep === 'start' ? other : kept}`
}

export function SymmetryNotice({ symmetric }: { symmetric: Symmetric }) {
  const { applied, offered, error, undoable, held, choose } = symmetric
  const found = applied ?? offered
  const pct = found ? Math.floor(found.score * 100) : 0
  const note = error ?? (applied ? `Made exactly symmetrical: ${symmetryDoes(applied)} (${pct}% of the image matched).` : offered ? `${held ? `This image is symmetrical (${pct}% matches), but a Detail area is painted, so it wasn't made exact by itself` : `This image is nearly symmetrical (${pct}% matches)`}. Making it exact would mean ${symmetryDoes(offered)}.` : null)
  const actions = [!!applied && undoable && { label: 'Keep it as drawn', act: () => choose(false) }, !!offered && !error && { label: 'Make it symmetrical', act: () => choose(true) }]
  return <CanvasNotice note={note} error={!!error} actions={actions} data={{ 'data-symmetry-notice': applied ? 'applied' : offered ? 'offered' : 'error' }} />
}
