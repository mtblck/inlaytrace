/** The panel for the Pen on a path already there, and for Add node, Delete node and the Scissors. */
import { ALT, SHIFT } from '../lib/keys'
import type { Tool } from './canvas/types'

const SHARE_TITLE = 'Shapes traced side by side share their edge: change it in both, so no gap opens'

export const ShareEdges = (p: { shareEdges: boolean; onShareEdges: (on: boolean) => void }) => (
  <label className="flex items-center gap-1.5 text-[12.5px] text-ink-muted" title={SHARE_TITLE}>
    <input type="checkbox" className="accent-[var(--c-accent)]" checked={p.shareEdges} onChange={(e) => p.onShareEdges(e.target.checked)} data-share-edges="" />
    Move shared edges with neighbors
  </label>
)

export function PathNodeFields(p: { tool: Tool; shareEdges: boolean; onShareEdges: (on: boolean) => void; note: string | null }) {
  return (
    <div className="mb-3 space-y-2" data-path-node-fields={p.tool}>
      <p className="field-hint">
        {p.tool === 'pen'
          ? `On the selected shape, the Pen edits: click its outline to add a node, or a node to remove it. To draw there instead, hold ${SHIFT} or deselect the shape first.`
          : p.tool === 'scissors'
            ? 'Click a line to cut it there, at a node or between two. On a filled shape, click its outline twice: it comes apart straight between the two cuts. To cut through several shapes at once, use the Knife.'
            : p.tool === 'addNode'
              ? `Click a shape’s outline to add a node there; the shape doesn’t change until you move it with Direct select. Hold ${ALT} to remove nodes instead.`
              : `Click a node to remove it; the curve is re-fitted across the gap. Hold ${ALT} to add nodes instead.`}
      </p>
      <ShareEdges {...p} />
      <p className="field-hint text-ink" role="status" data-node-note="">
        {p.note ?? ''}
      </p>
    </div>
  )
}
