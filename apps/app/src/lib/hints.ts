/** The one-line explanations of the views, the modes and the tools: tooltips, dropdowns and the context bar. */
import type { Tool } from '../components/Canvas'
import type { CleanTool } from '../components/CleanUp'
import type { WorkMode } from '../components/Workspace'

/** Each way of comparing the trace with the image. */
export const COMPARE_HINT = {
  split: 'Original on the left, SVG on the right. Drag the handle.',
  difference: 'Black means the SVG matches. Bright areas are where it differs.',
  vector: 'The SVG on its own, over a check pattern where it is transparent.',
} as const

/** Each tool in a line (the context bar's right end). */
export const EDIT_HINT: Record<Tool, string> = {
  select: 'Click a shape to select it, Shift-click to add more. Drag to move.',
  nodes: 'Click a shape to show its nodes, then drag a node or its handles.',
  mirror: 'Drag the axis, then mirror one side onto the other.',
  fill: 'Click a shape, or a gap between shapes, to fill it with the color in hand.',
  gradient: 'Click a shape, then drag across it to set where its gradient starts and stops.',
  pen: 'Click for corners, drag for curves. Click the first node to close the shape.',
  shape: 'Drag to draw. Shift keeps it square, round or at 45°.',
  erase: 'Drag over shapes to rub them out.',
  knife: 'Drag a line across a shape to cut it in two.',
}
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
}
export const VIEWS = [
  ['split', 'Split'],
  ['difference', 'Difference'],
  ['vector', 'Vector'],
] as const
/** Each mode, in a sentence (the Mode dropdown). */
export const MODE_HINT: Record<WorkMode, string> = {
  clean: 'Fix the image before it is traced.',
  trace: 'Pick a look and tune the trace.',
  edit: 'Move, reshape and recolor the shapes.',
  sticker: 'Add a backing and a cut line for cutters and print shops.',
}
