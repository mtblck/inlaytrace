/**
 * Edit's commands that change the selection's outlines: Combine, Tidy and
 * Simplify. Hovering or focusing a button draws its result on the canvas
 * before it's pressed (state/editing/useCommands).
 */
import { useEffect, useMemo, useState } from 'react'
import type { BooleanOp } from '../lib/boolean'
import type { Command } from '../lib/commands'
import type { DocPath } from '../lib/doc'
import { ALT, TOUCH } from '../lib/keys'
import { TIDY_KINDS, TIDY_LABEL, tidyFits, type TidyKind } from '../lib/tidy'

type Preview = (c: Command | null) => void

/** The handlers that preview `c` while a control is hovered or focused. */
export const previewOn = (onPreview: Preview | undefined, c: Command) =>
  onPreview
    ? {
        onPointerEnter: () => onPreview(c),
        onPointerLeave: () => onPreview(null),
        onFocus: () => onPreview(c),
        onBlur: () => onPreview(null),
      }
    : {}

/**
 * Pathfinder-style booleans on two or more filled shapes. The back shape (lowest
 * in paint order) keeps its colour; Subtract cuts the front shapes out of it;
 * Divide keeps every overlap as its own piece. Keyed to the selection, so an
 * error clears when it changes.
 */
export function CombineFields(p: { shapes: number; maskable?: boolean; masked?: boolean; onCombine: (op: BooleanOp) => Promise<string | null>; onCommand?: (c: Command) => Promise<string | null>; onPreview?: Preview }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (what: () => Promise<string | null> | undefined) => {
    if (busy) return
    p.onPreview?.(null)
    setBusy(true)
    setError((await what()) ?? null)
    setBusy(false)
  }
  return (
    <div className="space-y-1.5" data-combine="">
      <span className="field-label">Combine</span>
      <div className="grid grid-cols-4 gap-1" role="group" aria-label="Combine">
        {(
          [
            ['unite', 'Unite', 'Join the shapes into one, in the back shape’s color'],
            ['subtract', 'Subtract', 'Cut the front shapes out of the back one'],
            ['intersect', 'Intersect', 'Keep only where every shape overlaps'],
            ['divide', 'Divide', 'Split into pieces at every edge, each in the color on top'],
          ] as const
        ).map(([op, label, hint]) => (
          <button key={op} className="btn h-7 px-1 text-[12px]" disabled={p.shapes < 2} aria-disabled={busy || undefined} onClick={() => void run(() => p.onCombine(op))} title={hint} {...previewOn(p.onPreview, { kind: 'combine', op })}>
            {label}
          </button>
        ))}
      </div>
      {(p.maskable || p.masked) && p.onCommand && (
        // aria-disabled, not disabled: focus would move from the one pressed to the other, and show its result instead.
        <div className="grid grid-cols-2 gap-1" role="group" aria-label="Clip mask">
          {(
            [
              ['mask', 'Use top as mask', 'Show the other shapes only inside the top one, which stops being drawn itself', p.maskable],
              ['unmask', 'Release mask', 'Show the shapes whole again, with the mask back as a shape', p.masked],
            ] as const
          ).map(([kind, label, hint, on]) => (
            <button key={kind} className={`btn h-7 px-1 text-[12px] ${on ? '' : 'cursor-default opacity-45 hover:border-rule'}`} aria-disabled={busy || !on || undefined} onClick={() => on && void run(() => p.onCommand?.({ kind }))} title={hint} {...previewOn(on ? p.onPreview : undefined, { kind })}>
              {label}
            </button>
          ))}
        </div>
      )}
      {p.shapes < 2 ? <p className="field-hint">Select two or more shapes to combine them.</p> : p.onPreview && <p className="field-hint">Point at a button to see what it does first.</p>}
      {error && (
        <p role="alert" className="text-[12.5px] text-accent">
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * Tidy (after Vezeria's tidy shapes): redraw each selected shape as the clean
 * circle, ellipse, rectangle, polygon or star it's closest to. With one shape
 * selected, the closest is marked and each button says how near it comes.
 */
export function TidyFields(p: { paths: DocPath[]; onCommand: (c: Command) => Promise<string | null>; onPreview?: Preview }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const one = p.paths.length === 1 ? p.paths[0] : null
  const fits = useMemo(() => (one ? tidyFits(one.d) : null), [one])
  if (!p.paths.length || (one && !fits)) return null
  const best = fits?.[0]?.kind
  const offered: TidyKind[] = fits ? TIDY_KINDS.filter((k) => fits.some((f) => f.kind === k)) : TIDY_KINDS
  // While one runs the buttons stay focusable (aria-disabled): a disabled button would drop the focus.
  const run = async (shape: TidyKind | 'best') => {
    if (busy) return
    p.onPreview?.(null)
    setBusy(true)
    setError(await p.onCommand({ kind: 'tidy', shape }))
    setBusy(false)
  }
  const label = (k: TidyKind) => {
    const fit = fits?.find((f) => f.kind === k)
    return fit?.points ? `${TIDY_LABEL[k]} (${fit.points})` : TIDY_LABEL[k]
  }
  return (
    <div className="space-y-1.5" data-tidy="">
      <span className="field-label">Tidy</span>
      <div className="grid grid-cols-3 gap-1" role="group" aria-label="Tidy into">
        {offered.map((k) => (
          <button
            key={k}
            className={`btn h-7 px-1 text-[12px] ${k === best ? 'border-[var(--c-accent)]' : ''}`}
            aria-disabled={busy || undefined}
            onClick={() => void run(k)}
            title={`Redraw as a clean ${TIDY_LABEL[k].toLowerCase()}${k === best ? ' (the closest fit)' : ''}`}
            aria-describedby={k === best ? 'tidy-best' : undefined}
            data-tidy-kind={k}
            {...previewOn(p.onPreview, { kind: 'tidy', shape: k })}
          >
            {label(k)}
          </button>
        ))}
      </div>
      <p className="field-hint" id="tidy-best">
        {best
          ? `Closest: ${TIDY_LABEL[best].toLowerCase()}. Holes and separate pieces stay as they are.`
          : `Each shape is redrawn as the shape you pick. Holes and separate pieces stay as they are.`}
      </p>
      {!one && (
        <button className="btn w-full" aria-disabled={busy || undefined} onClick={() => void run('best')} {...previewOn(p.onPreview, { kind: 'tidy', shape: 'best' })}>
          Tidy each into its closest shape
        </button>
      )}
      {error && (
        <p role="alert" className="text-[12.5px] text-accent">
          {error}
        </p>
      )}
    </div>
  )
}

/** Re-fit the selection with fewer nodes. Shows the count before and after, when that's quick to work out. */
export function SimplifyFields({ now, preview, onSimplify, shared, onPreview }: { now: number | null; preview: (t: number) => Promise<number | null>; onSimplify: (t: number) => void; shared: boolean; onPreview?: Preview }) {
  const [tolerance, setTolerance] = useState(1)
  // Worked out once things settle, not on every render: during a drag the
  // selection changes on every pointer move.
  const [after, setAfter] = useState<number | null>(null)
  useEffect(() => {
    setAfter(null)
    let stale = false
    // A count that can't be worked out leaves the plain "Simplify".
    const t = setTimeout(() => preview(tolerance).then((n) => stale || setAfter(n), () => {}), 250)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [preview, tolerance])
  const command: Command = { kind: 'simplify', tolerance }
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between">
        <label htmlFor="simplify-tol" className="field-label">
          Simplify
        </label>
        <span className="num">±{tolerance.toFixed(2)} px</span>
      </div>
      <input
        id="simplify-tol"
        type="range"
        min={0.25}
        max={4}
        step={0.25}
        value={tolerance}
        onChange={(e) => {
          setTolerance(Number(e.target.value))
          // Dragging the slider shows the result at each step, as hovering the button does.
          onPreview?.({ kind: 'simplify', tolerance: Number(e.target.value) })
        }}
        onBlur={() => onPreview?.(null)}
        className="w-full accent-[var(--c-accent)]"
      />
      <button
        className="btn w-full"
        onClick={() => {
          onPreview?.(null)
          onSimplify(tolerance)
        }}
        disabled={now !== null && after !== null && after >= now}
        {...previewOn(onPreview, command)}
      >
        {now !== null && after !== null ? (after < now ? `Simplify: ${now} → ${after} nodes` : `Already as simple (${now} nodes)`) : 'Simplify'}
      </button>
      <p className="field-hint">
        {shared
          ? 'An edge shared with a neighboring shape is re-fitted once, in both, so they still meet exactly.'
          : 'Neighboring shapes no longer share the simplified edges exactly (Move shared edges is off).'}
      </p>
    </div>
  )
}

/** The Shape builder's settings: whether a drag merges or deletes (Alt swaps it for one drag), and why the last one did nothing. */
export function BuilderFields(p: { remove: boolean; onRemove: (on: boolean) => void; error: string | null }) {
  return (
    <div className="space-y-1.5" data-builder-fields="">
      <span className="field-label" id="builder-drag">A drag</span>
      <div role="radiogroup" aria-labelledby="builder-drag" className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-rule bg-rule">
        {(
          [
            [false, 'Merge'],
            [true, 'Delete'],
          ] as const
        ).map(([on, label]) => (
          <button
            key={label}
            role="radio"
            aria-checked={p.remove === on}
            onClick={() => p.onRemove(on)}
            className={`py-1.5 text-[13px] ${p.remove === on ? 'bg-paper font-medium text-accent' : 'bg-paper-sunk text-ink hover:bg-paper'}`}
            data-builder-mode={on ? 'remove' : 'merge'}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="field-hint">
        {p.remove ? 'Drag across shapes, or click one, to delete them.' : 'Drag across shapes to merge them into one, in the color of the first shape you cross.'}
        {TOUCH ? '' : ` Hold ${ALT} to ${p.remove ? 'merge' : 'delete'} instead.`} From the keyboard, select the shapes and use Unite (which keeps the back shape’s color) or Delete.
      </p>
      {p.error && (
        <p role="alert" className="text-[12.5px] text-accent">
          {p.error}
        </p>
      )}
    </div>
  )
}
