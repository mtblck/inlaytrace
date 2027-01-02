import { useId, type ReactNode } from 'react'
import { Row, useRowOpen } from '../Rows'

/**
 * With `row`, it is one of the rail's rows (components/Rows.tsx): folded to its title and `summary` unless open.
 * With `sub`, it belongs to that row, shown only while the row is open.
 */
export function Section({ title, action, row, summary, tool, sub, children }: { title: string; action?: ReactNode; row?: string; summary?: ReactNode; tool?: boolean; sub?: string; children: ReactNode }) {
  const slug = title.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')
  const subOpen = useRowOpen(sub)
  if (row)
    return (
      <Row id={row} title={title} summary={summary} action={action} tool={tool} section={slug}>
        {children}
      </Row>
    )
  return (
    <section className="border-b border-rule px-5 py-5 max-lg:scroll-mt-14" hidden={!subOpen} data-section={slug}>
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[13px] font-semibold text-ink">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

export function Slider(props: {
  label: string
  value: number
  min: number
  max: number
  step: number
  hint: string
  format: (v: number) => string
  onChange: (v: number) => void
}) {
  const id = useId()
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="field-label">
          {props.label}
        </label>
        <output htmlFor={id} className="num">
          {props.format(props.value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        className="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        aria-describedby={`${id}-hint`}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
      <p id={`${id}-hint`} className="field-hint">
        {props.hint}
      </p>
    </div>
  )
}

/** One of two or three, side by side; `value` undefined where the selection's differ. */
export function Choice<T extends string>(props: { label: string; value: T | undefined; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div className="space-y-1.5">
      <span className="field-label">
        {props.label}
        {props.value === undefined && <span className="text-ink-muted"> (mixed)</span>}
      </span>
      <div role="radiogroup" aria-label={props.value === undefined ? `${props.label}, mixed` : props.label} className={`grid ${props.options.length === 3 ? 'grid-cols-3' : 'grid-cols-2'} gap-px overflow-hidden rounded-md border border-rule bg-rule`}>
        {props.options.map(([v, l]) => (
          <button
            key={v}
            role="radio"
            aria-checked={props.value === v}
            onClick={() => props.onChange(v)}
            className={`py-1.5 text-[13px] ${props.value === v ? 'bg-paper font-medium text-accent' : 'bg-paper-sunk text-ink hover:bg-paper'}`}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  )
}
