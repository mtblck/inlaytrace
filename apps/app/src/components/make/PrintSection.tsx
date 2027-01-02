/**
 * The 3D print card's options (make/print3d): what to make (a layered
 * relief, a cookie cutter or a keychain), its sizes, which colors stand
 * tallest, the file type, and a preview of the model seen from the front and
 * above. A failed download says so at the top of the panel (SidePanel).
 */
import { useDeferredValue, useId, useMemo, useState } from 'react'
import { PRINT_KINDS, type PrintFormat, type PrintKind, type PrintOptions } from '../../make/options'
import { PRINT_LIMITS, printModel, printProblem, problemField, type PrintModel, type SizeField } from '../../make/print3d/model'
import { previewSvg } from '../../make/print3d/preview'
import { Row } from '../Rows'
import type { Doc } from '../../lib/doc'
import { useFlatDoc } from '../../lib/flat'
import type { Workspace } from '../../state/useWorkspace'

const select = 'min-w-0 flex-1 rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]'
const number = 'num w-20 rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]'

const KINDS: { id: PrintKind; label: string; hint: string }[] = [
  { id: 'relief', label: 'Layered relief', hint: 'A plate with each color standing on it at its own height, so the picture shows in one filament, and a multicolor printer can give each color its own.' },
  { id: 'cutter', label: 'Cookie cutter', hint: 'A thin wall around the art’s outline, with a wide flange at the bottom to press on. Print it flange down: it’s mirrored, so the cookie comes out the right way around when you turn it over to cut.' },
  { id: 'keychain', label: 'Keychain', hint: 'The art raised on a plate that follows its outline, with a ring at the top for a key ring.' },
]

const FORMATS: { id: PrintFormat; label: string }[] = [
  { id: '3mf', label: '3MF' },
  { id: 'stl', label: 'STL' },
]

const mm = (v: number) => `${Math.round(v * 10) / 10} mm`

/** How the colors stand: "3 colors, 1 mm apart", or with more colors than layers, "24 colors at 15 heights, 0.2 mm apart". */
function heights(m: { colors: number; steps: number }, raise: number): string | undefined {
  if (m.steps < 2) return undefined
  const apart = `${Math.round((raise / m.steps) * 100) / 100} mm apart`
  return m.steps === m.colors ? `${m.colors} colors, ${apart}.` : `${m.colors} colors at ${m.steps} heights, ${apart}.`
}

/** A new kind's own sizes, except where the person changed one from the last kind's: their width stays. */
function toKind(was: PrintOptions, kind: PrintKind): PrintOptions {
  const own = PRINT_KINDS[kind]
  const before = PRINT_KINDS[was.kind]
  const keep = (key: keyof typeof own) => (was[key] !== before[key] ? was[key] : own[key])
  return { ...was, kind, width: keep('width'), base: keep('base'), raise: keep('raise') }
}

/** The preview's model, or why there is none; `bad` when the options it was made from had a size out of range. */
type Built = { model: PrintModel | null; error: string | null; bad: boolean }

export function PrintSection({ doc: whole, edits, jobs }: Workspace & { doc: Doc }) {
  const { flat: doc } = useFlatDoc(whole)
  const { print: o, setPrint } = jobs
  const set = (patch: Partial<PrintOptions>) => setPrint((was) => ({ ...was, ...patch }))
  const ids = { kind: useId(), width: useId(), base: useId(), raise: useId(), height: useId(), tallest: useId(), format: useId(), note: useId() }
  const kind = KINDS.find((k) => k.id === o.kind) ?? KINDS[0]
  const problem = printProblem(o)
  const flagged = problemField(o)
  // The preview follows the fields a moment behind, on a coarser grid than the file, so typing stays quick.
  // The file type doesn't change the model, so it isn't made again for it.
  const { kind: k, width, base, raise, height, tallest, noBackground } = useDeferredValue(o)
  const built = useMemo((): Built => {
    const shape: PrintOptions = { kind: k, width, base, raise, height, tallest, noBackground, format: '3mf' }
    if (printProblem(shape)) return { model: null, error: null, bad: true }
    try {
      return { model: printModel(doc, edits.inks, shape, false), error: null, bad: false }
    } catch (error) {
      return { model: null, error: error instanceof Error ? error.message : String(error), bad: false }
    }
  }, [doc, edits.inks, k, width, base, raise, height, tallest, noBackground])
  // While a size is being retyped (from 150 to 1 to 15), the last good preview of this drawing and kind
  // stays, so the panel doesn't jump; it also stands in while the preview catches up with the fields.
  const [good, setGood] = useState<{ model: PrintModel; doc: Doc; kind: PrintKind } | null>(null)
  if (built.model && built.model !== good?.model) setGood({ model: built.model, doc, kind: k })
  const waiting = !!problem || built.bad
  const model = built.model ?? (waiting && good?.doc === doc && good.kind === o.kind ? good.model : null)
  const preview = useMemo(() => (model?.parts.length ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(previewSvg(model))}` : null), [model])
  const empty = !waiting && !built.error && !built.model?.parts.length
  const note = problem ?? built.error ?? (empty ? 'There’s nothing to print: every color is removed, or the shapes are too small at this width.' : '')
  const field = (key: SizeField, label: string, hint?: string) => {
    const [min, max] = PRINT_LIMITS[key]
    const bad = flagged === key
    const hintId = `${ids[key]}-hint`
    return (
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={ids[key]} className="field-label w-24">
          {label}
        </label>
        <input
          id={ids[key]}
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={key === 'width' || key === 'height' ? 1 : 0.1}
          className={number}
          value={Number.isFinite(o[key]) ? o[key] : ''}
          aria-invalid={bad || undefined}
          aria-describedby={[`${ids[key]}-unit`, hint ? hintId : '', bad ? ids.note : ''].filter(Boolean).join(' ')}
          onChange={(e) => set({ [key]: e.target.valueAsNumber })}
        />
        <span id={`${ids[key]}-unit`} className="field-hint">
          mm
        </span>
        {hint && (
          <p id={hintId} className="field-hint w-full">
            {hint}
          </p>
        )}
      </div>
    )
  }
  const summary = problem ? 'Needs sizes' : `${kind.label}, ${mm(o.width)} wide`
  return (
    <Row id="print3d" title="3D print" summary={summary}>
      <div className="space-y-3 px-5 pb-4" data-print3d="">
        {preview && (
          <img src={preview} alt={`The ${kind.label.toLowerCase()} seen from the front and above, in the drawing’s colors`} className="block max-h-56 w-full rounded-md border border-rule bg-white object-contain p-2" data-print3d-preview="" />
        )}
        {/* Always there, so a screen reader hears the note when it changes. */}
        <p id={ids.note} role="status" className="field-hint text-accent empty:hidden" data-print3d-note="">
          {note}
        </p>
        <div>
          <div className="flex items-center gap-2">
            <label htmlFor={ids.kind} className="field-label w-24">
              Make
            </label>
            <select id={ids.kind} className={select} value={o.kind} aria-describedby={`${ids.kind}-hint`} onChange={(e) => setPrint((was) => toKind(was, e.target.value as PrintKind))}>
              {KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <p id={`${ids.kind}-hint`} className="field-hint mt-1">
            {kind.hint}
          </p>
        </div>
        {field('width', 'Width', model ? `The art is ${Math.round(model.art.width)} × ${Math.round(model.art.depth)} mm.` : undefined)}
        {o.kind === 'cutter' ? (
          field('height', 'Height')
        ) : (
          <>
            {field('base', 'Plate')}
            {field('raise', 'Relief', model ? heights(model, o.raise) : undefined)}
            <div className="flex items-center gap-2">
              <label htmlFor={ids.tallest} className="field-label w-24">
                Tallest
              </label>
              <select id={ids.tallest} className={select} value={o.tallest} onChange={(e) => set({ tallest: e.target.value as PrintOptions['tallest'] })}>
                <option value="dark">Dark colors</option>
                <option value="light">Light colors</option>
              </select>
            </div>
          </>
        )}
        {o.kind === 'relief' && (
          <label className="flex items-start justify-between gap-3">
            <span>
              <span className="block text-[13px] font-medium text-ink">Leave out the background</span>
              <span className="field-hint block">The plate follows the art instead of filling the whole picture.</span>
            </span>
            <input type="checkbox" role="switch" className="switch" checked={o.noBackground} onChange={(e) => set({ noBackground: e.target.checked })} />
          </label>
        )}
        <div>
          <div className="flex items-center gap-2">
            <label htmlFor={ids.format} className="field-label w-24">
              File
            </label>
            <select id={ids.format} className={select} value={o.format} aria-describedby={`${ids.format}-hint`} onChange={(e) => set({ format: e.target.value as PrintFormat })}>
              {FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          <p id={`${ids.format}-hint`} className="field-hint mt-1">
            {o.format === '3mf' ? o.kind === 'cutter' ? 'Opens in Bambu Studio, PrusaSlicer, Orca and Cura.' : 'Each color is its own part: Bambu Studio, PrusaSlicer, Orca and Cura let you give each a filament, or change color at its height.' : 'Every slicer opens STL. It holds no colors: print it in one filament, or add color changes by height in the slicer.'}
          </p>
        </div>
      </div>
    </Row>
  )
}
