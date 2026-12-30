/** Split, Difference and Vector: in the canvas's foot on a phone, floating at the foot of the canvas on a wide screen (CanvasFloats). Active in the primary buttons' mustard. */
import { COMPARE_HINT, VIEWS } from '../../lib/hints'
import type { Workspace } from '../../state/useWorkspace'

export function CompareViews(w: Workspace) {
  const { viewChosen, mode, setMode } = w
  return (
    <div role="radiogroup" aria-label="Compare" className="flex shrink-0 gap-px overflow-hidden rounded-md border border-rule bg-rule">
      {VIEWS.map(([v, label]) => (
        <button
          key={v}
          role="radio"
          aria-checked={mode === v}
          title={COMPARE_HINT[v]}
          onClick={() => {
            viewChosen.current = true
            setMode(v)
          }}
          aria-label={label}
          className={`px-2.5 py-1 text-[13px] sm:px-3 ${mode === v ? 'bg-mark font-medium text-mark-ink' : 'bg-paper-sunk hover:bg-paper'}`}
        >
          {/* "Diff" on a phone, so the row fits one line. */}
          {v === 'difference' ? (
            <>
              <span className="sm:hidden">Diff</span>
              <span className="hidden sm:inline">{label}</span>
            </>
          ) : (
            label
          )}
        </button>
      ))}
    </div>
  )
}
