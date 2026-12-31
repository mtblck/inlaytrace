/** The Select tool's box round the selection: its outlines, the scale handles and the rotate knob. */
import type { PointerEvent as RPointerEvent } from 'react'
import type { Pt } from '../../lib/pathdata'
import { angleAt, HANDLE_SET, handlePoint, type Box } from '../../lib/transform'
import { SelectedOutline } from './parts'
import type { ShownPath } from './types'
import type { CanvasDrag } from './useCanvasDrag'

/** Bounding-box handles: a square this size on screen. */
const BOX_PX = 8
/** How far above the box the rotate handle sits, on screen. */
const ROTATE_PX = 22
const CURSORS: Record<string, string> = { '-1-1': 'nwse-resize', '11': 'nwse-resize', '1-1': 'nesw-resize', '-11': 'nesw-resize', '0-1': 'ns-resize', '01': 'ns-resize', '-10': 'ew-resize', '10': 'ew-resize' }

export function BoxLayer({ box, count, selectedPaths, unit, toSvg, startDrag }: { box: Box; count: number; selectedPaths: ShownPath[]; unit: number; toSvg: (e: { clientX: number; clientY: number }) => Pt | null; startDrag: (e: RPointerEvent, d: CanvasDrag) => void }) {
  return (
          <g data-selection-box={count}>
        {selectedPaths.length > 1 &&
          selectedPaths.map((p) => <SelectedOutline key={p.id} d={p.d} />)}
        {selectedPaths.length === 1 && <SelectedOutline d={selectedPaths[0].d} />}
        <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="none" stroke="var(--c-accent)" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" pointerEvents="none" />
        {(() => {
          const top = handlePoint(box, { h: 0, v: -1 })
          const knob = { x: top.x, y: top.y - ROTATE_PX * unit }
          const centre = { x: box.x + box.w / 2, y: box.y + box.h / 2 }
          return (
            <g>
              <line x1={top.x} y1={top.y} x2={knob.x} y2={knob.y} stroke="var(--c-accent)" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />
              <circle
                cx={knob.x}
                cy={knob.y}
                r={(BOX_PX / 2 + 1) * unit}
                fill="var(--c-paper)"
                stroke="var(--c-accent)"
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
                data-rotate-handle=""
                style={{ cursor: 'grab' }}
                onPointerDown={(e) => {
                  const p = toSvg(e)
                  if (p) startDrag(e, { kind: 'rotate', centre, start: angleAt(centre, p), from: { x: e.clientX, y: e.clientY }, moved: false, last: null })
                }}
              />
            </g>
          )
        })()}
        {HANDLE_SET.map((k) => {
          const at = handlePoint(box, k)
          const s = BOX_PX * unit
          return (
            <rect
              key={`${k.h}${k.v}`}
              x={at.x - s / 2}
              y={at.y - s / 2}
              width={s}
              height={s}
              fill="var(--c-paper)"
              stroke="var(--c-accent)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
              data-box-handle={`${k.h},${k.v}`}
              style={{ cursor: CURSORS[`${k.h}${k.v}`] }}
              onPointerDown={(e) => {
                const p = toSvg(e)
                if (p) startDrag(e, { kind: 'scale', handle: k, box, grab: { x: at.x - p.x, y: at.y - p.y }, from: { x: e.clientX, y: e.clientY }, moved: false, last: null })
              }}
            />
          )
        })}
      </g>
  )
}
