/** The platform's names for the modifier keys, for labels and tooltips. */
export const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
/** The platform's command key, for labels: ⌘ on a Mac, Ctrl elsewhere. */
export const MOD = MAC ? '⌘' : 'Ctrl'
export const ALT = MAC ? '⌥' : 'Alt'
export const SHIFT = MAC ? '⇧' : 'Shift'
/** Undo and Redo's keys, for the panel and for tooltips. */
export const UNDO_KEYS = `${MOD} Z`
export const REDO_KEYS = MAC ? '⇧⌘ Z' : 'Ctrl Shift Z'
