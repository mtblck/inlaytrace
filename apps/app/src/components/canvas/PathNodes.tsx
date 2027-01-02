import { useMemo } from 'react'
import type { ShownPath } from '../../lib/doc'
import type { NodeHit } from '../../lib/pathNodes'
import { parsePath, type Pt } from '../../lib/pathdata'

/** Beyond this many nodes in the selection they aren't drawn (the outline still is, and clicks still work). */
const MAX_NODES = 5000
/** On-screen pixels: a node's side, the ring round what a click acts on, and the sign beside it. */
const NODE_PX = 7
const RING_PX = 9

/** The selected shapes' nodes, for the tools that add and remove them: one path of squares, never in a press's way. */
export function PathNodes(p: { shapes: readonly ShownPath[]; unit: number }) {
  const nodes = useMemo(() => p.shapes.flatMap((s) => parsePath(s.d).flatMap((x) => x.nodes)), [p.shapes])
  if (!nodes.length || nodes.length > MAX_NODES) return null
  const s = NODE_PX * p.unit
  const d = nodes.map((n) => `M${n.x - s / 2} ${n.y - s / 2}h${s}v${s}h${-s}z`).join('')
  return <path d={d} fill="var(--c-paper)" stroke="var(--c-accent)" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" data-path-nodes={nodes.length} />
}

/** What a click here would do: a ring round the node that goes, or the spot one is added, with a minus or a plus beside it, as Illustrator's pointer shows; or (`cut`) the spot the Scissors cut, with a cross. */
export function NodeSign({ hit, cut, unit }: { hit: NodeHit; cut?: boolean; unit: number }) {
  const { x, y } = hit.at
  const c = { x: x + 15 * unit, y: y - 15 * unit }
  const arm = 4 * unit
  const x45 = 3 * unit
  const sign = cut ? `M${c.x - x45} ${c.y - x45}l${2 * x45} ${2 * x45}M${c.x - x45} ${c.y + x45}l${2 * x45} ${-2 * x45}` : `M${c.x - arm} ${c.y}h${2 * arm}${hit.kind === 'add' ? `M${c.x} ${c.y - arm}v${2 * arm}` : ''}`
  return (
    <g pointerEvents="none" data-node-sign={cut ? 'cut' : hit.kind}>
      <circle cx={x} cy={y} r={RING_PX * unit} fill="none" stroke="var(--c-accent)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      {hit.kind === 'add' && <rect x={x - (NODE_PX * unit) / 2} y={y - (NODE_PX * unit) / 2} width={NODE_PX * unit} height={NODE_PX * unit} fill="var(--c-accent)" />}
      <circle cx={c.x} cy={c.y} r={7.5 * unit} fill="var(--c-accent)" stroke="var(--c-paper)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      <path d={sign} fill="none" stroke="var(--c-paper)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </g>
  )
}

/** The Scissors' first cut on a filled shape, and the line to where the second would part it. */
export function CutLine({ from, to, unit }: { from: Pt; to: Pt | null; unit: number }) {
  return (
    <g pointerEvents="none" data-cut-from="">
      {to && <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--c-accent)" strokeWidth={1.5} strokeDasharray="6 3" vectorEffect="non-scaling-stroke" />}
      <circle cx={from.x} cy={from.y} r={(NODE_PX / 2 + 1) * unit} fill="var(--c-accent)" stroke="var(--c-paper)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </g>
  )
}
