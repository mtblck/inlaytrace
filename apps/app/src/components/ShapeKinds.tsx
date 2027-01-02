/** Which shape the Shape tool draws: the panel's four buttons, each naming its key (toolChoices.ts SHAPE_KEYS). */
import type { ShapeKind } from '../lib/draw'
import { useSingleKeys } from '../lib/singleKeys'
import { SHAPE_KEYS, SHAPE_KINDS } from './toolChoices'

export function ShapeKinds({ kind, onKind }: { kind: ShapeKind; onKind: (k: ShapeKind) => void }) {
  const keys = useSingleKeys()
  return (
    <div className="space-y-1.5">
      <span className="field-label">Shape</span>
      <div role="radiogroup" aria-label="Shape" className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-rule bg-rule">
        {SHAPE_KINDS.map(([v, l]) => (
          <button
            key={v}
            role="radio"
            aria-checked={kind === v}
            onClick={() => onKind(v)}
            title={keys && SHAPE_KEYS[v] ? `${l} (${SHAPE_KEYS[v]})` : undefined}
            aria-keyshortcuts={keys ? SHAPE_KEYS[v] : undefined}
            className={`py-1.5 text-[13px] ${kind === v ? 'bg-paper font-medium text-accent' : 'bg-paper-sunk text-ink hover:bg-paper'}`}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}
