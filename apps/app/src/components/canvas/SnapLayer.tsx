/** What a drag has snapped to, while it lasts: a ring on the node it landed on, and a line along each edge or center it lined up with. */
import type { GuideLine } from '../../lib/smartGuides'
import type { Pt } from '../../lib/pathdata'

export type Snapped = { at: Pt | null; lines: GuideLine[] }

export function SnapLayer({ snapped: { at, lines }, unit }: { snapped: Snapped; unit: number }) {
  const line = { stroke: 'var(--c-accent)', strokeWidth: 1, vectorEffect: 'non-scaling-stroke', pointerEvents: 'none' } as const
  return (
    <>
      {lines.map((l) => (
        <path key={`${l.axis}${l.at}`} d={l.axis === 'x' ? `M${l.at} ${l.from}V${l.to}` : `M${l.from} ${l.at}H${l.to}`} {...line} data-smart-guide={l.axis} />
      ))}
      {at && <circle cx={at.x} cy={at.y} r={6 * unit} fill="none" {...line} strokeWidth={1.5} data-snap-at="" />}
    </>
  )
}
