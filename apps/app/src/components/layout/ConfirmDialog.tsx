/** The popup that asks before something that can't be undone: Start over, opening another image over your edits, changing a set. */
import { useEffect, useRef } from 'react'
import type { Pending } from '../../state/useOpening'

export function ConfirmDialog({ pending, setPending }: { pending: Pending; setPending: (p: Pending | null) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const keep = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    ref.current?.showModal()
    // React's autoFocus writes no attribute, so the browser would pick the first button, the one that discards.
    keep.current?.focus()
  }, [])
  // Closed by the browser before it leaves the page, so focus goes back to what had it.
  const close = () => ref.current?.close()
  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-msg"
      onClose={() => setPending(null)}
      // A click on the backdrop lands on the dialog element itself.
      onClick={(e) => e.target === e.currentTarget && close()}
      className="m-auto w-[min(420px,calc(100vw-32px))] rounded-lg border border-rule bg-paper p-0 text-ink shadow-xl backdrop:bg-ink/30"
      data-confirm-dialog=""
    >
      <div className="p-5">
        <h2 id="confirm-title" className="font-display text-[22px] leading-tight">
          {pending.title}
        </h2>
        <p id="confirm-msg" className="mt-2 wrap-anywhere text-[13.5px] text-ink-muted">
          {pending.message}
        </p>
        {/* Keeping your work is the main button, and has focus; discarding it is the one you choose on purpose. Long labels wrap. */}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            className="btn h-auto min-h-9 py-1 whitespace-normal pointer-coarse:min-h-11"
            onClick={() => {
              close()
              setPending(null)
              pending.run()
            }}
          >
            {pending.confirm}
          </button>
          <button className="btn btn-primary pointer-coarse:min-h-11" ref={keep} onClick={close}>
            Keep editing
          </button>
        </div>
      </div>
    </dialog>
  )
}
