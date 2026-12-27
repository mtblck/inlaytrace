import { useId, type ReactNode } from 'react'
import { Row, useRowOpen } from '../Rows'

/**
 * `phone` names the dock views (Trace on a phone) that show this section: see index.css's [data-phone-show].
 * With `row`, it is one of the rail's rows (components/Rows.tsx): folded to its title and `summary` unless open.
 * With `sub`, it belongs to that row, shown only while the row is open.
 */
export function Section({ title, action, phone, row, summary, tool, sub, children }: { title: string; action?: ReactNode; phone?: string; row?: string; summary?: ReactNode; tool?: boolean; sub?: string; children: ReactNode }) {
  const slug = title.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')
  const subOpen = useRowOpen(sub)
  if (row)
    return (
      <Row id={row} title={title} summary={summary} action={action} tool={tool} phone={phone} section={slug}>
        {children}
      </Row>
    )
  return (
    <section className="border-b border-rule px-5 py-5" hidden={!subOpen} data-phone={phone} data-section={slug}>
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
