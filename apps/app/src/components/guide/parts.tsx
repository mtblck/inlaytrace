/**
 * The guided trace's small parts: a look's card, the before and after slider, and the
 * segmented, toggle and stepper fields its steps are built from (Guide.tsx).
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { LOOKS, presetNameOf, type Choice } from '../../lib/guide'

export function useSvgUrl(svg: string) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!svg) return setUrl('')
    const u = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [svg])
  return url
}

export function LookCard({ look, svg, full, sharpening, line, on, best, onPick }: { look: (typeof LOOKS)[number]; svg: string | null | undefined; full: boolean; sharpening: boolean; line: string | null; on: boolean; best: string | null; onPick: () => void }) {
  // The card being traced says the tracer's step; a screen reader hears the plain word.
  const told = (plain: string) =>
    line ? (
      <>
        <span className="sr-only">{plain}</span>
        <span aria-hidden="true" data-trace-line="">
          {line}…
        </span>
      </>
    ) : (
      plain
    )
  const url = useSvgUrl(svg ?? '')
  return (
    <button
      role="radio"
      aria-checked={on}
      onClick={onPick}
      className={`group relative flex flex-col overflow-hidden rounded-xl border bg-paper text-left ${on ? 'border-ink shadow-[0_0_0_2px_var(--c-ink)]' : 'border-rule hover:border-ink-muted'}`}
      data-look={look.id}
      data-look-quality={svg ? (full ? 'full' : 'quick') : undefined}
    >
      <span className="checker relative grid aspect-[4/3] place-items-center border-b border-rule p-3">
        {url ? <img src={url} alt="" className="max-h-full max-w-full object-contain" /> : <span className="num px-2 text-center text-[12.5px]">{svg === null ? 'No preview' : told('Tracing…')}</span>}
        {url && sharpening && <span className="absolute right-2 bottom-2 max-w-[calc(100%-1rem)] rounded bg-ink/70 px-2 py-0.5 text-right text-[11.5px] text-paper">{told('Sharpening…')}</span>}
        {best && <span className="absolute top-2 left-2 max-w-[calc(100%-2.75rem)] truncate rounded-full bg-[#f2c230] px-2 py-0.5 text-[11.5px] font-semibold text-[#1b1b1b]">{best}</span>}
        <span className={`absolute top-2 right-2 size-4 rounded-full border-2 ${on ? 'border-ink bg-paper shadow-[inset_0_0_0_3px_var(--c-paper),inset_0_0_0_8px_var(--c-ink)]' : 'border-rule bg-paper'}`} aria-hidden="true" />
      </span>
      <span className="p-3">
        <span className="block text-[14.5px] font-semibold">{look.title}</span>
        <span className="block text-[12px] text-ink-muted" data-look-preset="">
          {presetNameOf(look)} preset
        </span>
        <span className="mt-1.5 block text-[12.5px] leading-snug text-ink-muted">{look.hint}</span>
      </span>
    </button>
  )
}

// ---- 3 · Tidy up ------------------------------------------------------------

/** The original on the left and the trace on the right, parted by a handle. */
export function Compare({ imageUrl, svg, aspect = 1 }: { imageUrl: string; svg: string; aspect?: number }) {
  const url = useSvgUrl(svg)
  const [at, setAt] = useState(50)
  const box = useRef<HTMLDivElement>(null)
  const follow = (e: ReactPointerEvent) => {
    const r = box.current?.getBoundingClientRect()
    if (r && r.width) setAt(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)))
  }
  const onKey = (e: ReactKeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2
    const next = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? at - step : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? at + step : e.key === 'Home' ? 0 : e.key === 'End' ? 100 : null
    if (next === null) return
    e.preventDefault()
    setAt(Math.min(100, Math.max(0, next)))
  }
  return (
    <div className="relative mx-auto w-full max-w-[640px]">
      {/* As wide as fits the window's height too (`aspect` is width over height), so a tall image shows whole beside the settings; never so narrow the handle and labels don't fit. */}
      <div ref={box} className="checker relative mx-auto overflow-hidden rounded-lg border border-rule" style={{ maxWidth: `max(min(100%, 240px), min(100%, calc((100dvh - 16rem) * ${aspect})))` }}>
        <img src={imageUrl} alt="Your image" className="block h-auto w-full" data-guide-compare="" />
        {url && <img src={url} alt="The trace" className="checker absolute inset-0 h-full w-full object-contain" style={{ clipPath: `inset(0 0 0 ${at}%)` }} />}
        <span className="pointer-events-none absolute top-2 left-2 rounded bg-ink/70 px-2 py-0.5 text-[12px] text-paper">Your image</span>
        <span className="pointer-events-none absolute top-2 right-2 rounded bg-ink/70 px-2 py-0.5 text-[12px] text-paper">SVG</span>
        {/* The split handle, as in the main view (Canvas.tsx): a line down the image with a round grip at its middle. */}
        <div
          role="slider"
          tabIndex={0}
          aria-label="Compare: drag to show more of your image or of the SVG"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(at)}
          data-guide-split
          onKeyDown={onKey}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            follow(e)
          }}
          onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && follow(e)}
          className="absolute top-0 bottom-0 -ml-3 w-6 cursor-ew-resize"
          style={{ left: `${at}%`, touchAction: 'none' }}
        >
          <div className="mx-auto h-full w-0.5 bg-white shadow-[0_0_0_1px_rgb(22_32_28/0.55)]" />
          <div className="absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#16201c] bg-mark text-mark-ink shadow-sm">
            <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M5 3 1 7l4 4M9 3l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" />
            </svg>
          </div>
        </div>
      </div>
    </div>
  )
}

export function Segmented<T>({ label, options, value, onPick, hint }: { label: string; options: Choice<T>[]; value: Choice<T> | null; onPick: (v: T) => void; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <span className="text-[13.5px] font-semibold">{label}</span>
      <div role="radiogroup" aria-label={label} className={`grid ${options.length === 2 ? 'grid-cols-2' : 'grid-cols-3'} gap-px overflow-hidden rounded-md border border-rule bg-rule`}>
        {options.map((o) => {
          const on = value?.label === o.label
          return (
            <button key={o.label} role="radio" aria-checked={on} onClick={() => !on && onPick(o.value)} className={`py-2 text-[13px] ${on ? 'bg-[#f2c230] font-semibold text-[#1b1b1b]' : 'bg-paper-sunk text-ink hover:bg-paper'}`}>
              {o.label}
            </button>
          )
        })}
      </div>
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  )
}

export function Toggle({ label, hint, checked, onChange, disabled = false }: { label: string; hint: ReactNode; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="flex items-start gap-3">
      <input id={id} type="checkbox" role="switch" className="switch mt-0.5 shrink-0" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-describedby={`${id}-hint`} />
      <label htmlFor={id} className="text-[13.5px]">
        <span className="block font-semibold">{label}</span>
        <span id={`${id}-hint`} className="field-hint block">
          {hint}
        </span>
      </label>
    </div>
  )
}

export function Stepper({ label, value, min, max, onChange, hint }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; hint: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <span className="text-[13.5px] font-semibold">{label}</span>
        <span className="num" aria-live="polite">
          {value}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button className="btn size-9 justify-center p-0 text-[18px]" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} aria-label={`Fewer ${label.toLowerCase()}`}>
          −
        </button>
        <input type="range" className="range flex-1" min={min} max={max} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
        <button className="btn size-9 justify-center p-0 text-[18px]" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} aria-label={`More ${label.toLowerCase()}`}>
          +
        </button>
      </div>
      <p className="field-hint">{hint}</p>
    </div>
  )
}
