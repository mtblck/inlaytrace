/** Beside a mode's name: the drawing's shapes have been edited, and no longer follow the trace. */
export function EditedDot() {
  return (
    <span className="inline-block size-1.5 rounded-full bg-accent" data-edited="">
      <span className="sr-only">(edited)</span>
    </span>
  )
}
