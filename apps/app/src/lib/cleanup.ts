/**
 * Clean up (#199, #214): edits to the image before it is traced, as a list of
 * operations replayed onto the original. The list is the record (it is what
 * undo steps through and what the session saves); replaying it makes the
 * cleaned pixels, which become the image the tracer, the presets and Prepare
 * take, so none of them change. The original file is never touched.
 *
 * Every operation is a pure function of pixels, so a replay is exact and the
 * tests can run it without a canvas:
 *
 *  - crop: a rectangle in fractions of the image as it is at that step, so it
 *    doesn't depend on the size the image is replayed at;
 *  - rotate: clockwise, in degrees. Quarter turns move pixels exactly; any
 *    other angle (Straighten) resamples bilinearly onto a canvas grown to fit,
 *    the new corners filled with the image's background colour, so they trace
 *    as nothing rather than as a frame;
 *  - flip: horizontal (left to right) or vertical;
 *  - levels: black and white points and a midtone (gamma), per channel;
 *  - threshold: black or white by brightness, the one-click fix for line art;
 *  - paint (#202): a brush or eraser stroke, as the points drawn (fractions of
 *    the image at that step, with pen pressure) plus the brush's size and
 *    hardness. The eraser paints the image's background colour, worked out at
 *    that step, so what it erases traces as nothing. Despeckle and Heal
 *    (#206) are strokes too: the stroke marks where, and the replay works out
 *    what from the pixels round it.
 *  - fill (#205): the Fill tool's click, or a magic-wand selection filled or
 *    cleared, as the points clicked (fractions of the image at that step) plus
 *    the tolerance and whether only touching pixels count. The region is found
 *    again on replay, from the pixels as they are at that step, so it is
 *    exactly the region that was shown.
 *  - mask (#204): a Keep or Remove stroke over Remove background's mask.
 *    It leaves the pixels alone: the replay skips it, and it is laid over the
 *    mask each time background removal runs, carried through any crop, turn
 *    or flip made after it (maskStrokes in cleanupPixels.ts). So painting the
 *    mask never runs the model again. A Detail or Less detail stroke is
 *    carried the same way, marking the area traced again at 2× (lib/detail.ts).
 *
 * Levels and threshold are adjustments: there is at most one of each, edited
 * in place as their sliders move. Crop, rotate, flip and strokes are appended.
 */

export type Img = { rgba: Uint8ClampedArray; width: number; height: number }

export type Crop = { kind: 'crop'; x: number; y: number; width: number; height: number }
export type Rotate = { kind: 'rotate'; degrees: number }
export type Flip = { kind: 'flip'; axis: 'horizontal' | 'vertical' }
export type Levels = { kind: 'levels'; black: number; white: number; gamma: number }
export type Threshold = { kind: 'threshold'; level: number }
/**
 * A stroke. `points` is flat, three numbers a point: x and y as fractions of
 * the image's width and height, and pressure from 0 to 1 (1 for a mouse or a
 * finger). `size` is the brush's diameter at full pressure, as a fraction of
 * the image's long edge; `hardness` 1 is a crisp edge, 0 a soft one.
 */
export type PaintTool = 'brush' | 'eraser' | 'despeckle' | 'heal'
export type Paint = { kind: 'paint'; tool: PaintTool; color?: string; size: number; hardness: number; points: number[] }
/**
 * A fill. `seeds` is flat, two numbers a point clicked: x and y as fractions
 * of the image's width and height. Each seed takes the pixels within
 * `tolerance` (0–255, on every channel) of its own colour: touching it when
 * `contiguous`, anywhere in the image when not. With a `color` they're filled
 * with it; without one they're cleared to the image's background colour, as
 * the eraser does.
 */
export type Fill = { kind: 'fill'; seeds: number[]; tolerance: number; contiguous: boolean; color?: string }
/**
 * A stroke over a mask, shaped like a Paint stroke, with `tool` saying which way: Keep and Remove over Remove
 * background's, or Detail and Less detail over the area traced at 2× (lib/detail.ts). Neither changes pixels.
 */
export type MaskStroke = { kind: 'mask'; tool: 'keep' | 'remove' | 'detail' | 'plain'; size: number; hardness: number; points: number[] }
/** Detail marks an area to trace at 2×, Less detail takes it back. */
export const isDetailTool = (t: string): t is 'detail' | 'plain' => t === 'detail' || t === 'plain'
/** Whether the list marks an area to trace at 2×. */
export const hasDetail = (ops: CleanupOp[]) => ops.some((o) => o.kind === 'mask' && o.tool === 'detail')
export type CleanupOp = Crop | Rotate | Flip | Levels | Threshold | Paint | Fill | MaskStroke

/** The ops that change pixels: all but mask strokes, which only background removal reads. */
export const pixelOps = (ops: CleanupOp[]) => (ops.some((o) => o.kind === 'mask') ? ops.filter((o) => o.kind !== 'mask') : ops)

/** Fill and the magic wand as the panel sets them. */
export type FillSettings = { tolerance: number; contiguous: boolean }
export const FILL_DEFAULT: FillSettings = { tolerance: 32, contiguous: true }
/** Points one wand selection takes (Shift-click adds one). */
export const MAX_SEEDS = 64

/** The brush as the panel sets it: size in pixels of the cleaned image, hardness 0–1, colour as hex. */
export type BrushSettings = { size: number; hardness: number; color: string }
export const BRUSH_DEFAULT: BrushSettings = { size: 16, hardness: 0.9, color: '#000000' }
export const BRUSH_MIN = 1
export const BRUSH_MAX = 400
/** Points in one stroke; a stroke ends there, and lifting and painting on carries on. */
export const MAX_STROKE_POINTS = 10000

/** The long edge clean-up works at (the fine-detail limit): larger originals are scaled down first. */
export const CLEANUP_MAX_EDGE = 2048
/** Below this many pixels on a side a crop isn't kept: nothing traceable is left. */
export const MIN_CROP_PX = 4
/** The longest list kept; App refuses a change past it, since a saved list longer than this is thrown away on reload. */
export const MAX_OPS = 5000

export const LEVELS_DEFAULT: Levels = { kind: 'levels', black: 0, white: 255, gamma: 1 }
export const THRESHOLD_DEFAULT: Threshold = { kind: 'threshold', level: 128 }

// ---- The list ---------------------------------------------------------------

/** Append a geometric op, folding it into the last one where that's exact. */
export function addOp(ops: CleanupOp[], op: Crop | Rotate | Flip | Paint | Fill | MaskStroke): CleanupOp[] {
  const last = ops[ops.length - 1]
  if (op.kind === 'rotate') {
    const degrees = normDegrees(op.degrees)
    if (last?.kind === 'rotate') {
      const sum = normDegrees(last.degrees + degrees)
      // Two quarter turns make a half turn, and two straightens one turn (resampled once, the canvas grown
      // once). A straighten then a quarter turn stay apart, so the fill stays where it was drawn.
      if (isQuarter(last.degrees) === isQuarter(degrees)) return sum ? [...ops.slice(0, -1), { kind: 'rotate', degrees: sum }] : ops.slice(0, -1)
    }
    return degrees ? [...ops, { kind: 'rotate', degrees }] : ops
  }
  // Flipping back undoes the flip.
  if (op.kind === 'flip' && last?.kind === 'flip' && last.axis === op.axis) return ops.slice(0, -1)
  return [...ops, op]
}

/** Set an adjustment (levels or threshold) in place, or add it; `null` removes it. */
export function setAdjustment(ops: CleanupOp[], kind: 'levels' | 'threshold', op: Levels | Threshold | null): CleanupOp[] {
  const at = ops.findIndex((o) => o.kind === kind)
  if (!op) return at < 0 ? ops : ops.filter((_, i) => i !== at)
  if (at < 0) return [...ops, op]
  return ops.map((o, i) => (i === at ? op : o))
}

export const adjustmentOf = <K extends 'levels' | 'threshold'>(ops: CleanupOp[], kind: K) => ops.find((o) => o.kind === kind) as (K extends 'levels' ? Levels : Threshold) | undefined

/** Whether two lists change the image's geometry (crop, rotate, flip) the same way. */
export const sameGeometry = (a: CleanupOp[], b: CleanupOp[]) => {
  const g = (ops: CleanupOp[]) => JSON.stringify(ops.filter((o) => o.kind === 'crop' || o.kind === 'rotate' || o.kind === 'flip'))
  return g(a) === g(b)
}

// ---- Straighten -------------------------------------------------------------

/**
 * The clockwise turn that makes a line drawn from `a` to `b` level or upright,
 * whichever it is nearer. Image y points down.
 */
export function straightenAngle(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI // clockwise from pointing right
  // Nearest multiple of 90, then turn back by the difference.
  const off = angle - Math.round(angle / 90) * 90
  return round2(-off) || 0
}

// ---- Validation (sessions are read back from storage) -------------------------

const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const HEX = /^#[0-9a-f]{6}$/i

function checkPaint(o: Record<string, unknown>): Paint | MaskStroke | null {
  const { tool, color, size, hardness, points } = o
  const mask = o.kind === 'mask'
  if (mask ? tool !== 'keep' && tool !== 'remove' && tool !== 'detail' && tool !== 'plain' : tool !== 'brush' && tool !== 'eraser' && tool !== 'despeckle' && tool !== 'heal') return null
  if (tool === 'brush' ? typeof color !== 'string' || !HEX.test(color) : color !== undefined) return null
  if (!num(size, 1e-6, 1) || !num(hardness, 0, 1)) return null
  if (!Array.isArray(points) || !points.length || points.length % 3 || points.length > MAX_STROKE_POINTS * 3) return null
  // A stroke can start or pass just outside the image (its brush still reaches in).
  for (let i = 0; i < points.length; i += 3) if (!num(points[i], -1, 2) || !num(points[i + 1], -1, 2) || !num(points[i + 2], 0, 1)) return null
  if (mask) return { kind: 'mask', tool: tool as MaskStroke['tool'], size: size as number, hardness: hardness as number, points: (points as number[]).slice() }
  return { kind: 'paint', tool: tool as Paint['tool'], ...(tool === 'brush' ? { color: (color as string).toLowerCase() } : {}), size: size as number, hardness: hardness as number, points: (points as number[]).slice() }
}

function checkFill(o: Record<string, unknown>): Fill | null {
  const { seeds, tolerance, contiguous, color } = o
  if (color !== undefined && (typeof color !== 'string' || !HEX.test(color))) return null
  if (!num(tolerance, 0, 255) || typeof contiguous !== 'boolean') return null
  if (!Array.isArray(seeds) || !seeds.length || seeds.length % 2 || seeds.length > MAX_SEEDS * 2 || !seeds.every((v) => num(v, 0, 1))) return null
  return { kind: 'fill', seeds: (seeds as number[]).slice(), tolerance: tolerance as number, contiguous, ...(color !== undefined ? { color: (color as string).toLowerCase() } : {}) }
}

/** A saved list, checked op by op; null if anything in it isn't one of ours. */
export function checkCleanup(value: unknown): CleanupOp[] | null {
  if (!Array.isArray(value) || value.length > MAX_OPS) return null
  const out: CleanupOp[] = []
  for (const o of value as Record<string, unknown>[]) {
    if (!o || typeof o !== 'object') return null
    if (o.kind === 'crop' && num(o.x, 0, 1) && num(o.y, 0, 1) && num(o.width, 0, 1) && num(o.height, 0, 1) && (o.x as number) + (o.width as number) <= 1 + 1e-9 && (o.y as number) + (o.height as number) <= 1 + 1e-9)
      out.push({ kind: 'crop', x: o.x as number, y: o.y as number, width: o.width as number, height: o.height as number })
    else if (o.kind === 'rotate' && num(o.degrees, -360, 360)) out.push({ kind: 'rotate', degrees: o.degrees as number })
    else if (o.kind === 'flip' && (o.axis === 'horizontal' || o.axis === 'vertical')) out.push({ kind: 'flip', axis: o.axis })
    else if (o.kind === 'levels' && num(o.black, 0, 254) && num(o.white, 1, 255) && (o.black as number) < (o.white as number) && num(o.gamma, 0.1, 10))
      out.push({ kind: 'levels', black: o.black as number, white: o.white as number, gamma: o.gamma as number })
    else if (o.kind === 'threshold' && num(o.level, 1, 255)) out.push({ kind: 'threshold', level: o.level as number })
    else if (o.kind === 'paint' || o.kind === 'mask' || o.kind === 'fill') {
      const p = o.kind === 'fill' ? checkFill(o) : checkPaint(o)
      if (!p) return null
      out.push(p)
    } else return null
  }
  return out
}

// ---- Shared with the replay ----------------------------------------------------

export const isQuarter = (d: number) => Math.abs(d / 90 - Math.round(d / 90)) < 1e-9
export const normDegrees = (d: number) => {
  const r = round2(((d % 360) + 540) % 360 - 180) // -180 < r <= 180
  return r === -180 ? 180 : r
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const round2 = (v: number) => Math.round(v * 100) / 100
