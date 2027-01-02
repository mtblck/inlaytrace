import { useEffect, useRef } from 'react'
import { ALT, MAC, MOD, REDO_KEYS, SHIFT, UNDO_KEYS } from '../lib/keys'
import { setSingleKeys, useSingleKeys } from '../lib/singleKeys'

type Row = { keys: string[]; does: string }

/** The shortcuts panel's headings, in order: each workspace mode with shortcuts of its own, then those that work in all. */
const MODES = ['Clean up mode', 'Edit mode', 'Every mode'] as const

/**
 * Every shortcut, grouped as the panel shows them. The handlers live in
 * state/useKeyboard.ts, canvas/useZoomGestures.ts (zoom) and Canvas.tsx (drag modifiers); keep this list in
 * step with them and with docs/features/keyboard-shortcuts.md.
 */
export const SHORTCUTS: { mode: (typeof MODES)[number]; title: string; rows: Row[] }[] = [
  {
    mode: 'Clean up mode',
    title: 'Clean up',
    rows: [
      { keys: ['C'], does: 'Crop: drag a box on the image, or type its size and place in the panel' },
      { keys: ['Enter'], does: 'Crop to the box' },
      { keys: ['Esc'], does: 'Cancel the box, or the wand’s selection' },
      { keys: ['L'], does: 'Straighten: drag along a line that should be level or upright' },
      { keys: ['B'], does: 'Brush: paint over gaps, holes and blotches' },
      { keys: ['E'], does: 'Eraser: paint the background color over stray marks' },
      { keys: ['D'], does: 'Despeckle: even out noise and specks where you paint' },
      { keys: ['J'], does: 'Heal: fill a mark in from the pixels around it' },
      { keys: ['G'], does: 'Fill: fill the area you click in the brush color' },
      { keys: ['W'], does: `Magic wand: select an area of one color (${SHIFT} click adds)` },
      { keys: ['Delete'], does: 'Clear the wand’s selection to the background' },
      { keys: ['K'], does: 'Keep: paint back in what Remove the background took' },
      { keys: ['R'], does: 'Remove: take away what Remove the background left' },
      { keys: ['T'], does: 'Detail: paint an area to trace at 2×' },
      { keys: ['Y'], does: 'Less detail: take an area back out' },
      { keys: ['[', ']'], does: 'Brush smaller, bigger (every brush)' },
      { keys: [`${SHIFT} [`, `${SHIFT} ]`], does: 'Brush softer, harder' },
      { keys: [`${ALT} click`], does: 'Pick the brush color from the image (Brush, Fill, Magic wand)' },
      { keys: ['Tab', '← ↑ → ↓', 'Enter'], does: 'Fill or Magic wand by keyboard: focus the image, move the crosshair, Enter fills or selects under it' },
      { keys: ['Space drag'], does: 'Pan when zoomed in (or drag with the middle button)' },
      { keys: [`${MOD} +`, `${MOD} −`, `${MOD} 0`], does: 'Zoom the image in, out, back to fit' },
    ],
  },
  {
    mode: 'Edit mode',
    title: 'Tools',
    rows: [
      { keys: ['V'], does: 'Select: pick, move and scale shapes (a click on a grouped shape picks its whole group)' },
      { keys: ['A'], does: 'Direct select: pick one shape, even inside a group, and edit its nodes and curves' },
      { keys: ['Q'], does: 'Lasso: draw a loop, and every shape with a node inside it is selected on its own' },
      { keys: [`${SHIFT} Q`], does: 'Node lasso: draw a loop round nodes to pick them, without the whole shape' },
      { keys: ['Y'], does: `Magic wand: click a shape to select every shape in a similar color (${SHIFT} adds, ${ALT} takes out)` },
      { keys: [`${ALT} ↓`, 'Hold'], does: 'On Select’s, the Pen’s or the Eraser’s button: list the tools that share its slot' },
      { keys: [`${SHIFT} M`], does: `Shape builder: drag across shapes to merge them (${ALT} deletes what you cross)` },
      { keys: ['O'], does: 'Mirror' },
      { keys: ['F'], does: 'Fix in image: open Clean up zoomed on the selected shapes' },
      { keys: ['K'], does: 'Fill: fill a shape, or the area between shapes, with a color' },
      { keys: ['G'], does: 'Gradient: drag across a selected shape to set where its gradient starts and stops' },
      { keys: ['Tab', '← ↑ → ↓', 'Enter'], does: 'Fill or pick by keyboard: focus the image, move the crosshair, fill (or pick) under it' },
      { keys: ['Tab', '← ↑ → ↓', 'Space'], does: 'Pen, Add node, Delete node, Scissors, Pencil, Smooth, Width, Shape, Text, Type on a path, Eraser and Knife by keyboard: focus the image, move the crosshair, Space to put a node or text down, or to start and end a shape, a stroke or a cut' },
      { keys: ['[', ']'], does: 'Direct select: step to the previous or next node (with ' + SHIFT + ', add it to the selection)' },
      { keys: ['P'], does: 'Pen: click for corners, drag for curves, click the first node to close' },
      { keys: ['P'], does: `Pen, on the selected shape: click its outline to add a node, a node to remove it (${SHIFT} draws there instead)` },
      { keys: ['+'], does: `Add node: click any shape’s outline (${ALT} removes instead)` },
      { keys: ['−'], does: `Delete node: click any shape’s node (${ALT} adds instead)` },
      { keys: ['Enter', 'Esc'], does: 'Pen: end an open path as a line' },
      { keys: ['N'], does: 'Pencil: draw freehand, or redraw part of the selected path' },
      { keys: [`${ALT} drag`], does: 'Pencil: smooth the outline you drag along (with Smooth in hand, draw)' },
      { keys: [`${SHIFT} W`], does: `Width: drag out from a line to widen it there, or back to narrow it (${ALT} for one side alone)` },
      { keys: ['M', 'L', '\\'], does: 'Shape: drag a rectangle, an ellipse or a line (a polygon is in the panel)' },
      { keys: ['T'], does: 'Text: click where it should start, then type' },
      { keys: [`${SHIFT} drag`, `${ALT} drag`], does: 'Shape: square, circle or 45° line / draw from the center' },
      { keys: [`${SHIFT} E`], does: 'Eraser: rub out part of the shapes (the selected ones, if any)' },
      { keys: ['C'], does: 'Scissors: click an outline to cut it there (a filled shape takes two cuts)' },
      { keys: ['H', 'Z'], does: `Hand: drag to move around; Zoom: click to zoom in, ${ALT} click to zoom out (Esc goes back to your tool)` },
      { keys: ['I'], does: 'Eyedropper: pick a color from the original image, for the next shape, and the selection if there is one (finish a Pen path first)' },
      { keys: ['Double-click'], does: 'Edit a shape’s nodes (Select); add a node on the outline (Direct select)' },
    ],
  },
  {
    mode: 'Edit mode',
    title: 'Selection',
    rows: [
      { keys: [`${MOD} A`], does: 'Select all shapes, or all nodes with Direct select' },
      { keys: [`${SHIFT} ${MOD} A`], does: 'Deselect' },
      { keys: [`${SHIFT} click`], does: 'Add to or remove from the selection' },
      { keys: ['Drag on empty canvas'], does: 'Select shapes the box touches (or nodes, with Direct select)' },
      { keys: [`${MOD} drag`], does: 'Select only shapes wholly inside the box' },
      { keys: [`${SHIFT} drag`, `${ALT} drag`], does: 'Add to / remove from the selection' },
      { keys: ['Esc'], does: 'Put the Eyedropper, Hand or Zoom away; deselect nodes, then shapes; back to Select' },
      { keys: ['Right-click', 'Menu', `${SHIFT} F10`], does: 'The selection’s menu: Combine, Tidy, paint order, Delete (pointing at one shows it first)' },
    ],
  },
  {
    mode: 'Edit mode',
    title: 'Editing',
    rows: [
      { keys: ['← ↑ → ↓'], does: 'Nudge the selection 1 px' },
      { keys: [`${SHIFT} arrows`], does: 'Nudge 10 px' },
      { keys: [`${SHIFT} drag`], does: 'Move along one axis; scale in proportion; rotate in 15° steps' },
      { keys: [`${ALT} drag`], does: `Move a copy; scale from the center; bend one handle on its own${MAC ? ' (⌘ too)' : ''}` },
      { keys: ['Delete', 'Backspace'], does: 'Delete the selected nodes or shapes' },
      { keys: [`${MOD} C`, `${MOD} X`, `${MOD} V`], does: 'Copy, cut, paste the selected shapes (as SVG, for other apps too)' },
      { keys: [`${SHIFT} ${MOD} V`], does: 'Paste in place' },
      { keys: [`${MOD} D`], does: 'Transform again: repeat the last move, scale, turn, flip or copy (before the first, a copy)' },
      { keys: [`${MOD} J`], does: 'Join the ends of lines: one line closes, several become one; in Direct select, the ends picked' },
      { keys: [`${SHIFT} H`, `${SHIFT} V`], does: 'Flip horizontal / vertical' },
      { keys: [`${MOD} G`, `${SHIFT} ${MOD} G`], does: 'Group / ungroup the selected shapes' },
      { keys: [`${MOD} 7`, `${ALT} ${MOD} 7`], does: 'Use the top shape as a mask / release the mask' },
      { keys: [`${MOD} 2`, `${ALT} ${MOD} 2`], does: 'Lock the selection / unlock everything' },
      { keys: [`${MOD} 3`, `${ALT} ${MOD} 3`], does: 'Hide the selection / show everything' },
      { keys: [`${MOD} ]`, `${MOD} [`], does: 'Bring forward / send backward' },
      { keys: [`${SHIFT} ${MOD} ]`, `${SHIFT} ${MOD} [`], does: 'Bring to front / send to back' },
    ],
  },
  {
    mode: 'Every mode',
    title: 'History',
    rows: [
      { keys: [UNDO_KEYS], does: 'Undo' },
      { keys: [REDO_KEYS, MAC ? '' : 'Ctrl Y'].filter(Boolean), does: 'Redo' },
    ],
  },
  {
    mode: 'Every mode',
    title: 'View',
    rows: [
      { keys: ['H', 'Z', 'I'], does: 'Hand, Zoom, Eyedropper (a wide screen; not in Clean up)' },
      { keys: [`${MOD} =`, `${MOD} −`], does: 'Zoom in / out around the pointer' },
      { keys: [`${MOD} 0`], does: 'Fit to window' },
      { keys: [`${MOD} 1`], does: '100%' },
      { keys: [`${MOD} scroll`, 'Pinch'], does: 'Zoom around the pointer' },
      { keys: [`${SHIFT} R`], does: 'Show or hide the rulers (Trace and Edit)' },
      { keys: [`${MOD} ;`], does: 'Show or hide the guides, with the rulers on' },
      { keys: [`${MOD} U`], does: 'Smart guides on or off (Edit)' },
      { keys: ['← ↑ → ↓', 'Delete'], does: 'Move or remove the guide that has focus' },
      { keys: ['?'], does: 'Show these shortcuts' },
    ],
  },
]

/**
 * The shortcuts panel. A native modal <dialog>: the browser traps focus,
 * closes it on Esc and makes the page behind it inert, with no script of ours.
 */
export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    else if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      aria-labelledby="shortcuts-title"
      onClose={onClose}
      // A click on the backdrop lands on the dialog element itself.
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="m-auto max-h-[85vh] w-[min(720px,calc(100vw-32px))] overflow-y-auto rounded-lg border border-rule bg-paper p-0 text-ink shadow-xl backdrop:bg-ink/30"
    >
      <div className="flex items-center justify-between border-b border-rule px-5 py-3">
        <h2 id="shortcuts-title" className="font-display text-[24px] leading-none">
          Keyboard shortcuts
        </h2>
        <button className="btn h-7 px-2 text-[12.5px]" onClick={onClose} autoFocus>
          Close
        </button>
      </div>
      <SingleKeysSwitch />
      {MODES.map((mode) => (
        <div key={mode} className="border-b border-rule-soft px-5 py-4 last:border-b-0" data-shortcuts-mode={mode}>
          <h3 className="mb-3 text-[13px] font-semibold text-ink">{mode}</h3>
          <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {SHORTCUTS.filter((g) => g.mode === mode).map((g) => (
              <section key={g.title}>
                <h4 className="field-label mb-2">{g.title}</h4>
                <dl className="space-y-1.5">
                  {g.rows.map((r) => (
                    <div key={r.does} className="flex items-baseline justify-between gap-3 text-[13px]">
                      <dt className="text-ink-muted">{r.does}</dt>
                      <dd className="flex shrink-0 flex-wrap justify-end gap-1">
                        {r.keys.map((k) => (
                          <kbd key={k} className="rounded border border-rule bg-paper-sunk px-1.5 py-px font-mono text-[12px] whitespace-nowrap text-ink">
                            {k}
                          </kbd>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </div>
      ))}
      <p className="field-hint border-t border-rule px-5 py-3">Shortcuts don’t fire while you’re typing in a field. Nudges are in pixels of the trace.</p>
    </dialog>
  )
}

/** Turning one-letter shortcuts off (WCAG 2.1.4), for speech input or keys pressed by mistake. */
function SingleKeysSwitch() {
  const on = useSingleKeys()
  return (
    <label className="flex items-start gap-2 border-b border-rule-soft px-5 py-3 text-[13px]">
      <input type="checkbox" className="mt-0.5" checked={on} onChange={(e) => setSingleKeys(e.target.checked)} data-single-keys="" />
      <span>
        One-letter shortcuts
        <span className="block text-ink-muted">Letters, digits and other single keys (? and [ ] too) pick tools and views and size the brush. Turn them off if you use speech input or press them by mistake; shortcuts with {MOD}, and Delete, Esc, Enter, Space and the arrows, still work. The Keyboard shortcuts button opens this list either way.</span>
      </span>
    </label>
  )
}
