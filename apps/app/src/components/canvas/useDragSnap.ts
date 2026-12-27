import { useState, type PointerEvent as RPointerEvent } from 'react'
import type { ShownPath } from '../../lib/doc'
import { parsePath, type Pt, type Subpath } from '../../lib/pathdata'
import { SNAP_PX, SnapIndex, snapMove, snapPoint } from '../../lib/snap'
import { pathBounds, translate, union, type Affine } from '../../lib/transform'
import { moveBy } from './parts'
import type { Props } from './types'
import type { CanvasDrag } from './useCanvasDrag'

/**
 * Snapping a drag (#213): a node or handle onto another shape's node or the grid,
 * and moved shapes so one of their nodes lands on a still shape's. ⌘/Ctrl held
 * skips it. `snapAt` is the node a drag has snapped to, ringed while it holds.
 */
export function useDragSnap(props: Props, a: { unit: number; selectedSet: Set<string>; selectedSubs: Subpath[] }) {
  const { unit, selectedSet, selectedSubs } = a
  const [snapAt, setSnapAt] = useState<Pt | null>(null)
  const snapOn = (e: { ctrlKey: boolean; metaKey: boolean }) => !!props.snapping && (props.snapping.nodes || props.snapping.grid) && !e.ctrlKey && !e.metaKey
  const nodesOf = (paths: ShownPath[]) => paths.flatMap((p) => parsePath(p.d).flatMap((s) => s.nodes.map(({ x, y }) => ({ x, y }))))
  const at3 = (q: Pt) => `${Math.round(q.x * 1000)},${Math.round(q.y * 1000)}`
  /** Where a dragged node or handle goes: under the pointer, or snapped to a node (not one moving with it) or the grid. */
  const nodeTarget = (d: Extract<CanvasDrag, { kind: 'node' }>, p: Pt, e: RPointerEvent): Pt => {
    const to = { x: p.x + d.grab.x, y: p.y + d.grab.y }
    if (!snapOn(e)) {
      setSnapAt(null)
      return to
    }
    if (d.snap === undefined) {
      // Not where it started (a neighbour's copy of a shared node moves with it), nor the other selected nodes it carries.
      const skip = new Set([at3(d.origin)])
      if (d.part === 'anchor') for (const r of props.selectedNodes) if (selectedSubs[r.sub]?.nodes[r.index]) skip.add(at3(selectedSubs[r.sub].nodes[r.index]))
      d.snap = props.snapping!.nodes ? new SnapIndex(nodesOf(props.paths).filter((q) => !skip.has(at3(q))), SNAP_PX * unit) : null
    }
    const s = snapPoint(to, d.snap, props.snapping!.grid, SNAP_PX * unit)
    setSnapAt(s.node ? s.at : null)
    return s.at
  }
  /** Moving shapes: by the drag, snapped so one of their nodes lands on a still shape's node, or onto whole pixels. */
  const moveTarget = (d: Extract<CanvasDrag, { kind: 'move' }>, p: Pt, e: RPointerEvent): Affine => {
    const m = moveBy(d.start, p, e.shiftKey)
    if (!snapOn(e)) {
      setSnapAt(null)
      return m
    }
    if (!d.snap) {
      const sel = props.paths.filter((q) => selectedSet.has(q.id))
      const rest = props.paths.filter((q) => !selectedSet.has(q.id))
      const nodes = props.snapping!.nodes
      d.snap = { index: nodes ? new SnapIndex(nodesOf(rest), SNAP_PX * unit) : null, moving: nodes ? nodesOf(sel) : [], box: union(sel.map((q) => pathBounds(q.d))) }
    }
    const dx = p.x - d.start.x
    const dy = p.y - d.start.y
    const held = { x: e.shiftKey && Math.abs(dx) < Math.abs(dy), y: e.shiftKey && Math.abs(dx) >= Math.abs(dy) }
    const r = snapMove(m.e, m.f, held, d.snap.moving, d.snap.box, d.snap.index, props.snapping!.grid, SNAP_PX * unit)
    setSnapAt(r.at)
    return translate(r.dx, r.dy)
  }
  return { snapAt, setSnapAt, nodeTarget, moveTarget }
}
