/** Questions the panel asks before going on: what to do with shapes outside an SVG's artboard, and whether a setting may discard edits (Undo brings them back; what can't be undone asks in ConfirmDialog.tsx). */

import { useEffect } from 'react'
import type { Workspace } from '../../state/useWorkspace'

export function Prompts(w: Workspace) {
  const { chooseOutside, setPending, source, setPanelDown } = w
  const pending = w.pending?.title ? null : w.pending
  // A question for you never waits out of sight: on a phone, the tucked panel comes back up and scrolls to it.
  useEffect(() => {
    if (!pending) return
    setPanelDown(false)
    requestAnimationFrame(() => document.querySelector('[data-pending-prompt]')?.scrollIntoView({ block: 'nearest' }))
  }, [pending, setPanelDown])
  return (
    <>
      {source?.svg && source.svg.outside > 0 && !source.svg.outsideChoice && !pending && (
        <div role="alertdialog" aria-labelledby="outside-msg" className="border-b border-rule bg-accent-dim px-5 py-4" data-svg-outside={source.svg.outside}>
          <p id="outside-msg" className="text-[13.5px] text-ink">
            {source.svg.outside === 1 ? 'One shape sits' : `${source.svg.outside} shapes sit`} outside this SVG’s artboard, so the file never shows {source.svg.outside === 1 ? 'it' : 'them'}. Delete{' '}
            {source.svg.outside === 1 ? 'it' : 'them'}, or keep {source.svg.outside === 1 ? 'it' : 'them'} and grow the artboard to show everything?
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {/* With every shape outside, deleting would leave nothing to edit. */}
            {source.svg.outside < source.svg.trace.paths.length && (
              <button className="btn btn-primary" autoFocus onClick={() => chooseOutside('delete')}>
                Delete {source.svg.outside === 1 ? 'it' : 'them'}
              </button>
            )}
            <button className={source.svg.outside < source.svg.trace.paths.length ? 'btn' : 'btn btn-primary'} onClick={() => chooseOutside('keep')}>
              Keep and grow the artboard
            </button>
          </div>
        </div>
      )}
      {pending && (
        <div role="alertdialog" aria-labelledby="pending-msg" className="border-b border-rule bg-accent-dim px-5 py-4" data-pending-prompt="">
          <p id="pending-msg" className="text-[13.5px] text-ink">
            {pending.message}
          </p>
          {/* Keeping your edits is the main button; discarding them is the one you choose on purpose. Long labels wrap. */}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn btn-primary" autoFocus onClick={() => setPending(null)}>
              Keep editing
            </button>
            <button
              className="btn h-auto min-h-8 py-1 text-left whitespace-normal"
              onClick={() => {
                const run = pending.run
                setPending(null)
                run()
              }}
            >
              {pending.confirm}
            </button>
          </div>
        </div>
      )}
    </>
  )
}
