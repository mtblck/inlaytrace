/** A shape's own style (#209): its fill, its stroke and how the stroke is drawn, and its opacity. */
import type { DocPath } from './doc'
import type { InkEdits } from './edits'
import { patchLine, type LinePatch } from './lineStyle'
import { normalizeHex } from './svg'

/** A change to a selection's style, as the panel makes it. */
export type StylePatch = { fill?: string; stroke?: number | null; line?: LinePatch; opacity?: number }

/**
 * A shape's own fill: the colour asked for, unless that's a traced colour
 * that's been replaced or removed (the shape would be drawn in the new colour
 * or vanish); then the nearest colour that isn't, one step of blue away.
 */
export function ownFill(hex: string, inks: InkEdits): string {
  const taken = (h: string) => !!inks.recolor[h] || inks.removed.includes(h)
  if (!taken(hex)) return hex
  const n = parseInt(hex.slice(1), 16)
  for (const step of [1, -1, 2, -2, 3, -3]) {
    const b = (n & 255) + step
    if (b < 0 || b > 255) continue
    const h = `#${((n & 0xffff00) | b).toString(16).padStart(6, '0')}`
    if (!taken(h)) return h
  }
  return hex
}

/** A shape's own style (#209): fill (flat, out of its ink), stroke (null fills it again), how the stroke is drawn and opacity (1 drops the field). */
export function stylePath(p: DocPath, patch: StylePatch, inks: InkEdits): DocPath {
  let q: DocPath = { ...p }
  if (patch.fill) {
    const { gradient: _, ...flat } = q
    q = { ...flat, fill: ownFill(normalizeHex(patch.fill) ?? q.fill, inks) }
  }
  if (patch.stroke !== undefined) {
    const { stroke: _, line, ...rest } = q
    q = patch.stroke && patch.stroke > 0 ? { ...rest, stroke: patch.stroke, ...(line ? { line } : {}) } : rest
  }
  if (patch.line && q.stroke) {
    const { line, ...rest } = q
    const next = patchLine(line, patch.line)
    q = next ? { ...rest, line: next } : rest
  }
  if (patch.opacity !== undefined) {
    const { opacity: _, ...rest } = q
    q = patch.opacity < 1 ? { ...rest, opacity: Math.max(0, patch.opacity) } : rest
  }
  return q
}
