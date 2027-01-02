/** Illustrator's ⌘ keys in Edit shapes for deselect, masks, lock, hide and smart guides (ADR 0020); state/useKeyboard.ts asks it first. */
import type { Workspace } from './useWorkspace'

type Needs = Pick<Workspace, 'selectedIds' | 'setSelectedIds' | 'setSelectedNodes' | 'tryCommand' | 'edits' | 'flagShapes' | 'setSnapping'>

/** The number keys by their place, since ⌥ changes the character on a Mac (⌥2 is ™). */
const DIGITS: Record<string, string> = { Digit2: '2', Digit3: '3', Digit7: '7' }

/** Do what `e` (with ⌘ or Ctrl held) stands for; false leaves it to the browser. Held down, it acts once. */
export function editCommand(e: KeyboardEvent, w: Needs): boolean {
  const key = e.key.toLowerCase()
  if (key === 'a' && e.shiftKey && !e.altKey) {
    w.setSelectedNodes([])
    w.setSelectedIds([])
    return true
  }
  if (e.shiftKey) return false
  if (key === 'u' && !e.altKey) {
    if (!e.repeat) w.setSnapping((s) => ({ ...s, shapes: s.shapes === false }))
    return true
  }
  const digit = DIGITS[e.code]
  if (!digit) return false
  // ⌥ or Alt: take it off everything.
  const all = e.altKey
  // AltGr comes as Ctrl + Alt and types a character (@ on many keyboards): not a shortcut.
  if (all && !e.metaKey && e.key !== digit) return false
  // The press already hid or locked what was selected: the browser mustn't take the repeat for its tab keys.
  if (e.repeat) return true
  if (digit === '7') {
    if (!w.selectedIds.length) return false
    void w.tryCommand({ kind: all ? 'unmask' : 'mask' })
    return true
  }
  const flag = digit === '2' ? 'locked' : 'hidden'
  const ids = all ? (w.edits[flag] ?? []) : w.selectedIds
  if (ids.length) w.flagShapes(flag, ids, !all)
  return ids.length > 0
}
