import { useMemo, type PointerEvent as RPointerEvent } from 'react'
import type { ShownPath } from '../../lib/doc'
import type { NodePart, NodeRef, PathNode, Pt, Subpath } from '../../lib/pathdata'
import { hasRef } from '../../lib/transform'
import { HIT_PX } from './parts'

// On-screen sizes, constant at every zoom: divided by the sheet's scale to get
// SVG units, so a node is always a 7 px square and a handle a 3 px dot.
export const NODE_PX = 7
const HANDLE_PX = 3

/** The Nodes tool's shape: its outline, its nodes, and the handles of the selected ones, each draggable. */
export function NodeLayer(p: {
  selected: ShownPath
  selectedSubs: Subpath[]
  selectedNodes: NodeRef[]
  unit: number
  /** A node's or handle's reach, in screen pixels (bigger for a finger). */
  hit: number
  onShapeDown: (e: RPointerEvent, id: string) => void
  onAddNode: (at: Pt) => void
  toSvg: (e: { clientX: number; clientY: number }) => Pt | null
  grabNode: (e: RPointerEvent, ref: NodeRef, part: NodePart, at: Pt, node: PathNode) => void
}) {
  const { selected, selectedSubs, selectedNodes, unit, hit, onShapeDown, onAddNode, toSvg, grabNode } = p
  const nodeList = useMemo(() => selectedSubs.flatMap((s, sub) => s.nodes.map((n, index) => ({ ref: { sub, index }, n }))), [selectedSubs])
  // Handles show for the selected nodes, and the neighbors' handles on the
  // segments either side of them (as in Illustrator): those are what bend the
  // curves through a selected node. Every handle of a traced outline at once
  // would bury the nodes.
  const handleList = useMemo(() => {
    const out: { ref: NodeRef; n: PathNode; part: 'in' | 'out'; at: Pt }[] = []
    const seen = new Set<string>()
    const push = (sub: number, index: number, part: 'in' | 'out') => {
      const n = selectedSubs[sub]?.nodes[index]
      const at = n?.[part]
      const k = `${sub}:${index}:${part}`
      if (!n || !at || seen.has(k)) return
      seen.add(k)
      out.push({ ref: { sub, index }, n, part, at })
    }
    for (const r of selectedNodes) {
      const s = selectedSubs[r.sub]
      if (!s?.nodes[r.index]) continue
      const len = s.nodes.length
      push(r.sub, r.index, 'in')
      push(r.sub, r.index, 'out')
      if (r.index > 0 || s.closed) push(r.sub, (r.index - 1 + len) % len, 'out')
      if (r.index < len - 1 || s.closed) push(r.sub, (r.index + 1) % len, 'in')
    }
    return out
  }, [selectedSubs, selectedNodes])
  return (
    // Drawn in layers across all nodes, so a neighbour's generous hit
    // area can never sit on top of the node you can see: invisible
    // targets (handles, then anchors) under visible handles, under
    // visible anchors.
    <g data-selected={selected.id}>
      <path d={selected.d} fill="none" stroke="var(--c-accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" pointerEvents="none" />
      {/* The outline as a wide invisible stroke: double-click adds a node there. A
          press still behaves as on the shape (a marquee round nodes). */}
      <path
        d={selected.d}
        fill="none"
        stroke="transparent"
        strokeWidth={HIT_PX}
        vectorEffect="non-scaling-stroke"
        pointerEvents="stroke"
        data-outline-hit=""
        style={{ cursor: 'copy' }}
        onPointerDown={(e) => {
          // A press near the edge belongs to whichever shape is under the
          // pointer, so a touching neighbour can still be clicked; only
          // the double-click is this stroke's own.
          const under = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el instanceof SVGPathElement && el.dataset.pathId)
          onShapeDown(e, (under as SVGPathElement | undefined)?.dataset.pathId ?? selected.id)
        }}
        onDoubleClick={(e) => {
          const p = toSvg(e)
          if (p) onAddNode(p)
        }}
      />
      {handleList.map(({ ref, n, part, at: hnd }) => (
        <circle key={`h${ref.sub}:${ref.index}:${part}`} cx={hnd.x} cy={hnd.y} r={hit * unit} fill="transparent" onPointerDown={(e) => grabNode(e, ref, part, hnd, n)} style={{ cursor: 'grab' }} />
      ))}
      {nodeList.map(({ ref, n }) => (
        <circle key={`a${ref.sub}:${ref.index}`} cx={n.x} cy={n.y} r={hit * unit} fill="transparent" onPointerDown={(e) => grabNode(e, ref, 'anchor', n, n)} style={{ cursor: 'move' }} />
      ))}
      {handleList.map(({ ref, n, part, at: hnd }) => (
        <g key={`v${ref.sub}:${ref.index}:${part}`}>
          <line x1={n.x} y1={n.y} x2={hnd.x} y2={hnd.y} stroke="var(--c-accent)" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />
          <circle
            cx={hnd.x}
            cy={hnd.y}
            r={HANDLE_PX * unit}
            fill="var(--c-paper)"
            stroke="var(--c-accent)"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
            data-handle={`${ref.sub}:${ref.index}:${part}`}
            style={{ cursor: 'grab' }}
            onPointerDown={(e) => grabNode(e, ref, part, hnd, n)}
          />
        </g>
      ))}
      {nodeList.map(({ ref, n }) => {
        const isSel = hasRef(selectedNodes, ref)
        return (
          <rect
            key={`n${ref.sub}:${ref.index}`}
            x={n.x - (NODE_PX * unit) / 2}
            y={n.y - (NODE_PX * unit) / 2}
            width={NODE_PX * unit}
            height={NODE_PX * unit}
            fill={isSel ? 'var(--c-accent)' : 'var(--c-paper)'}
            stroke="var(--c-accent)"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
            data-node={`${ref.sub}:${ref.index}`}
            data-node-selected={isSel ? '' : undefined}
            style={{ cursor: 'move' }}
            onPointerDown={(e) => grabNode(e, ref, 'anchor', n, n)}
          />
        )
      })}
    </g>
  )
}
