/** A length in mm for a Make card's options: emptied while typing without changing anything, kept within its range when left. */
import { useId, useState, type ReactNode } from 'react'

const number = 'num w-20 rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]'

type Props = { label: ReactNode; value: number; min: number; max: number; step: number; onChange: (mm: number) => void; describedBy?: string; data?: string }

export function MmField({ label, value, min, max, step, onChange, describedBy, data }: Props) {
  const id = useId()
  const unit = useId()
  // What is typed, while it is typed: an empty or half-typed field doesn't set the option.
  const [typed, setTyped] = useState<string | null>(null)
  const keep = (n: number) => Math.min(max, Math.max(min, n))
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="field-label w-24">
        {label}
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        className={number}
        value={typed ?? String(value)}
        aria-describedby={[unit, describedBy].filter(Boolean).join(' ')}
        onChange={(e) => {
          const n = e.target.valueAsNumber
          // A number past the range shows as the one taken; an empty or half-typed one stays as typed.
          setTyped(Number.isFinite(n) && keep(n) !== n ? String(keep(n)) : e.target.value)
          if (Number.isFinite(n)) onChange(keep(n))
        }}
        onBlur={() => setTyped(null)}
        data-mm={data}
      />
      <span id={unit} className="field-hint">
        mm
      </span>
    </div>
  )
}
