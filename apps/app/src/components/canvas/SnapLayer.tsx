/** What a drag has snapped to, while it lasts: a ring on the node it landed on, and a line along each edge or center it lined up with. Both have a dark edge, so they show on any fill and on the white sheet of the dark theme. */
import type { GuideLine } from '../../lib/smartGuides'
import type { Pt } from '../../lib/pathdata'

export type Snapped = { at: Pt | null; lines: GuideLine[] }

export function SnapLayer({ snapped: { at, lines }, unit }: { snapped: Snapped; unit: number }) {
  const thin = { vectorEffect: 'non-scaling-stroke' } as const
  const edge = { stroke: 'rgb(0 0 0 / 0.6)', ...thin }
  const line = { stroke: 'var(--c-accent)', ...thin }
  const ring = at && { cx: at.x, cy: at.y, r: 6 * unit }
  return (
    <g fill="none" pointerEvents="none">
      {lines.map((l) => {
        const d = l.axis === 'x' ? `M${l.at} ${l.from}V${l.to}` : `M${l.from} ${l.at}H${l.to}`
        return (
          <g key={`${l.axis}${l.at}`}>
            <path d={d} {...edge} strokeWidth={3} />
            <path d={d} {...line} strokeWidth={1} data-smart-guide={l.axis} />
          </g>
        )
      })}
      {ring && <circle {...ring} {...edge} strokeWidth={3.5} />}
      {ring && <circle {...ring} {...line} strokeWidth={1.5} data-snap-at="" />}
    </g>
  )
}
