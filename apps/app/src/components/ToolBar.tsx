/**
 * A phone's tool bar (below lg): the Edit tool's settings in a slim bar along the
 * foot of the canvas, so they are in reach while you draw, even with the panel
 * tucked away. Shape: color, and its corner radius, sides or line width; Pen: color,
 * line width, Finish and Cancel; Pencil: color, line width, smoothness; Smooth: strength, and what it did; Width: the line's width at the point in hand; Type on a path: color, and what to tap; Fill: color; Eraser: width; Magic wand: tolerance; Mirror: the mirror
 * itself. *More* opens the panel at the tool's full settings. Clean up's brush has
 * its own bar (CleanUp.tsx). On a wide screen the sidebar holds all of this.
 */
import { useEffect, useState } from 'react'
import type { WidthState } from '../state/editing/useWidth'
import type { Tool } from './Canvas'
import { editsNodes, editsPaths } from './canvas/types'
import { MAX_SIDES, MIN_SIDES, type ShapeSettings } from '../lib/draw'
import type { Axis } from '../lib/mirror'
import { MAX_TOLERANCE } from '../lib/wand'
import { actionLabel } from './toolChoices'

export type ToolBarProps = {
  tool: Tool
  shape: ShapeSettings
  onShape: (s: ShapeSettings) => void
  colour: string
  onColour: (hex: string) => void
  strokeWidth: number
  onStrokeWidth: (n: number) => void
  smoothness: number
  /** Smooth's strength, 1 to 5, and what its last stroke did. */
  strength: number
  onStrength: (n: number) => void
  smoothNote: string | null
  /** The Width tool's point in hand, and its note. */
  width: WidthState['width']
  /** What Type on a path has to say: no line where you tapped, or its font is on its way. */
  textNote: string | null
  onSmoothness: (n: number) => void
  eraserWidth: number
  onEraserWidth: (n: number) => void
  wandTolerance: number
  onWandTolerance: (n: number) => void
  penNodes: number
  onPenCommand: (kind: 'finish' | 'cancel') => void
  axis: Axis | null
  mirroring: boolean
  onMirror: () => void
  onMore: () => void
  /** Direct select: how many nodes are picked on the shape being edited (null: no shape), and what to do with them. */
  nodes?: { shape: boolean; /** What the last click on a node did, or why the node stayed. */ note: string | null; selected: number; onDelete: () => void; onOp: (op: 'smooth' | 'sharpen') => void }
}

/** The tools that have a bar. Knife has nothing to set, and Select works on what's selected; Direct select's bar acts on the picked nodes. */
export const hasToolBar = (tool: Tool) => editsNodes(tool) || editsPaths(tool) || tool === 'wand' || tool === 'pen' || tool === 'pencil' || tool === 'smooth' || tool === 'width' || tool === 'shape' || tool === 'textPath' || tool === 'fill' || tool === 'erase' || tool === 'mirror'

/** A small number box that keeps what you type while it has focus and applies each valid number. */
export function Num(p: { label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; id: string }) {
  const [text, setText] = useState(String(p.value))
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    if (!editing) setText(String(p.value))
  }, [p.value, editing])
  return (
    <label className="flex min-w-0 items-center gap-1.5" htmlFor={p.id}>
      <span className="shrink-0 text-ink-muted">{p.label}</span>
      <input
        id={p.id}
        type="number"
        inputMode="decimal"
        className="h-8 w-14 min-w-9 shrink rounded-md border border-rule bg-paper px-1.5 font-mono text-[13px]"
        min={p.min}
        max={p.max}
        step={p.step}
        value={text}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(e) => {
          setText(e.target.value)
          const n = Number(e.target.value)
          if (e.target.value !== '' && Number.isFinite(n)) p.onChange(Math.min(p.max, Math.max(p.min, n)))
        }}
      />
    </label>
  )
}

export function ToolBar(p: ToolBarProps) {
  if (!hasToolBar(p.tool)) return null
  return (
    <div className="absolute inset-x-2 bottom-2 z-10 flex h-12 items-center gap-2.5 rounded-md border border-rule bg-paper px-2.5 text-[12.5px] shadow-md lg:hidden" role="toolbar" aria-label="Tool settings" data-tool-bar={p.tool}>
      <ToolFields {...p} />
      <button className="ml-auto h-8 shrink-0 px-1.5 font-medium text-ink-muted hover:text-ink" onClick={p.onMore} data-tool-more="">
        More
      </button>
    </div>
  )
}

/** The tool's settings themselves, in a phone's bar above. */
export function ToolFields(p: Omit<ToolBarProps, 'onMore'>) {
  const colour = (label: string) => (
    <input type="color" className="size-8 shrink-0 cursor-pointer rounded border border-rule" value={p.colour} onChange={(e) => p.onColour(e.target.value)} aria-label={label} />
  )
  const set = (patch: Partial<ShapeSettings>) => p.onShape({ ...p.shape, ...patch })
  const width = <Num id="bar-stroke" label="Width" value={p.strokeWidth} min={0.5} max={500} step={0.5} onChange={p.onStrokeWidth} />
  return (
    <>
      {p.tool === 'shape' && (
        <>
          {colour('Drawing color')}
          {p.shape.kind === 'rect' && <Num id="bar-radius" label="Corners" value={p.shape.radius} min={0} max={10000} step={1} onChange={(n) => set({ radius: n })} />}
          {p.shape.kind === 'polygon' && <Num id="bar-sides" label="Sides" value={p.shape.sides} min={MIN_SIDES} max={MAX_SIDES} step={1} onChange={(n) => set({ sides: Math.round(n) })} />}
          {p.shape.kind === 'line' && width}
        </>
      )}
      {p.tool === 'pencil' && (
        <>
          {colour('Drawing color')}
          {width}
          <Num id="bar-smoothness" label="Smooth" value={p.smoothness} min={1} max={5} step={1} onChange={p.onSmoothness} />
        </>
      )}
      {p.tool === 'smooth' && (
        <>
          <Num id="bar-strength" label="Strength" value={p.strength} min={1} max={5} step={1} onChange={p.onStrength} />
          <span className="line-clamp-2 min-w-0 leading-tight text-ink-muted" role="status">
            {p.smoothNote}
          </span>
        </>
      )}
      {p.tool === 'textPath' && (
        <>
          {colour('Text color')}
          <span className="line-clamp-2 min-w-0 leading-tight text-ink-muted" role="status">
            {p.textNote ?? 'Tap a line or a shape’s edge'}
          </span>
        </>
      )}
      {p.tool === 'width' && (
        <>
          {p.width.point && (
            <>
              <Num id="bar-width" label="Width" value={Math.round((p.width.point.l + p.width.point.r) * 100) / 100} min={0} max={5000} step={0.5} onChange={(n) => p.width.set(null, n)} />
              <button className="btn h-8 shrink-0 px-2.5" onClick={p.width.removePoint} title="Take this width point out">
                Remove
              </button>
            </>
          )}
          {/* With a point in hand there's no room beside it: above the bar, if it says more than what was just seen. */}
          <span
            className={!p.width.point ? 'line-clamp-2 min-w-0 leading-tight text-ink-muted' : p.width.loud ? 'pointer-events-none absolute inset-x-0 bottom-full mb-1.5 rounded-md border border-rule bg-paper px-2.5 py-1.5 shadow-md' : 'sr-only'}
            role="status"
          >
            {p.width.note ?? 'Drag out from a line to widen it'}
          </span>
        </>
      )}
      {p.tool === 'pen' && (
        <>
          {colour('Drawing color')}
          {width}
          {/* A click that edited a path: what it did, in the place of two buttons with nothing to do yet. */}
          <span className={p.penNodes || !p.nodes?.note ? 'sr-only' : 'min-w-0 truncate text-ink-muted'} role="status">
            {(!p.penNodes && p.nodes?.note) || ''}
          </span>
          {(p.penNodes > 0 || !p.nodes?.note) && (
            <>
              <button className="btn h-8 shrink-0 px-2.5" onClick={() => p.onPenCommand('finish')} disabled={p.penNodes < 2} title="End the path here, as a line">
                Finish
              </button>
              <button className="btn h-8 shrink-0 px-2.5" onClick={() => p.onPenCommand('cancel')} disabled={p.penNodes < 1} title="Drop the path you’re drawing">
                Cancel
              </button>
            </>
          )}
        </>
      )}
      {p.tool === 'fill' && (
        <>
          {colour('Fill tool color')}
          <span className="num min-w-0 truncate">{p.colour}</span>
        </>
      )}
      {editsPaths(p.tool) && (
        <span className="min-w-0 truncate text-ink-muted" role="status">
          {p.nodes?.note ? p.nodes.note : p.tool === 'scissors' ? 'Tap an outline to cut it there' : p.tool === 'addNode' ? 'Tap an outline to add a node' : 'Tap a node to take it out'}
        </span>
      )}
      {editsNodes(p.tool) &&
        p.nodes &&
        (p.nodes.selected ? (
          <>
            <button className="btn h-8 shrink-0 px-2.5" onClick={p.nodes.onDelete} title="Take the node out and re-fit the curve across it" data-bar-delete-node="">
              {p.nodes.selected === 1 ? 'Delete node' : `Delete ${p.nodes.selected}`}
            </button>
            <button className="btn h-8 shrink-0 px-2.5" onClick={() => p.nodes!.onOp('smooth')}>
              Smooth
            </button>
            <button className="btn h-8 shrink-0 px-2.5" onClick={() => p.nodes!.onOp('sharpen')}>
              Sharpen
            </button>
          </>
        ) : (
          <span className="min-w-0 truncate text-ink-muted">{p.nodes.shape ? 'Tap a node to show its handles' : 'Tap a shape to show its nodes'}</span>
        ))}
      {p.tool === 'wand' && <Num id="bar-wand" label="Tolerance" value={p.wandTolerance} min={0} max={MAX_TOLERANCE} step={1} onChange={p.onWandTolerance} />}
      {p.tool === 'erase' && <Num id="bar-eraser" label="Eraser width" value={p.eraserWidth} min={1} max={500} step={1} onChange={p.onEraserWidth} />}
      {p.tool === 'mirror' && p.axis && (
        <button className="btn btn-primary h-8 min-w-0 truncate px-3" onClick={p.onMirror} disabled={p.mirroring}>
          {p.mirroring ? 'Mirroring…' : actionLabel(p.axis)}
        </button>
      )}
    </>
  )
}
