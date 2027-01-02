/** The one-line explanations of the views and the tools: tooltips, and the line over the canvas (layout/CanvasFloats.tsx). */
import type { Tool } from '../components/Canvas'
import type { CleanTool } from '../components/CleanUp'
import { ALT, ONE_HANDLE, TOUCH } from './keys'

/** Each way of comparing the trace with the image. */
export const COMPARE_HINT = {
  split: 'Original on the left, SVG on the right. Drag the handle.',
  difference: 'Black means the SVG matches. Bright areas are where it differs.',
  vector: 'The SVG on its own, over a check pattern where it is transparent.',
} as const

/** Each tool in a line (over the canvas's foot). */
export const EDIT_HINT: Record<Tool, string> = {
  select: 'Click a shape to select it, Shift-click to add or take one out. Drag to move.',
  nodes: `Click a shape to show its nodes, then drag a node or its handles. Hold ${ONE_HANDLE} to bend one handle alone.`,
  lasso: `Draw a loop: every shape with a node inside it is selected, on its own. Shift adds, ${ALT} takes out.`,
  nodeLasso: `Draw a loop round nodes to pick them, one shape at a time. Shift adds, ${ALT} takes out.`,
  wand: TOUCH ? 'Tap a shape to select every shape in a similar color.' : `Click a shape to select every shape in a similar color. Shift adds, ${ALT} takes out.`,
  builder: `Drag across shapes to merge them into one. Hold ${ALT} to delete what you cross instead.`,
  mirror: 'Drag the axis, then mirror one side onto the other.',
  fill: 'Click a shape, or a gap between shapes, to fill it with the color in hand.',
  gradient: 'Click a shape, then drag across it to set where its gradient starts and stops.',
  pen: 'Click for corners, drag for curves. Click the first node to close the shape.',
  addNode: `Click a shape’s outline to add a node there. Hold ${ALT} to remove nodes instead.`,
  deleteNode: `Click a node to remove it. Hold ${ALT} to add nodes instead.`,
  pencil: 'Draw freehand. End near where you started to close the shape; draw along the selected path to redraw it.',
  smooth: 'Drag along an outline to even out that stretch. Go over it again for more.',
  width: `Drag out from a line to widen it there, or back to narrow it.${TOUCH ? '' : ` Hold ${ALT} for one side alone.`}`,
  shape: 'Drag to draw. Shift keeps it square, round or at 45°.',
  text: 'Click where the text should start, then type it in the panel. Click text already there to change it.',
  textPath: `${TOUCH ? 'Tap' : 'Click'} a line, or a shape’s edge, to set words along it. They follow a copy of it, so the shape stays as it is.`,
  erase: 'Drag over shapes to rub them out.',
  scissors: 'Click an outline to cut it there. A filled shape takes two cuts to come apart.',
  knife: 'Drag a line across a shape to cut it in two.',
}
/** The Pen's while a shape is selected, whose path it also edits. */
export const PEN_ON_SHAPE_HINT = 'Click the outline to add a node, a node to remove it, or anywhere else to draw.'
export const CLEAN_HINT: Record<CleanTool, string> = {
  crop: 'Drag a box on the image, then crop to it.',
  straighten: 'Drag along a line that should be level or upright.',
  brush: 'Paint over gaps, holes and blotches before the trace.',
  eraser: 'Paint the background color over stray marks.',
  despeckle: 'Paint where noise and specks should be evened out.',
  heal: 'Paint over a mark to fill it in from the pixels around it.',
  fill: 'Click an area to fill it with the paint color.',
  wand: 'Click an area of one color to select it. Shift-click adds.',
  keep: 'Paint back in what Remove the background took.',
  remove: 'Paint away what Remove the background left.',
  detail: 'Paint over a face or small text to trace that area at 2×.',
  plain: 'Paint over the tint to take it out of the 2× area.',
}
export const VIEWS = [
  ['split', 'Split'],
  ['difference', 'Difference'],
  ['vector', 'Vector'],
] as const
