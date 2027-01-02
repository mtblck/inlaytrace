/** The editor's Magic wand: every shape in about the same color as the one clicked. */
import { rgbOf } from './colors'

/** As in Illustrator, and as in Clean up's wand: 0 is the same color exactly, 255 any color. */
export const MAX_TOLERANCE = 255
export const TOLERANCE_DEFAULT = 32

/** Whether no channel of the two colors is more than `tolerance` (0 to 255) apart. */
export function nearColor(a: string, b: string, tolerance: number): boolean {
  const other = rgbOf(b)
  return rgbOf(a).every((v, i) => Math.abs(v - other[i]) <= tolerance)
}

/** The shapes in a color like the shape `id`'s, itself among them, in paint order. A clip mask isn't drawn, so its color doesn't count. */
export function similarShapes(shapes: readonly { id: string; fill: string; mask?: unknown }[], id: string, tolerance: number): string[] {
  const at = shapes.find((p) => p.id === id)
  if (!at) return []
  if (at.mask) return [id]
  return shapes.filter((p) => !p.mask && nearColor(p.fill, at.fill, tolerance)).map((p) => p.id)
}
