/**
 * The Pen, the Pencil and the Shape tool (#210), and the vector Eraser and Knife
 * (#211), on the canvas: a transparent sheet over the drawing that turns pointer drags
 * into a path, a brush stroke or a cut, previewed as you go. The geometry is
 * lib/draw.ts and lib/cut.ts; this only gathers points.
 *
 * The Pen also edits the selected shapes: over an outline a click adds a node, over
 * a node it removes it, as in Illustrator. Add node and Delete node do just that, and
 * the Scissors cut the outline there.
 *
 * Each works from the keyboard too (canvas/useDrawKeys).
 */
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { lineEnd, penDrag, penPath, shapePath, type PenNode, type ShapeSettings } from '../lib/draw'
import type { ShownPath } from '../lib/doc'
import { nodeHit, type NodeEdit } from '../lib/pathNodes'
import type { Pt } from '../lib/pathdata'
import { pathSpot, type PathSpot } from '../lib/textPath'
import { closes } from '../lib/strokeEnds'
import { tracks } from './canvas/types'
import { Crosshair } from './canvas/parts'
import { PathCaret } from './canvas/TextPathHandle'
import { CutLine, NodeSign, PathNodes } from './canvas/PathNodes'
import { useDrawKeys } from './canvas/useDrawKeys'

export type DrawTool = 'pen' | 'addNode' | 'deleteNode' | 'pencil' | 'smooth' | 'shape' | 'text' | 'textPath' | 'erase' | 'scissors' | 'knife'
/** A request from the panel to the Pen, numbered so the same one can be sent twice. */
export type PenCommand = { kind: 'finish' | 'cancel'; seq: number }

export type DrawLayerProps = {
  tool: DrawTool
  width: number
  height: number
  /** SVG units per screen pixel. */
  unit: number
  /** A node's reach, in screen pixels (bigger for a finger). */
  hit: number
  /** The selected shapes, whose nodes the Pen and the node tools show. */
  selected: readonly ShownPath[]
  /** Every shape a click can reach, in paint order. */
  shapes: readonly ShownPath[]
  toSvg: (e: { clientX: number; clientY: number }) => Pt | null
  shape: ShapeSettings
  colour: string
  /** A line's width, in SVG units. */
  strokeWidth: number
  /** A finished path: `open` ones are lines (a stroke), closed ones are filled. */
  onDrawn: (d: string, open: boolean) => void
  /** The Text tool's click: text starts here, or the text there is picked to type in. */
  onText: (at: Pt) => void
  /** Type on a path's click: text goes along `spot`, the line or edge there, or the text there is picked to type in. */
  onTextPath: (at: Pt, spot: PathSpot | null) => void
  /** A click that adds or removes a node, answering within `reach` SVG units: whether it did anything. */
  onEditNode: (at: Pt, reach: number, edit: NodeEdit, shapes: readonly ShownPath[]) => boolean
  /** The Scissors' first cut on a filled shape, waiting for its second. */
  cutFrom?: Pt | null
  /** The Pencil's or Smooth's finished stroke: its points, SVG units per screen pixel, how near an outline it has to be to change that, the shapes on the canvas, and whether it smooths. */
  onPencil: (track: Pt[], unit: number, reach: number, shapes: readonly ShownPath[], smooth: boolean) => void
  /** The Eraser's width (SVG units), and its finished stroke. */
  eraserWidth: number
  onErase: (points: Pt[]) => void
  /** The Knife's finished cut. */
  onKnife: (a: Pt, b: Pt) => void
  /** The panel's Finish and Cancel for the Pen, and how many nodes it has down. */
  penCommand?: PenCommand | null
  onPenNodes?: (n: number) => void
  /** The Hand or Zoom is in hand over the tool: Esc puts that down, and the path waits. */
  paused?: boolean
}

/** On-screen pixels: how near the first node a click closes the path, and how far a press must move to be a drag. */
const CLOSE_PX = 8
const DRAG_PX = 3
const NODE_PX = 7

/** A press under way: where it began, where the pointer is once it moved, the Eraser's or Pencil's track, whether it closes the Pen's path, and whether it edits a path's nodes instead. */
type Press = { at: Pt; client: Pt; to: Pt | null; track: Pt[]; closing: boolean; edit: NodeEdit | null; swapped: boolean }

/** What the keys do with each tool, for the sheet's label. */
const KEYS: Record<DrawTool, string> = {
  pen: 'Pen. Arrow keys move the crosshair, Space puts a node down (on the first node, it closes the shape), Enter ends the path as a line, Backspace takes back a node. On the selected shape’s outline Space adds a node, on one of its nodes it removes it.',
  addNode: 'Add node. Arrow keys move the crosshair, Space adds a node to the outline under it.',
  deleteNode: 'Delete node. Arrow keys move the crosshair, Space removes the node under it.',
  pencil: 'Pencil. Arrow keys move the crosshair, Space starts a line, arrows draw as they move, Space ends it. Escape cancels.',
  smooth: 'Smooth. Arrow keys move the crosshair, Space starts at an outline, arrows go along it, Space ends it and evens out that stretch. Escape cancels.',
  shape: 'Shape. Arrow keys move the crosshair, Space sets one corner, then Space again the opposite corner. Escape cancels.',
  text: 'Text. Arrow keys move the crosshair, Space puts text there, or picks the text already there.',
  textPath: 'Type on a path. Arrow keys move the crosshair, Space puts text along the line or the shape’s edge under it, or picks the text already there.',
  scissors: 'Scissors. Arrow keys move the crosshair, Space cuts the outline under it. A filled shape takes two cuts to come apart; Escape drops the first.',
  knife: 'Knife. Arrow keys move the crosshair, Space starts the cut, then Space again ends it. Escape cancels.',
  erase: 'Eraser. Arrow keys move the crosshair, Space starts erasing, arrows erase as they move, Space stops. Escape cancels.',
}

export function DrawLayer(p: DrawLayerProps) {
  const [nodes, setNodes] = useState<PenNode[]>([])
  const [press, setPress] = useState<Press | null>(null)
  const [hover, setHover] = useState<Pt | null>(null)
  const [mods, setMods] = useState({ shift: false, alt: false })
  const live = useRef({ nodes, p })
  live.current = { nodes, p }

  // A tool change drops a half-drawn path.
  useEffect(() => {
    setNodes([])
    setPress(null)
  }, [p.tool])

  // While the Pen has nodes down, Enter or Esc ends the path as a line and
  // Backspace takes back the last node; the app's own keys wait till it's done.
  const penActive = p.tool === 'pen' && nodes.length > 0
  useEffect(() => {
    if (!penActive) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (document.querySelector('dialog[open]')) return
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return
      const { nodes, p } = live.current
      if (e.key === 'Escape' && p.paused) return
      if (e.key === 'Enter' || e.key === 'Escape') {
        if (nodes.length >= 2) p.onDrawn(penPath(nodes, false), true)
        setNodes([])
      } else if (e.key === 'Backspace' || e.key === 'Delete') setNodes(nodes.slice(0, -1))
      else return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [penActive])

  // The panel's Finish and Cancel, for a Pen without a keyboard (a phone, a tablet).
  const lastCommand = useRef(p.penCommand?.seq ?? 0)
  useEffect(() => {
    const c = p.penCommand
    if (!c || c.seq === lastCommand.current) return
    lastCommand.current = c.seq
    const { nodes, p: now } = live.current
    if (c.kind === 'finish' && nodes.length >= 2) now.onDrawn(penPath(nodes, false), true)
    setNodes([])
  }, [p.penCommand])
  const onPenNodes = p.onPenNodes
  useEffect(() => onPenNodes?.(nodes.length), [nodes.length, onPenNodes])

  // ⇧ and ⌥ change a shape or a cut mid-drag without the pointer moving.
  // ⇧ has the Pen draw over the selected shape rather than edit it; ⌥ swaps Add node and Delete node.
  const nodeTool = p.tool === 'addNode' || p.tool === 'deleteNode' || p.tool === 'scissors'
  const canEdit = nodeTool || (p.tool === 'pen' && !nodes.length)
  const shaping = ((p.tool === 'shape' || p.tool === 'knife') && !!press) || canEdit
  useEffect(() => {
    if (!shaping) return
    const onKey = (e: KeyboardEvent) => setMods({ shift: e.shiftKey, alt: e.altKey })
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
    }
  }, [shaping])

  /** What a click does to a path already there, with these keys held: null for the Pen drawing. */
  const editWith = (shift: boolean, alt: boolean): NodeEdit | null =>
    p.tool === 'scissors' ? 'cut' : nodeTool ? ((p.tool === 'addNode') !== alt ? 'add' : 'remove') : canEdit && !shift ? 'either' : null
  // The Pen reaches less far than the node tools: a line can still start close to the shape.
  const reach = (nodeTool ? 1 : 0.6) * p.hit * p.unit

  // ⌥ swaps the Pencil and Smooth, as in Illustrator, from the press on.
  const smooths = (p.tool === 'smooth') !== (tracks(p.tool) && p.tool !== 'erase' && !!press?.swapped)

  const nearFirst = (q: Pt | null) => !!q && nodes.length >= 2 && Math.hypot(q.x - nodes[0].x, q.y - nodes[0].y) <= CLOSE_PX * p.unit
  const canClose = nodes.length >= 3 || nodes.some((n) => n.out)

  const onDown = (e: RPointerEvent<SVGRectElement>) => {
    // Left button (or a touch or pen) only: a right-click is for the menu, a middle-drag pans.
    if (e.button !== 0) return
    const at = p.toSvg(e)
    if (!at) return
    e.stopPropagation()
    e.preventDefault()
    // preventDefault keeps focus where it was: take it off a panel field, so Enter and Esc reach the Pen.
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest('input, select, textarea')) document.activeElement.blur()
    // On the first node, the Pen closes the path when the press ends; a drag there shapes the closing curve.
    const closing = p.tool === 'pen' && nearFirst(at) && canClose
    const how = editWith(e.shiftKey, e.altKey)
    const edit = how === 'either' && !nodeHit(p.selected, at, reach, how) ? null : how
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // A tap's press reaches the canvas as the finger lifts (Canvas's touch handling): nothing left to hold.
    }
    setMods({ shift: e.shiftKey, alt: e.altKey })
    setPress({ at: closing ? { x: nodes[0].x, y: nodes[0].y } : at, client: { x: e.clientX, y: e.clientY }, to: null, track: [at], closing, edit, swapped: e.altKey })
  }
  const onMove = (e: RPointerEvent<SVGRectElement>) => {
    const q = p.toSvg(e)
    setHover(q)
    if (!q || !(press || canEdit)) return
    setMods({ shift: e.shiftKey, alt: e.altKey })
    if (!press) return
    // Every place the hand went between two events, where the browser kept them.
    if (tracks(p.tool)) setPress({ ...press, to: q, track: [...press.track, ...(e.nativeEvent.getCoalescedEvents?.() ?? []).map((c) => p.toSvg(c) ?? q), q] })
    else if (press.to || Math.hypot(e.clientX - press.client.x, e.clientY - press.client.y) >= DRAG_PX) setPress({ ...press, to: q })
  }
  const onUp = (e: RPointerEvent<SVGRectElement>) => {
    if (!press) return
    setPress(null)
    if (e.type === 'pointercancel') return
    if (press.edit) {
      // Dragged away: a change of mind, or a slip.
      if (!press.to) p.onEditNode(press.at, reach, press.edit, p.shapes)
    }
    else if (p.tool === 'text') p.onText(press.to ?? press.at)
    else if (p.tool === 'textPath') p.onTextPath(press.at, pathSpot(p.shapes, press.at, p.hit * p.unit, p))
    else if (p.tool === 'pencil' || p.tool === 'smooth') p.onPencil(press.track, p.unit, smooths ? p.hit * p.unit : reach, p.shapes, smooths)
    else if (p.tool === 'erase') p.onErase(press.track)
    else if (p.tool === 'knife') {
      if (press.to) p.onKnife(press.at, lineEnd(press.at, press.to, e.shiftKey))
    } else if (press.closing) {
      const all = press.to ? [penDrag(press.at, press.to), ...nodes.slice(1)] : nodes
      p.onDrawn(penPath(all, true), false)
      setNodes([])
    } else if (p.tool === 'pen') setNodes([...nodes, press.to ? penDrag(press.at, press.to) : { x: press.at.x, y: press.at.y, out: null }])
    else if (press.to) {
      const d = shapePath(p.shape, press.at, press.to, { shift: e.shiftKey, alt: e.altKey, min: 2 * p.unit })
      if (d) p.onDrawn(d, p.shape.kind === 'line')
    }
  }

  const { cross, anchor, keys } = useDrawKeys(p, { reach, how: editWith }, nodes, setNodes, (at) => nearFirst(at) && canClose)
  // The keyboard's start and crosshair stand in for a press and the pointer, in the preview.
  const held: Press | null = press ?? (anchor && cross ? { at: anchor.at, client: anchor.at, to: cross, track: anchor.track, closing: false, edit: null, swapped: false } : null)
  const pointer = hover ?? cross
  // What a click where the pointer (or the crosshair) is would do to the selected shapes.
  const how = press ? press.edit : editWith(mods.shift, mods.alt)
  const aimed = press ? press.at : pointer
  const target = how && aimed ? nodeHit(p.selected, aimed, reach, how) : null

  const spot = p.tool === 'textPath' && aimed ? pathSpot(p.shapes, aimed, p.hit * p.unit, p) : null

  // ---- Preview -------------------------------------------------------------------------
  let preview: { d: string; open: boolean } | null = null
  if (p.tool === 'shape' && held?.to) {
    const d = shapePath(p.shape, held.at, held.to, press ? { ...mods, min: 0 } : { min: 0 })
    if (d) preview = { d, open: p.shape.kind === 'line' }
  } else if (p.tool === 'pen' && press?.closing) {
    const all = press.to ? [penDrag(press.at, press.to), ...nodes.slice(1)] : nodes
    preview = { d: penPath(all, true), open: false }
  } else if (p.tool === 'pen' && !press?.edit && nodes.length + (press ? 1 : 0) > 0) {
    // The nodes so far, the one being placed, and a rubber band to the pointer.
    const placing = press ? [press.to ? penDrag(press.at, press.to) : { x: press.at.x, y: press.at.y, out: null }] : []
    const next = !press && pointer ? [nearFirst(pointer) && canClose ? { ...nodes[0], out: null } : { x: pointer.x, y: pointer.y, out: null }] : []
    const all = [...nodes, ...placing, ...next]
    if (all.length >= 2) preview = { d: penPath(all, false), open: true }
  }
  const pencil = tracks(p.tool) && p.tool !== 'erase' && !smooths
  const track = tracks(p.tool) && held ? held.track.map((q) => `${q.x},${q.y}`).join(' ') : null
  const knife = p.tool === 'knife' && held?.to ? { a: held.at, b: press ? lineEnd(held.at, held.to, mods.shift) : held.to } : null
  const handle = p.tool === 'pen' && press?.to && !press.edit ? { a: { x: 2 * press.at.x - press.to.x, y: 2 * press.at.y - press.to.y }, b: press.to } : null
  const s = NODE_PX * p.unit

  return (
    <g data-draw={p.tool}>
      {track !== null && (
        // The Eraser's or Smooth's track, or the Pencil's line so far: a single point draws as a dot (a zero-length line with round caps).
        <polyline
          points={held!.track.length > 1 ? track : `${track} ${track}`}
          // Filled once letting go would close it, as the shape it becomes.
          fill={pencil && closes(held!.track, p.unit) ? p.colour : 'none'}
          fillOpacity={0.35}
          data-closes={pencil && closes(held!.track, p.unit) ? '' : undefined}
          stroke={pencil ? p.colour : 'var(--c-accent)'}
          strokeOpacity={pencil ? 1 : 0.35}
          strokeWidth={pencil ? p.strokeWidth : smooths ? 2 * p.hit * p.unit : p.eraserWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          pointerEvents="none"
          data-track={smooths ? 'smooth' : p.tool}
        />
      )}
      {p.tool === 'erase' && hover && !press && (
        <circle cx={hover.x} cy={hover.y} r={p.eraserWidth / 2} fill="none" stroke="var(--c-accent)" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" />
      )}
      {knife && (
        <line x1={knife.a.x} y1={knife.a.y} x2={knife.b.x} y2={knife.b.y} stroke="var(--c-accent)" strokeWidth={1.5} strokeDasharray="6 3" vectorEffect="non-scaling-stroke" pointerEvents="none" data-knife-line="" />
      )}
      {preview && (
        <path
          d={preview.d}
          fill={preview.open ? 'none' : p.colour}
          fillOpacity={0.6}
          stroke={preview.open ? p.colour : 'none'}
          strokeWidth={p.strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          pointerEvents="none"
        />
      )}
      {preview && <path d={preview.d} fill="none" stroke="var(--c-accent)" strokeWidth={1} vectorEffect="non-scaling-stroke" pointerEvents="none" data-draw-preview="" />}
      {handle && (
        <g pointerEvents="none">
          <line x1={handle.a.x} y1={handle.a.y} x2={handle.b.x} y2={handle.b.y} stroke="var(--c-accent)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <circle cx={handle.a.x} cy={handle.a.y} r={3 * p.unit} fill="var(--c-accent)" />
          <circle cx={handle.b.x} cy={handle.b.y} r={3 * p.unit} fill="var(--c-accent)" />
        </g>
      )}
      {nodes.map((n, i) => (
        <rect
          key={i}
          x={n.x - s / 2}
          y={n.y - s / 2}
          width={s}
          height={s}
          fill={i === 0 && nearFirst(pointer) && canClose ? 'var(--c-accent)' : 'white'}
          stroke="var(--c-accent)"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
          pointerEvents="none"
          data-pen-node=""
        />
      ))}
      {canEdit && <PathNodes shapes={p.selected} unit={p.unit} />}
      {p.tool === 'scissors' && p.cutFrom && <CutLine from={p.cutFrom} to={target?.at ?? pointer} unit={p.unit} />}
      {target && <NodeSign hit={target} cut={how === 'cut'} unit={p.unit} />}
      {spot && <PathCaret spot={spot} unit={p.unit} />}
      {cross && <Crosshair at={cross} unit={p.unit} />}
      <rect
        width={p.width}
        height={p.height}
        fill="transparent"
        style={{ cursor: target || (p.tool === 'pen' && nearFirst(hover) && canClose) ? 'pointer' : p.tool === 'erase' ? 'none' : p.tool === 'text' || spot ? 'text' : 'crosshair', touchAction: 'none', outline: 'none' }}
        data-draw-target=""
        data-draw-start={anchor ? `${Math.round(anchor.at.x)},${Math.round(anchor.at.y)}` : undefined}
        tabIndex={0}
        role="application"
        aria-label={KEYS[p.tool]}
        {...keys}
        onKeyDown={(e) => {
          // The crosshair takes over from a mouse left resting on the drawing.
          if (e.key.startsWith('Arrow')) setHover(null)
          keys.onKeyDown(e)
        }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={() => setHover(null)}
      />
    </g>
  )
}
