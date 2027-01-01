/** The platform's names for the modifier keys, for labels and tooltips. */
export const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
/** The platform's command key, for labels: ⌘ on a Mac, Ctrl elsewhere. */
export const MOD = MAC ? '⌘' : 'Ctrl'
/** A touch screen with no mouse: hints say tap and leave out keys there's no keyboard for. */
export const TOUCH = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches
export const ALT = MAC ? '⌥' : 'Alt'
/** Held while dragging a curve's handle: that handle alone. */
export const ONE_HANDLE = MAC ? '⌘ or ⌥' : 'Alt'
export const SHIFT = MAC ? '⇧' : 'Shift'
/** Undo and Redo's keys, for the panel and for tooltips. */
export const UNDO_KEYS = `${MOD} Z`
export const REDO_KEYS = MAC ? '⇧⌘ Z' : 'Ctrl Shift Z'
