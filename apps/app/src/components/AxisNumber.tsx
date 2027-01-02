/** A number with its label above it, kept between two limits; `action` is a small button beside the label. */
export function AxisNumber(props: { id: string; label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; action?: [string, () => void] }) {
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor={props.id} className="field-label">
          {props.label}
        </label>
        {props.action && (
          <button className="text-[12.5px] text-ink-muted hover:text-ink" onClick={props.action[1]}>
            {props.action[0]}
          </button>
        )}
      </div>
      <input
        id={props.id}
        type="number"
        className="mt-1 w-full rounded-md border border-rule bg-paper px-2 py-1.5 font-mono text-[13px]"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => {
          const n = Number(e.target.value)
          if (e.target.value !== '' && Number.isFinite(n)) props.onChange(Math.min(props.max, Math.max(props.min, n)))
        }}
      />
    </div>
  )
}
