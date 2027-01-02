/** The canvas's props, and the names the rest of the app uses for its tools and views (components/Canvas.tsx). */
import type { Doc, ShownPath } from '../../lib/doc'
import type { StickerShapes } from '../../lib/sticker'
import type { Axis } from '../../lib/mirror'
import type { NodePart, NodeRef, Pt } from '../../lib/pathdata'
import type { Affine, Box, MarqueeHow } from '../../lib/transform'
import type { DrawLayerProps, DrawTool } from '../DrawLayer'
import type { Zoom } from '../../lib/zoom'
import type { SnapSettings } from '../../lib/snap'
import type { Guide } from '../../lib/rulers'
import type { TextAlong } from '../../lib/textShape'
import type { WidthTool } from './WidthLayer'

export type ViewMode = 'split' | 'difference' | 'vector'
export type Tool = 'select' | 'nodes' | 'lasso' | 'nodeLasso' | 'wand' | 'builder' | 'mirror' | 'fill' | 'gradient' | 'pen' | 'addNode' | 'deleteNode' | 'pencil' | 'smooth' | 'width' | 'shape' | 'text' | 'textPath' | 'erase' | 'scissors' | 'knife'
/** Select, the Lasso and the Magic wand pick whole shapes and move them in a box. */
export const picksShapes = (t: Tool) => t === 'select' || picksAlone(t)
/** The Lasso and the Magic wand pick each shape on its own, never its whole group. */
export const picksAlone = (t: Tool) => t === 'lasso' || t === 'wand'
/** Direct select and the Node lasso edit one shape's nodes. */
export const editsNodes = (t: Tool) => t === 'nodes' || t === 'nodeLasso'
/** The tools a click on a path's outline works: Add node and Delete node, in the Pen's slot, and the Scissors. */
export const editsPaths = (t: Tool) => t === 'addNode' || t === 'deleteNode' || t === 'scissors'
/** The tools whose drag is a freehand stroke, its every point kept. */
export const tracks = (t: Tool) => t === 'pencil' || t === 'smooth' || t === 'erase'
/** The tools that work on a sheet over the drawing (components/DrawLayer.tsx). */
export const draws = (t: Tool): t is DrawTool => t === 'pen' || editsPaths(t) || tracks(t) || t === 'shape' || t === 'text' || t === 'textPath' || t === 'knife'
/** The tools a drag on the canvas draws a freehand loop with, instead of a box. */
export const lassos = (t: Tool) => t === 'lasso' || t === 'nodeLasso'
/** How a click or marquee combines with the current selection: Shift adds (or toggles), Alt removes. */
export type SelectMode = 'set' | 'add' | 'toggle' | 'subtract'
/** `marks`: spots to circle (Make's "too thin to cut", make/thinParts.ts), in SVG units. */
export type Overlays = { paths: boolean; pathColor: string; nodes: boolean; nodeColor: string; marks?: readonly { x: number; y: number; r: number }[] | null }
export type { ShownPath }

export type Props = {
  imageUrl: string
  /** The shapes drawn (hidden ones left out). */
  paths: ShownPath[]
  /** Shapes drawn but not clickable (#209): a click goes through to what's underneath. */
  locked?: ReadonlySet<string>
  width: number
  height: number
  mode: ViewMode
  /** Screen pixels per original-image pixel, or null to fit the window. */
  zoom: Zoom
  /** The original image's width in pixels, which 100% is measured against. */
  naturalWidth: number
  onZoom: (zoom: Zoom) => void
  /** Reports the fit-to-window scale whenever the window or image changes. */
  onFitScale: (scale: number) => void
  tool: Tool
  overlays: Overlays
  /** Drawn behind every shape, as it will be exported; null is transparent. */
  background: string | null
  /** A sticker's backing, behind the background, and its cut line; its box can reach past the drawing, and the fit makes room for it. */
  sticker?: StickerShapes | null
  /** Selected shapes. In Direct select only the first is edited. */
  selectedIds: string[]
  /** Selected nodes of the shape being edited with Direct select. */
  selectedNodes: NodeRef[]
  axis: Axis | null
  onSelect: (id: string | null, mode?: SelectMode) => void
  /**
   * The Gradient tool: the selection's gradient line (`a` to `b`, SVG units; null
   * when it has none yet), and a drag that sets it. `onDone` ends a drag (one undo step).
   * Along a line (`along`, its points `path`), a drag draws the line instead: `onPath`
   * gets the points so far, and how far apart (SVG units) one screen pixel is.
   */
  gradient?: { line: { a: Pt; b: Pt } | null; radial: boolean; along?: boolean; path?: Pt[] | null; onLine: (a: Pt, b: Pt) => void; onPath?: (points: Pt[], unit: number) => void; onDone: () => void }
  onSelectNodes: (refs: NodeRef[], mode: SelectMode) => void
  /** A finished marquee, in SVG units: picking shapes it touches, or with ⌘/Ctrl held only those wholly inside. */
  onMarquee: (rect: Box, mode: SelectMode, how: MarqueeHow) => void
  /** A finished lasso loop, in SVG units: the Lasso picks shapes with a node inside it, the Node lasso nodes. */
  onLasso?: (loop: Pt[], mode: SelectMode) => void
  /** Double-click on a shape with the Select tool: edit its nodes. */
  onEnterNodes: (id: string) => void
  /**
   * Called on every pointer move while dragging a node or handle; `end` on
   * release. `smooth` asks for the opposite handle to stay in line.
   */
  onDragNode: (ref: NodeRef, part: NodePart, to: Pt, phase: 'move' | 'end', smooth: boolean) => void
  /** Moving, scaling or rotating the selected shapes: `m` is relative to where the drag began. */
  /** `copy` (⌥ held as a move ends): drop a copy there and leave the shapes where they were. */
  onTransform: (m: Affine, phase: 'move' | 'end', copy?: boolean) => void
  /** Double-click on the edited shape's outline with Direct select: add a node there (SVG units). */
  onAddNode: (at: Pt) => void
  /** The eyedropper is armed: the next click on the image picks a colour from the original there (SVG units). */
  picking: boolean
  onPick: (at: Pt) => void
  /** The Hand or Zoom in hand: a mouse drag moves around the image, or a click zooms in (Alt or Shift: out). */
  view?: 'move' | 'zoom' | null
  /** Whether it takes fingers too (Edit shapes, where they would use the tool under it). In Look and Make a tap still picks a shape. */
  viewTouch?: boolean
  /** The Fill tool's click (SVG units): fill the shape or the area there. */
  onFill: (at: Pt) => void
  /** The mirror axis or turn centre, dragged to a new place. */
  onAxis: (axis: Axis) => void
  /** How the drawing's groups nest: a drag lines up with a whole group, as one shape. */
  groups?: Doc['groups']
  /** Snapping for node and shape drags (#213); ⌘/Ctrl held turns it off for that drag. */
  snapping?: SnapSettings
  /** The Pen and Shape tools (#210), the Eraser and the Knife (#211): their settings and what they hand back. */
  draw?: Omit<DrawLayerProps, 'tool' | 'width' | 'height' | 'unit' | 'hit' | 'selected' | 'shapes' | 'toSvg'>
  /** Words along a line, slid by their handle (canvas/TextPathHandle.tsx): text `id`'s line as it is now. One `drag`, one undo. */
  onSlideText?: (id: string, along: TextAlong, drag: number) => Promise<unknown>
  /** The Width tool: the width point in hand, and what a click or a drag does. */
  onWidth?: WidthTool
  /** The Shape builder's finished drag: the shapes it crossed, first touched first, to merge or (`remove`) delete. */
  onBuild?: (ids: string[], remove: boolean) => void
  /** Whether a Shape builder drag deletes without Alt held. */
  buildRemoves?: boolean
  /** A right-click at `at` (client pixels) on the shape `id`, or on no shape: opens the selection's menu, saying whether it did. */
  onMenu?: (at: { x: number; y: number }, id: string | null) => boolean
  /** Rulers along the top and left, and the guides dragged out of them; null or absent hides both. */
  rulers?: { guides: Guide[]; onGuides: (next: Guide[]) => void; per?: number; hideGuides?: boolean } | null
}
