/** What the person has changed about a trace (see lib/doc.ts for how `doc` detaches): the edit state Undo steps through. */
import type { CleanupOp } from './cleanup'
import type { Doc } from './doc'
import type { StickerSettings } from './sticker'

export type InkEdits = { recolor: Record<string, string>; removed: string[] }
/**
 * `background` is a colour behind every shape, or null for transparent. Like
 * ink edits it never touches geometry, so it survives re-tracing; it only
 * shows where shapes are removed or a colour is deleted. `cleanup` is Clean
 * up's list of edits to the image (lib/cleanup.ts), replayed onto the original
 * before tracing; missing means none. `hidden` and `locked` (#209) are path
 * ids set aside while editing: a hidden shape isn't drawn on the canvas and a
 * locked one can't be selected, but both export as usual. They're edits, so
 * undo steps through them and the session keeps them.
 */
export type Edits = { inks: InkEdits; doc: Doc | null; background: string | null; cleanup?: CleanupOp[]; hidden?: string[]; locked?: string[]; sticker?: StickerSettings | null }

export const NO_INKS: InkEdits = { recolor: {}, removed: [] }
export const NO_EDITS: Edits = { inks: NO_INKS, doc: null, background: null }
/**
 * Anything here that opening another image would throw away: shape edits,
 * ink and background edits, Clean up's changes, hidden or locked shapes and
 * the sticker. Re-tracing keeps all but the shapes, so it asks on `doc` alone.
 */
/** Edits a new look throws away: the shapes, and the colors changed or removed. Clean up, hidden shapes and the sticker carry over. */
export const hasShapeEdits = (e: Edits) => e.doc !== null || e.inks.removed.length > 0 || Object.keys(e.inks.recolor).length > 0

export const hasEdits = (e: Edits) =>
  e.doc !== null ||
  e.background !== null ||
  e.inks.removed.length > 0 ||
  Object.keys(e.inks.recolor).length > 0 ||
  (e.cleanup?.length ?? 0) > 0 ||
  (e.hidden?.length ?? 0) > 0 ||
  (e.locked?.length ?? 0) > 0 ||
  !!e.sticker
