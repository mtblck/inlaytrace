import { useState, type PointerEvent as RPointerEvent } from 'react'
import { ancestry, type ShownPath } from '../../lib/doc'
import { parsePath, type Pt, type Subpath } from '../../lib/pathdata'
import { lineUp, linesAt, partsOf, targetsNear, type Parts } from '../../lib/smartGuides'
import { SNAP_PX, SnapIndex, snapMove, snapPoint } from '../../lib/snap'
import { hasRef, pathBounds, translate, union, type Affine, type Box } from '../../lib/transform'
import { moveBy } from './parts'
import type { Snapped } from './SnapLayer'
import type { Props } from './types'
import type { CanvasDrag } from './useCanvasDrag'

type Keys = { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }

/**
 * Snapping a drag (#213): a node or handle onto another shape's node or the grid,
 * moved shapes so one of their nodes lands on a still shape's, and all of them,
 * and a selection being resized, level with the edges and centers round them
 * (lib/smartGuides.ts). ⌘/Ctrl held skips it. `snapAt` is what a drag has
 * snapped to, drawn while it holds.
 */
export function useDragSnap(props: Props, a: { width: number; height: number; unit: number; selectedSet: Set<string>; selectedSubs: Subpath[] }) {
  const { unit, selectedSet, selectedSubs } = a
  const tol = SNAP_PX * unit
  const [snapAt, setSnapAt] = useState<Snapped | null>(null)
  // Kept on by a browser that remembered its settings before there were smart guides.
  const on = { nodes: !!props.snapping?.nodes, grid: !!props.snapping?.grid, shapes: !!props.snapping && props.snapping.shapes !== false }
  const snapOn = (e: Keys) => (on.nodes || on.grid || on.shapes) && !e.ctrlKey && !e.metaKey
  const nodesOf = (paths: ShownPath[]) => paths.flatMap((p) => parsePath(p.d).flatMap((s) => s.nodes.map(({ x, y }) => ({ x, y }))))
  const at3 = (q: Pt) => `${Math.round(q.x * 1000)},${Math.round(q.y * 1000)}`
  const rest = () => props.paths.filter((q) => !selectedSet.has(q.id))

  /** The boxes a drag can line up with: each shape standing still, or whole group of them, as a click selects it. */
  const boxesOf = (paths: ShownPath[]): Box[] => {
    const tree = ancestry({ groups: props.groups })
    const items = new Map<string, (Box | null)[]>()
    for (const p of paths) {
      const key = tree.unit(p.group) ?? p.id
      items.set(key, [...(items.get(key) ?? []), pathBounds(p.d)])
    }
    return [...items.values()].map(union).filter((b) => b !== null)
  }
  const targets = (near: Box, boxes: Box[], points?: Pt[]) => targetsNear(near, boxes, a, props.rulers && !props.rulers.hideGuides ? props.rulers.guides : [], points)
  /** The selected node's neighbors along its outline, for coming level with them; not any that move with it. */
  const beside = (d: Extract<CanvasDrag, { kind: 'node' }>): Pt[] => {
    const s = selectedSubs[d.ref.sub]
    const n = s?.nodes.length ?? 0
    return [-1, 1]
      .map((k) => d.ref.index + k)
      .filter((i) => s && (s.closed || (i >= 0 && i < n)))
      .map((i) => (i + n) % n)
      .filter((index) => index !== d.ref.index && !hasRef(props.selectedNodes, { sub: d.ref.sub, index }))
      .map((i) => s.nodes[i])
  }

  /** Where a dragged node or handle goes: under the pointer, or snapped to a node (not one moving with it), level with a neighbor or the page, or on the grid. */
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
      d.snap = on.nodes ? new SnapIndex(nodesOf(props.paths).filter((q) => !skip.has(at3(q))), tol) : null
    }
    const s = snapPoint(to, d.snap, on.grid, tol)
    // Handles bend a curve: lining one up with an edge says nothing.
    if (s.node || !on.shapes || d.part !== 'anchor') {
      setSnapAt(s.node ? { at: s.at, lines: [] } : null)
      return s.at
    }
    // Not with other shapes' edges, which would catch it every few pixels in a detailed drawing: To nodes meets those where it matters.
    d.level ??= beside(d)
    const dot = (q: Pt): Box => ({ ...q, w: 0, h: 0 })
    const parts = (q: Pt): Parts => ({ x: [{ at: q.x, kind: 'any' }], y: [{ at: q.y, kind: 'any' }] })
    const t = targets(dot(to), [], d.level)
    const by = lineUp(parts(to), t, tol)
    const at = { x: by.dx === null ? s.at.x : to.x + by.dx, y: by.dy === null ? s.at.y : to.y + by.dy }
    setSnapAt({ at: null, lines: linesAt(dot(at), parts(at), t) })
    return at
  }

  /** Moving shapes: by the drag, snapped so one of their nodes lands on a still shape's node, else each way level with one, else onto whole pixels. */
  const moveTarget = (d: Extract<CanvasDrag, { kind: 'move' }>, p: Pt, e: RPointerEvent): Affine => {
    const m = moveBy(d.start, p, e.shiftKey)
    if (!snapOn(e)) {
      setSnapAt(null)
      return m
    }
    if (!d.snap) {
      const sel = props.paths.filter((q) => selectedSet.has(q.id))
      const still = rest()
      d.snap = { index: on.nodes ? new SnapIndex(nodesOf(still), tol) : null, moving: on.nodes ? nodesOf(sel) : [], box: union(sel.map((q) => pathBounds(q.d))), boxes: on.shapes ? boxesOf(still) : [] }
    }
    const { box, boxes, index, moving } = d.snap
    const dx = p.x - d.start.x
    const dy = p.y - d.start.y
    const held = { x: e.shiftKey && Math.abs(dx) < Math.abs(dy), y: e.shiftKey && Math.abs(dx) >= Math.abs(dy) }
    const r = snapMove(m.e, m.f, held, moving, box, index, on.grid, tol)
    if (!on.shapes || !box) {
      setSnapAt(r.at && { at: r.at, lines: [] })
      return translate(r.dx, r.dy)
    }
    const placed = (x: number, y: number): Box => ({ ...box, x: box.x + x, y: box.y + y })
    const t = targets(placed(m.e, m.f), boxes)
    if (!r.at) {
      const by = lineUp(partsOf(placed(m.e, m.f)), t, tol)
      if (by.dx !== null && !held.x) r.dx = m.e + by.dx
      if (by.dy !== null && !held.y) r.dy = m.f + by.dy
    }
    const now = placed(r.dx, r.dy)
    setSnapAt({ at: r.at, lines: linesAt(now, partsOf(now), t) })
    return translate(r.dx, r.dy)
  }

  /** A handle of the selection's box: under the pointer, or its edges level with a still shape's. Not in proportion (⇧), where one side follows the other. */
  const scaleTarget = (d: Extract<CanvasDrag, { kind: 'scale' }>, p: Pt, e: RPointerEvent): Pt => {
    const to = { x: p.x + d.grab.x, y: p.y + d.grab.y }
    if (!snapOn(e) || !on.shapes || e.shiftKey) {
      setSnapAt(null)
      return to
    }
    d.boxes ??= boxesOf(rest())
    const parts = (q: Pt): Parts => ({ x: d.handle.h ? [{ at: q.x, kind: 'edge' }] : [], y: d.handle.v ? [{ at: q.y, kind: 'edge' }] : [] })
    // Along a side handle's own edge, the line reaches over the whole of it.
    const edge = (q: Pt): Box => ({ x: d.handle.h ? q.x : d.box.x, y: d.handle.v ? q.y : d.box.y, w: d.handle.h ? 0 : d.box.w, h: d.handle.v ? 0 : d.box.h })
    const t = targets(edge(to), d.boxes)
    const by = lineUp(parts(to), t, tol)
    const at = { x: to.x + (by.dx ?? 0), y: to.y + (by.dy ?? 0) }
    setSnapAt({ at: null, lines: linesAt(edge(at), parts(at), t) })
    return at
  }
  return { snapAt, setSnapAt, nodeTarget, moveTarget, scaleTarget }
}
