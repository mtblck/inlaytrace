import { useEffect, useState, type ReactNode } from 'react'
import type { Tool } from './Canvas'
import type { Arrange } from '../lib/doc'
import type { BooleanOp } from '../lib/boolean'
import { MAX_ORDER, MIN_ORDER, sameAxis, type Axis, type MirrorAxis, type TurnAxis } from '../lib/mirror'
import { MAX_SIDES, MIN_SIDES, type ShapeKind, type ShapeSettings } from '../lib/draw'
import type { Box } from '../lib/transform'
import type { AlignHow, DistributeHow } from '../lib/align'
import type { SnapSettings } from '../lib/snap'
import { Section } from './Controls'
import { ALT, MOD, SHIFT } from './Shortcuts'
import { TOOL_LABEL } from './Workspace'

/** The Pen and Shape tools' settings (#210): what shape, its colour (shared with Fill) and a line's width. */
export type DrawProps = {
  shape: ShapeSettings
  onShape: (s: ShapeSettings) => void
  strokeWidth: number
  onStrokeWidth: (w: number) => void
  colour: string
  onColour: (hex: string) => void
  /** Colours in the drawing, offered as swatches. */
  inks: string[]
  /** Arm the eyedropper for the drawing colour; `picking` while it is. */
  onPick: () => void
  picking: boolean
  /** How many nodes the Pen has down, and the panel's Finish and Cancel for it. */
  penNodes: number
  onPenCommand: (kind: 'finish' | 'cancel') => void
}

/** The Eraser's and the Knife's settings (#211): the Eraser's width, and why the last drag changed nothing. */
export type CutProps = { eraserWidth: number; onEraserWidth: (w: number) => void; error: string | null; note?: string | null; selected: number; busy: boolean }

type Props = {
  /** The Fill tool's colour and messages (components/Shapes.tsx), shown while it's the tool. */
  fillFields?: ReactNode
  /** The Gradient tool's fields (components/Gradient.tsx). */
  gradientFields?: ReactNode
  draw?: DrawProps
  cut?: CutProps
  /** The rail's tool (components/Workspace.tsx); the panel shows its properties. */
  tool: Tool
  detached: boolean
  /** `nodes` counts the edited shape's nodes; `selectedNodes` those picked with the Nodes tool. */
  selection: { key: string; shapes: number; nodes: number; selectedNodes: number; box: Box | null } | null
  onDeleteSelection: () => void
  /** Group the selection, ungroup it, or change its paint order. `grouped`: the selection includes a group. */
  onGroup: () => void
  onUngroup: () => void
  /** Split the selected shapes that draw separate areas into a shape per area; missing when none does. */
  onBreakApart?: () => void
  /** Group by object (#195), for the whole drawing, and what it last found. */
  onGroupObjects?: () => void
  /** Align and distribute the selection (#213), and snapping for drags. */
  onAlign?: (how: AlignHow) => void
  onDistribute?: (how: DistributeHow) => void
  snapping?: SnapSettings
  onSnapping?: (s: SnapSettings) => void
  objectsNote?: string | null
  onArrange: (how: Arrange) => void
  /** Unite, Subtract, Intersect or Divide the selection; resolves to why it couldn't, or null. */
  onCombine: (op: BooleanOp) => Promise<string | null>
  grouped: boolean
  /** One typed field of the bounds; `lock` keeps W and H in proportion. Changes in one field undo together. */
  onBox: (field: keyof Box, value: number, lock: boolean) => void
  onBoxDone: () => void
  /** Smooth, sharpen or round every selected node (Nodes tool). */
  onNodeOp: (op: 'smooth' | 'sharpen' | 'round', radius?: number) => void
  /** Shared edges (#212): whether a node moved on an edge two shapes share moves in both. */
  shareEdges?: boolean
  /** Why Delete left some selected nodes (shapes meet there). */
  nodeNote?: string | null
  onShareEdges?: (on: boolean) => void
  /** Nodes in the selected shapes now, and after simplifying at a tolerance; null when too many shapes to count instantly. */
  selectionNodes: number | null
  simplifyPreview: (tolerance: number) => number | null
  onSimplify: (tolerance: number) => void
  /** Rotate the selection about its centre, clockwise, in degrees. */
  onRotate: (degrees: number) => void
  /** Open Clean up zoomed on the selection, to fix the pixels it was traced from (#208); absent for an SVG opened to edit. */
  onFixInImage?: () => void
  axis: Axis
  width: number
  height: number
  onAxis: (axis: Axis) => void
  /** Stroked lines (Centerline, Outline art) can't be mirrored: the booleans work on filled areas, so the tool is off. */
  strokes: boolean
  /** The symmetry found in the image, if any is likely, with the share of the drawing that matches it. */
  detected: (Axis & { score: number }) | null
  mirroring: boolean
  mirrorError: string | null
  onMirror: () => void
}

const mod = MOD === '⌘' ? '⌘' : 'Ctrl+'

/**
 * Editing on top of the trace. Select moves and scales whole shapes; Nodes
 * reshapes one shape node by node; Mirror keeps one half and reflects it, or
 * one slice of a turn and repeats it. The first shape edit detaches the drawing
 * from the trace, which the note at the bottom says plainly, because it changes
 * what a trace setting does next.
 */
export function EditPanel(p: Props) {
  const axis = p.axis

  return (
    <Section title={TOOL_LABEL[p.tool]} row="tool" tool>
      {p.tool === 'select' && (
        <div className="space-y-2">
          {p.selection ? (
            <>
              <p className="field-hint">
                {p.selection.shapes === 1 ? '1 shape' : `${p.selection.shapes} shapes`} selected. Drag to move, drag a square to scale (⇧ in proportion, ⌥ from the center). Arrows nudge.
              </p>
              {/* Keyed to the selection, so a half-typed value never carries over to other shapes. */}
              {p.selection.box && <BoxFields key={p.selection.key} box={p.selection.box} onBox={p.onBox} onDone={p.onBoxDone} />}
              <RotateFields onRotate={p.onRotate} />
              <ArrangeFields shapes={p.selection.shapes} grouped={p.grouped} onGroup={p.onGroup} onUngroup={p.onUngroup} onBreakApart={p.onBreakApart} onArrange={p.onArrange} />
              {p.onAlign && p.onDistribute && <AlignFields onAlign={p.onAlign} onDistribute={p.onDistribute} />}
              {p.snapping && p.onSnapping && <SnapFields value={p.snapping} onChange={p.onSnapping} />}
              <CombineFields key={`combine-${p.selection.key}`} shapes={p.selection.shapes} onCombine={p.onCombine} />
              <SimplifyFields key={`simplify-${p.selection.key}`} now={p.selectionNodes} preview={p.simplifyPreview} onSimplify={p.onSimplify} shared={p.shareEdges !== false} />
              {p.onFixInImage && (
                <div className="space-y-1">
                  <button className="btn w-full" onClick={p.onFixInImage} title="Open Clean up zoomed on this, to fix the pixels it was traced from (F)">
                    Fix in image
                  </button>
                  <p className="field-hint">A ragged edge or a gap is often quicker to fix in the pixels. Leaving Clean up traces again.</p>
                </div>
              )}
              <button className="btn w-full" onClick={p.onDeleteSelection}>
                {p.selection.shapes === 1 ? 'Delete shape' : `Delete ${p.selection.shapes} shapes`}
              </button>
            </>
          ) : (
            <p className="field-hint">Click a shape to select it, ⇧-click to add more, or drag round shapes from empty space. Double-click a shape to edit its nodes.</p>
          )}
          {p.onGroupObjects && (
            <div className="space-y-1">
              <button className="btn w-full" onClick={p.onGroupObjects} title="Put each set of touching shapes (each icon on a sheet, each sticker) in a group of its own" data-group-objects="">
                Group by object
              </button>
              <p className="field-hint">Groups the whole drawing: shapes that touch, or sit close like the letters of a word, become one group. The background stays apart.</p>
              <p className="field-hint text-ink" role="status" data-objects-note="">
                {p.objectsNote ?? ''}
              </p>
            </div>
          )}
        </div>
      )}

      {p.tool === 'nodes' && (
        <div className="space-y-2">
          {p.selection ? (
            <>
              <p className="field-hint">
                Click a node to select it and show its handles. Drag a square to move a node, a dot to bend its curve; the other handle follows on smooth nodes (hold ⌥
                to bend one on its own). Drag around nodes to select several; double-click the outline to add one. Deleting a node re-fits the curve across it.{' '}
                {p.selection.nodes} nodes{p.selection.selectedNodes > 1 ? `, ${p.selection.selectedNodes} selected` : ''}.
              </p>
              {p.selection.selectedNodes > 0 && <NodeActions count={p.selection.selectedNodes} onOp={p.onNodeOp} />}
              {p.onShareEdges && (
                <label className="flex items-center gap-1.5 text-[12.5px] text-ink-muted" title="Shapes traced side by side share their edge: move it in both, so no gap opens">
                  <input type="checkbox" className="accent-[var(--c-accent)]" checked={!!p.shareEdges} onChange={(e) => p.onShareEdges!(e.target.checked)} data-share-edges="" />
                  Move shared edges with neighbors
                </label>
              )}
              {p.snapping && p.onSnapping && <SnapFields value={p.snapping} onChange={p.onSnapping} />}
              <button className="btn w-full" onClick={p.onDeleteSelection}>
                {p.selection.selectedNodes === 0 ? 'Delete shape' : p.selection.selectedNodes === 1 ? 'Delete node' : `Delete ${p.selection.selectedNodes} nodes`}
              </button>
              <p className="field-hint text-ink" role="status" data-node-note="">
                {p.nodeNote ?? ''}
              </p>
            </>
          ) : (
            <p className="field-hint">Click a shape to show its nodes, then a node to show its handles. Esc to deselect.</p>
          )}
        </div>
      )}

      {p.tool === 'fill' && p.fillFields}
      {p.tool === 'gradient' && p.gradientFields}
      {(p.tool === 'pen' || p.tool === 'shape') && p.draw && <DrawFields tool={p.tool} {...p.draw} />}
      {(p.tool === 'erase' || p.tool === 'knife') && p.cut && <CutFields tool={p.tool} {...p.cut} />}

      {p.tool === 'mirror' && (
        <div className="space-y-3">
          {p.detected && <Detected detected={p.detected} current={axis} onUse={() => p.onAxis(withoutScore(p.detected!))} />}
          <Choice
            label="Axis"
            value={axis.orientation}
            options={AXIS_CHOICES}
            onChange={(o) => p.onAxis(axisFor(o, axis, p.width, p.height))}
          />
          {axis.orientation === 'rotation' ? (
            <TurnFields axis={axis} width={p.width} height={p.height} onAxis={p.onAxis} />
          ) : (
            <MirrorFields axis={axis} width={p.width} height={p.height} onAxis={p.onAxis} />
          )}
          <button className="btn btn-primary w-full" onClick={p.onMirror} disabled={p.mirroring}>
            {p.mirroring ? 'Mirroring…' : actionLabel(axis)}
          </button>
          {p.mirrorError && (
            <p role="alert" className="text-[12.5px] text-accent">
              {p.mirrorError}
            </p>
          )}
          <p className="field-hint">Check the result against the original in the Difference view; Undo puts it back.</p>
        </div>
      )}

      {p.detached && (
        <p className="field-hint mt-3 border-t border-rule-soft pt-3">
          Shapes edited. Changing a trace setting will ask before replacing them.
        </p>
      )}
    </Section>
  )
}

function Choice<T extends string>(props: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="space-y-1.5">
      <span className="field-label">{props.label}</span>
      <div role="radiogroup" aria-label={props.label} className={`grid ${props.options.length === 3 ? 'grid-cols-3' : 'grid-cols-2'} gap-px overflow-hidden rounded-md border border-rule bg-rule`}>
        {props.options.map(([v, l]) => (
          <button
            key={v}
            role="radio"
            aria-checked={props.value === v}
            onClick={() => props.onChange(v)}
            className={`py-1.5 text-[13px] ${props.value === v ? 'bg-paper font-medium text-accent' : 'bg-paper-sunk text-ink hover:bg-paper'}`}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}

const round = (n: number) => Math.round(n * 100) / 100

const SHIFT_HINT = `${SHIFT} makes it square, a circle or a 45° line; ${ALT} draws it from the center.`
/** The Eraser's and the Knife's fields (#211). */
function CutFields(p: CutProps & { tool: 'erase' | 'knife' }) {
  const on = p.selected ? 'the selected shapes' : 'any shape (select some to keep it to those)'
  return (
    <div className="space-y-3" data-cut-fields={p.tool}>
      <p className="field-hint">
        {p.tool === 'erase'
          ? `Drag to rub out part of ${on}. A shape you rub out entirely is deleted. Lines are left alone.`
          : `Drag a line right through ${on} to cut it into pieces that keep its color. ${SHIFT} keeps the line to 45°. A cut that stops inside a shape leaves it whole; one across a loop slits it, and a second cut frees the piece between.`}
      </p>
      {p.tool === 'erase' && <AxisNumber id="eraser-width" label="Eraser width" value={p.eraserWidth} min={1} max={500} step={1} onChange={p.onEraserWidth} />}
      <p className="text-[12.5px] text-ink-muted" role="status">
        {p.busy ? (p.tool === 'erase' ? 'Erasing…' : 'Cutting…') : p.tool === 'knife' && p.note ? <span data-cut-note="">{p.note}</span> : ''}
      </p>
      {p.error && (
        <p role="alert" className="text-[12.5px] text-accent" data-cut-error="">
          {p.error}
        </p>
      )}
    </div>
  )
}

export const SHAPE_KINDS: [ShapeKind, string][] = [
  ['rect', 'Rectangle'],
  ['ellipse', 'Ellipse'],
  ['polygon', 'Polygon'],
  ['line', 'Line'],
]

/** The Pen and Shape tools' fields (#210). */
function DrawFields(p: DrawProps & { tool: 'pen' | 'shape' }) {
  const swatches = [...new Set(p.inks.map((h) => h.toLowerCase()))].slice(0, 16)
  const set = (patch: Partial<ShapeSettings>) => p.onShape({ ...p.shape, ...patch })
  const lines = p.tool === 'pen' || p.shape.kind === 'line'
  return (
    <div className="space-y-3" data-draw-fields={p.tool}>
      <p className="field-hint">
        {p.tool === 'pen'
          ? 'Click to put down corners, drag to pull out a curve. Click the first node to close the shape (filled), or press Enter or Esc to end it as a line. Backspace takes back a node.'
          : `Drag to draw. ${SHIFT_HINT} The new shape goes just above the selected one.`}
      </p>
      {p.tool === 'pen' && (
        // For a Pen without a keyboard: what Enter (or Esc) and Backspace-all do. Always there, so focus
        // stays put when a press ends the path and the buttons turn off.
        <div className="grid grid-cols-2 gap-2">
          <button className="btn" onClick={() => p.onPenCommand('finish')} disabled={p.penNodes < 2} title="End the path here, as a line (Enter)">
            Finish line
          </button>
          <button className="btn" onClick={() => p.onPenCommand('cancel')} disabled={p.penNodes < 1} title="Drop the path you’re drawing">
            Cancel
          </button>
        </div>
      )}
      {p.tool === 'shape' && (
        <>
          <div className="space-y-1.5">
            <span className="field-label">Shape</span>
            <div role="radiogroup" aria-label="Shape" className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-rule bg-rule">
              {SHAPE_KINDS.map(([v, l]) => (
                <button
                  key={v}
                  role="radio"
                  aria-checked={p.shape.kind === v}
                  onClick={() => set({ kind: v })}
                  className={`py-1.5 text-[13px] ${p.shape.kind === v ? 'bg-paper font-medium text-accent' : 'bg-paper-sunk text-ink hover:bg-paper'}`}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
          {p.shape.kind === 'rect' && <AxisNumber id="shape-radius" label="Corner radius" value={p.shape.radius} min={0} max={10000} step={1} onChange={(n) => set({ radius: n })} />}
          {p.shape.kind === 'polygon' && <AxisNumber id="shape-sides" label="Sides" value={p.shape.sides} min={MIN_SIDES} max={MAX_SIDES} step={1} onChange={(n) => set({ sides: Math.round(n) })} />}
        </>
      )}
      {lines && <AxisNumber id="draw-stroke" label="Line width" value={p.strokeWidth} min={0.5} max={500} step={0.5} onChange={p.onStrokeWidth} />}
      <div className="flex items-center gap-2">
        <input type="color" className="size-8 shrink-0 cursor-pointer rounded border border-rule" value={p.colour} onChange={(e) => p.onColour(e.target.value)} aria-label="Drawing color" />
        <span className="num grow text-[13px]">{p.colour}</span>
        <button className={`btn ${p.picking ? 'text-accent' : ''}`} onClick={p.onPick} aria-pressed={p.picking} title="Pick the color from the original image">
          Pick
        </button>
      </div>
      {swatches.length > 0 && (
        <div className="flex flex-wrap gap-1" role="group" aria-label="Draw with a color from the drawing">
          {swatches.map((hex) => (
            <button
              key={hex}
              className={`size-6 rounded border ${hex === p.colour.toLowerCase() ? 'border-ink ring-1 ring-ink' : 'border-rule'}`}
              style={{ background: hex }}
              title={hex}
              aria-label={`Draw with ${hex}`}
              aria-pressed={hex === p.colour.toLowerCase()}
              onClick={() => p.onColour(hex)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * X, Y, W and H of the selection's bounds, in pixels of the trace. Each field
 * keeps what you type while it has focus, so a half-typed number never
 * reshapes the drawing; it applies as you type valid numbers and undoes as one
 * step per field.
 */
function BoxFields({ box, onBox, onDone }: { box: Box; onBox: (k: keyof Box, v: number, lock: boolean) => void; onDone: () => void }) {
  const [lock, setLock] = useState(false)
  const set = (k: keyof Box, v: number) => {
    if (!Number.isFinite(v)) return
    if ((k === 'w' || k === 'h') && v <= 0) return
    onBox(k, v, lock)
  }
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
        {(['x', 'y', 'w', 'h'] as const).map((k) => (
          <NumberField key={k} label={k.toUpperCase()} value={round(box[k])} onValue={(v) => set(k, v)} onDone={onDone} />
        ))}
      </div>
      <label className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
        <input type="checkbox" className="accent-[var(--c-accent)]" checked={lock} onChange={(e) => setLock(e.target.checked)} />
        Keep proportions
      </label>
    </div>
  )
}

function NumberField({ label, value, onValue, onDone }: { label: string; value: number; onValue: (v: number) => void; onDone: () => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <label className="flex items-center gap-2">
      <span className="field-label w-3 shrink-0">{label}</span>
      <input
        type="number"
        step="any"
        aria-label={{ X: 'X position', Y: 'Y position', W: 'Width', H: 'Height' }[label]}
        className="w-full min-w-0 rounded-md border border-rule bg-paper px-2 py-1 font-mono text-[13px]"
        value={draft ?? String(value)}
        onChange={(e) => {
          setDraft(e.target.value)
          if (e.target.value.trim() !== '') onValue(Number(e.target.value))
        }}
        onBlur={() => {
          setDraft(null)
          onDone()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        }}
      />
    </label>
  )
}

/** Smooth, Sharpen and Round for the selected nodes. */
function NodeActions({ count, onOp }: { count: number; onOp: (op: 'smooth' | 'sharpen' | 'round', radius?: number) => void }) {
  const [draft, setDraft] = useState('4')
  const radius = Number(draft) > 0 ? Number(draft) : 0
  const what = count === 1 ? 'the node' : `the ${count} nodes`
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-1.5">
        <button className="btn" onClick={() => onOp('smooth')} title={`Give ${what} two handles in line, so the curve passes through smoothly`}>
          Smooth
        </button>
        <button className="btn" onClick={() => onOp('sharpen')} title={`Drop the handles of ${what}, making a sharp point`}>
          Sharpen
        </button>
      </div>
      <div className="flex items-center gap-1.5">
        <button className="btn flex-1" onClick={() => onOp('round', radius)} disabled={!radius} title={`Replace ${what} with a rounded corner (smooth nodes and open ends are left alone)`}>
          Round corner
        </button>
        <label className="flex items-center gap-1 text-[12.5px] text-ink-muted">
          <input
            type="number"
            min={0.5}
            step={0.5}
            aria-label="Corner radius"
            className="w-16 rounded-md border border-rule bg-paper px-1.5 py-1 font-mono text-[12.5px]"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          px
        </label>
      </div>
    </div>
  )
}

/** Rotate by a typed angle, or a quarter turn either way. Shift snaps the canvas handle to 15°. */
function RotateFields({ onRotate }: { onRotate: (deg: number) => void }) {
  const [angle, setAngle] = useState(15)
  const btn = 'btn h-8 px-1.5 text-[12.5px] whitespace-nowrap'
  return (
    <div className="space-y-1">
      <span className="field-label">Rotate</span>
      <div className="grid grid-cols-[auto_auto_1fr_auto] items-center gap-1.5">
        <button className={btn} onClick={() => onRotate(-90)} aria-label="Rotate 90° counterclockwise" title="Rotate 90° counterclockwise">
          ↺ 90°
        </button>
        <button className={btn} onClick={() => onRotate(90)} aria-label="Rotate 90° clockwise" title="Rotate 90° clockwise">
          ↻ 90°
        </button>
        <label className="flex min-w-0 items-center gap-1 text-[12.5px] text-ink-muted">
          <input
            type="number"
            step="any"
            aria-label="Rotation angle"
            className="w-full min-w-0 rounded-md border border-rule bg-paper px-1.5 py-1 font-mono text-[12.5px]"
            value={angle}
            onChange={(e) => {
              const v = Number(e.target.value)
              if (Number.isFinite(v)) setAngle(v)
            }}
            onKeyDown={(e) => e.key === 'Enter' && onRotate(angle)}
          />
          °
        </label>
        <button className={btn} onClick={() => onRotate(angle)} title="Rotate clockwise by this angle (negative turns counterclockwise). Or drag the round handle above the box; ⇧ snaps to 15°.">
          Apply
        </button>
      </div>
    </div>
  )
}

/** Re-fit the selection with fewer nodes. Shows the count before and after, when that's quick to work out. */
function SimplifyFields({ now, preview, onSimplify, shared }: { now: number | null; preview: (t: number) => number | null; onSimplify: (t: number) => void; shared: boolean }) {
  const [tolerance, setTolerance] = useState(1)
  // Worked out once things settle, not on every render: during a drag the
  // selection changes on every pointer move.
  const [after, setAfter] = useState<number | null>(null)
  useEffect(() => {
    setAfter(null)
    const t = setTimeout(() => setAfter(preview(tolerance)), 250)
    return () => clearTimeout(t)
  }, [preview, tolerance])
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between">
        <label htmlFor="simplify-tol" className="field-label">
          Simplify
        </label>
        <span className="num">±{tolerance.toFixed(2)} px</span>
      </div>
      <input id="simplify-tol" type="range" min={0.25} max={4} step={0.25} value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} className="w-full accent-[var(--c-accent)]" />
      <button className="btn w-full" onClick={() => onSimplify(tolerance)} disabled={now !== null && after !== null && after >= now}>
        {now !== null && after !== null ? (after < now ? `Simplify: ${now} → ${after} nodes` : `Already as simple (${now} nodes)`) : 'Simplify'}
      </button>
      <p className="field-hint">
        {shared
          ? 'An edge shared with a neighboring shape is re-fitted once, in both, so they still meet exactly.'
          : 'Neighboring shapes no longer share the simplified edges exactly (Move shared edges is off).'}
      </p>
    </div>
  )
}

/** The axis after choosing an orientation: centered on the drawing, keeping the side kept where it can. */
export function axisFor(o: Axis['orientation'], axis: Axis, width: number, height: number): Axis {
  return o === 'rotation'
    ? { orientation: 'rotation', cx: width / 2, cy: height / 2, order: 4 }
    : { orientation: o, position: (o === 'vertical' ? width : height) / 2, keep: axis.orientation === 'rotation' ? 'start' : axis.keep }
}

/** Mirror's axis choices, as the panel names them. */
export const AXIS_CHOICES: [Axis['orientation'], string][] = [
  ['vertical', 'Vertical'],
  ['horizontal', 'Horizontal'],
  ['rotation', 'Turn'],
]

const withoutScore = ({ score: _, ...axis }: Axis & { score: number }): Axis => axis as Axis

export function actionLabel(axis: Axis) {
  if (axis.orientation === 'rotation') return `Repeat the top slice ${axis.order} times`
  const v = axis.orientation === 'vertical'
  return `Mirror ${v ? (axis.keep === 'start' ? 'left onto right' : 'right onto left') : axis.keep === 'start' ? 'top onto bottom' : 'bottom onto top'}`
}

function describe(axis: Axis) {
  if (axis.orientation === 'rotation') return `repeats ${axis.order} times round (${axis.cx}, ${axis.cy})`
  return `mirrors across a ${axis.orientation} axis at ${axis.orientation === 'vertical' ? 'x' : 'y'} = ${axis.position}`
}

/** What the image looks like it has, and a way back to it after changing the axis. */
function Detected({ detected, current, onUse }: { detected: Axis & { score: number }; current: Axis; onUse: () => void }) {
  const using = sameAxis(detected, current)
  return (
    <div className="rounded-md border border-rule-soft bg-paper-sunk px-3 py-2 text-[12.5px]" data-detected="">
      <p>
        The image {describe(detected)}: {Math.floor(detected.score * 100)}% of it matches.
      </p>
      {!using && (
        <button className="mt-1 text-ink-muted underline hover:text-ink" onClick={onUse}>
          Use this axis
        </button>
      )}
    </div>
  )
}

function AxisNumber(props: { id: string; label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; action?: [string, () => void] }) {
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor={props.id} className="field-label">
          {props.label}
        </label>
        {props.action && (
          <button className="text-[12.5px] text-ink-muted hover:text-ink" onClick={props.action[1]}>
            {props.action[0]}
          </button>
        )}
      </div>
      <input
        id={props.id}
        type="number"
        className="mt-1 w-full rounded-md border border-rule bg-paper px-2 py-1.5 font-mono text-[13px]"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => {
          const n = Number(e.target.value)
          if (e.target.value !== '' && Number.isFinite(n)) props.onChange(Math.min(props.max, Math.max(props.min, n)))
        }}
      />
    </div>
  )
}

function MirrorFields({ axis, width, height, onAxis }: { axis: MirrorAxis; width: number; height: number; onAxis: (a: Axis) => void }) {
  const v = axis.orientation === 'vertical'
  const max = v ? width : height
  const set = (patch: Partial<MirrorAxis>) => onAxis({ ...axis, ...patch })
  return (
    <>
      <Choice
        label="Keep"
        value={axis.keep}
        options={
          v
            ? [
                ['start', 'Left'],
                ['end', 'Right'],
              ]
            : [
                ['start', 'Top'],
                ['end', 'Bottom'],
              ]
        }
        onChange={(k) => set({ keep: k })}
      />
      <div>
        <AxisNumber id="axis-pos" label="Position" value={axis.position} min={0} max={max} step={0.5} onChange={(n) => set({ position: n })} action={['Center', () => set({ position: max / 2 })]} />
        <p className="field-hint mt-1">Drag the dashed line on the canvas, or type a position. The faded side gets replaced.</p>
      </div>
    </>
  )
}

function TurnFields({ axis, width, height, onAxis }: { axis: TurnAxis; width: number; height: number; onAxis: (a: Axis) => void }) {
  const set = (patch: Partial<TurnAxis>) => onAxis({ ...axis, ...patch })
  return (
    <>
      <AxisNumber id="turn-order" label="Repeats" value={axis.order} min={MIN_ORDER} max={MAX_ORDER} step={1} onChange={(n) => set({ order: Math.round(n) })} />
      <div>
        <div className="grid grid-cols-2 gap-2">
          <AxisNumber id="turn-x" label="Center x" value={axis.cx} min={0} max={width} step={0.5} onChange={(n) => set({ cx: n })} />
          <AxisNumber id="turn-y" label="Center y" value={axis.cy} min={0} max={height} step={0.5} onChange={(n) => set({ cy: n })} />
        </div>
        <p className="field-hint mt-1">Drag the dot on the canvas to move the center. Inside the circle, the slice pointing up is kept and the faded rest is replaced by copies of it. Outside the circle stays as it is.</p>
      </div>
    </>
  )
}

/**
 * Pathfinder-style booleans on two or more filled shapes. The back shape (lowest
 * in paint order) keeps its colour; Subtract cuts the front shapes out of it;
 * Divide keeps every overlap as its own piece. Keyed to the selection, so an
 * error clears when it changes.
 */
function CombineFields(p: { shapes: number; onCombine: (op: BooleanOp) => Promise<string | null> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (op: BooleanOp) => {
    setBusy(true)
    setError(await p.onCombine(op))
    setBusy(false)
  }
  return (
    <div className="space-y-1.5" data-combine="">
      <span className="field-label">Combine</span>
      <div className="grid grid-cols-4 gap-1" role="group" aria-label="Combine">
        {(
          [
            ['unite', 'Unite', 'Join the shapes into one, in the back shape’s color'],
            ['subtract', 'Subtract', 'Cut the front shapes out of the back one'],
            ['intersect', 'Intersect', 'Keep only where every shape overlaps'],
            ['divide', 'Divide', 'Split into pieces at every edge, each in the color on top'],
          ] as const
        ).map(([op, label, hint]) => (
          <button key={op} className="btn h-7 px-1 text-[12px]" disabled={p.shapes < 2 || busy} onClick={() => void run(op)} title={hint}>
            {label}
          </button>
        ))}
      </div>
      {p.shapes < 2 && <p className="field-hint">Select two or more shapes to combine them.</p>}
      {error && (
        <p role="alert" className="text-[12.5px] text-accent">
          {error}
        </p>
      )}
    </div>
  )
}

/** Align and distribute (#213): on the selection's bounds, or the drawing's for one shape or group. */
function AlignFields(p: { onAlign: (how: AlignHow) => void; onDistribute: (how: DistributeHow) => void }) {
  const align: [AlignHow, string, string][] = [
    ['left', 'Left', 'Align left edges'],
    ['centre', 'Center', 'Align centers, side to side'],
    ['right', 'Right', 'Align right edges'],
    ['top', 'Top', 'Align top edges'],
    ['middle', 'Middle', 'Align middles, top to bottom'],
    ['bottom', 'Bottom', 'Align bottom edges'],
  ]
  return (
    <div className="space-y-1.5">
      <span className="field-label">Align</span>
      <div className="grid grid-cols-3 gap-1" role="group" aria-label="Align">
        {align.map(([how, label, title]) => (
          <button key={how} className="btn h-7 px-1 text-[12px]" onClick={() => p.onAlign(how)} title={`${title} (one shape or group: to the drawing)`} data-align={how}>
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1" role="group" aria-label="Distribute">
        <button className="btn h-7 px-1 text-[12px]" onClick={() => p.onDistribute('horizontal')} title="Even gaps side to side (three or more)" data-distribute="horizontal">
          Space across
        </button>
        <button className="btn h-7 px-1 text-[12px]" onClick={() => p.onDistribute('vertical')} title="Even gaps top to bottom (three or more)" data-distribute="vertical">
          Space down
        </button>
      </div>
    </div>
  )
}

/** Snapping for drags (#213), remembered on this device. */
function SnapFields(p: { value: SnapSettings; onChange: (s: SnapSettings) => void }) {
  return (
    <div className="space-y-1" title={`Hold ${mod === '⌘' ? '⌘' : 'Ctrl'} while dragging to turn snapping off`}>
      <span className="field-label">Snap</span>
      <label className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
        <input type="checkbox" className="accent-[var(--c-accent)]" checked={p.value.nodes} onChange={(e) => p.onChange({ ...p.value, nodes: e.target.checked })} data-snap-nodes="" />
        To nodes
      </label>
      <label className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
        <input type="checkbox" className="accent-[var(--c-accent)]" checked={p.value.grid} onChange={(e) => p.onChange({ ...p.value, grid: e.target.checked })} data-snap-grid="" />
        To whole pixels
      </label>
    </div>
  )
}

/**
 * Group and paint order. A group selects as one and exports as a <g>. Break
 * apart splits a shape that draws separate areas (a compound path) into a
 * shape per area; it's off unless the selection has one.
 */
function ArrangeFields(p: { shapes: number; grouped: boolean; onGroup: () => void; onUngroup: () => void; onBreakApart?: () => void; onArrange: (how: Arrange) => void }) {
  const k = mod === '⌘' ? '⌘' : 'Ctrl+'
  const sk = mod === '⌘' ? '⇧⌘' : 'Ctrl+Shift+'
  return (
    <div className="space-y-1.5">
      <span className="field-label">Arrange</span>
      <div className="grid grid-cols-3 gap-1">
        <button className="btn h-7 px-1 text-[12.5px]" disabled={p.shapes < 2} onClick={p.onGroup} title={`Group (${k}G)`}>
          Group
        </button>
        <button className="btn h-7 px-1 text-[12.5px]" disabled={!p.grouped} onClick={p.onUngroup} title={`Ungroup (${sk}G)`}>
          Ungroup
        </button>
        <button
          className="btn h-7 px-1 text-[12.5px]"
          disabled={!p.onBreakApart}
          onClick={p.onBreakApart}
          title="Break apart: make each separate area of the selected shapes a shape of its own"
          data-break-apart=""
        >
          Break apart
        </button>
      </div>
      <div className="grid grid-cols-4 gap-1" role="group" aria-label="Paint order">
        {(
          [
            ['back', 'To back', `${sk}[`],
            ['backward', 'Back', `${k}[`],
            ['forward', 'Forward', `${k}]`],
            ['front', 'To front', `${sk}]`],
          ] as const
        ).map(([how, label, key]) => (
          <button key={how} className="btn h-7 px-1 text-[12px]" onClick={() => p.onArrange(how)} title={`${label} (${key})`}>
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
