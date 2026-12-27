/**
 * The sticker finish, in the export column of every mode: a backing behind
 * the drawing (lib/sticker.ts), its shape, margin, colour and corners, and a
 * cut line with bleed for cutters and print shops.
 */
import { useId } from 'react'
import { Slider } from './controls/fields'
import { BLEED_MAX, CUT_ALONG, CUT_COLORS, CUT_OFFSET_MAX, MARGIN_RANGE, STICKER_DEFAULTS, STICKER_SHAPES, type StickerSettings, type StickerShape } from '../lib/sticker'
import { normalizeHex } from '../lib/svg'

type Props = {
  /** The sticker, or null when off. */
  sticker: StickerSettings | null
  /** Turning it off, or any change; `key` groups a slider's drag into one undo step. */
  onChange: (s: StickerSettings | null, key?: string) => void
  /** The drawing's own colours, offered for the backing. */
  inks: string[]
  /** The margin as it will print ("3 mm"). */
  marginLabel: string
  /** Still working out the backing. */
  busy: boolean
  /** Working out the backing failed. */
  error?: string | null
}

/** A small picture of each shape. */
export const SHAPE_ICON: Record<StickerShape, string> = {
  contour: 'M7 3.5c2-2 5-.5 4.5 2 2.5-1 4.5 2 2 4 2 1.5.5 5-2.5 4.5-.5 2.5-4.5 2.5-5 0-3 .5-4.5-2.5-2.5-4.5-2.5-1.5-1-5 2-4.5-.5-1 0-1.5 1.5-1.5z',
  circle: 'M9 2.5a6.5 6.5 0 110 13 6.5 6.5 0 010-13z',
  oval: 'M9 1.75c2.6 0 4.5 3.25 4.5 7.25s-1.9 7.25-4.5 7.25S4.5 13 4.5 9 6.4 1.75 9 1.75z',
  square: 'M4.5 3h9A1.5 1.5 0 0115 4.5v9a1.5 1.5 0 01-1.5 1.5h-9A1.5 1.5 0 013 13.5v-9A1.5 1.5 0 014.5 3z',
  rectangle: 'M6 1.75h6a1.5 1.5 0 011.5 1.5v11.5a1.5 1.5 0 01-1.5 1.5H6a1.5 1.5 0 01-1.5-1.5V3.25A1.5 1.5 0 016 1.75z',
}

export function ShapePicker({ shape, onShape }: { shape: StickerShape; onShape: (s: StickerShape) => void }) {
  return (
    <div role="radiogroup" aria-label="Sticker shape" className="grid grid-cols-5 gap-1.5">
      {STICKER_SHAPES.map((s) => (
        <button
          key={s.id}
          role="radio"
          aria-checked={shape === s.id}
          onClick={() => onShape(s.id)}
          className={`flex flex-col items-center gap-0.5 rounded-md border px-1 py-1.5 text-[11.5px] ${shape === s.id ? 'border-ink bg-paper-sunk font-medium text-ink shadow-[0_0_0_1px_var(--c-ink)]' : 'border-rule text-ink-muted hover:bg-paper-sunk hover:text-ink'}`}
        >
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 18 18" fill={shape === s.id ? 'var(--c-mark)' : 'none'} stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
            <path d={SHAPE_ICON[s.id]} />
          </svg>
          {s.label}
        </button>
      ))}
    </div>
  )
}

/** White, black and the drawing's colours as swatches, then any colour. */
export function ColourPicker({ color, inks, onColor, onDone }: { color: string; inks: string[]; onColor: (c: string) => void; onDone?: () => void }) {
  const id = useId()
  const current = normalizeHex(color) ?? '#ffffff'
  const offered = [...new Set(['#ffffff', '#000000', ...inks.map((c) => normalizeHex(c) ?? c)])].slice(0, 7)
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Backing color">
      {offered.map((c) => (
        <button
          key={c}
          aria-label={c === '#ffffff' ? 'White' : c === '#000000' ? 'Black' : c}
          aria-pressed={current === c}
          onClick={() => onColor(c)}
          className={`size-6 rounded-full border border-black/20 ${current === c ? 'ring-2 ring-ink ring-offset-2 ring-offset-paper' : ''}`}
          style={{ background: c }}
        />
      ))}
      <label htmlFor={id} className="relative size-6 overflow-hidden rounded-full border border-black/20" title="Any color" style={{ background: 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' }}>
        <span className="sr-only">Any color</span>
        <input id={id} type="color" value={current} onChange={(e) => onColor(e.target.value)} onBlur={onDone} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
      <span className="num ml-1">{current}</span>
    </div>
  )
}

export function StickerPanel({ sticker, onChange, inks, marginLabel, busy, error }: Props) {
  const on = !!sticker
  const s = sticker ?? STICKER_DEFAULTS
  const set = <K extends keyof StickerSettings>(k: K, v: StickerSettings[K], key?: string) => onChange({ ...s, [k]: v }, key)
  const contour = s.shape === 'contour'
  const cornered = s.shape === 'square' || s.shape === 'rectangle'
  return (
    <div data-sticker-panel="">
      <label className="flex items-center justify-between gap-3">
        <span>
          <span className="block text-[13px] font-medium text-ink">Sticker backing</span>
          <span className="field-hint block">A solid backing behind the whole drawing, with a cut line if you want one.</span>
        </span>
        <input type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => onChange(e.target.checked ? (sticker ?? STICKER_DEFAULTS) : null)} />
      </label>
      {on && (
        <div className="mt-3 space-y-3">
          <ShapePicker shape={s.shape} onShape={(v) => set('shape', v)} />
          <Slider
            label={contour ? 'Border' : 'Margin'}
            value={s.margin}
            min={MARGIN_RANGE.min}
            max={MARGIN_RANGE.max}
            step={0.005}
            format={() => marginLabel}
            hint={contour ? 'How far the backing reaches past the drawing.' : 'Space between the drawing and the edge.'}
            onChange={(v) => set('margin', v, 'sticker-margin')}
          />
          {contour && (
            <Slider
              label="Round off"
              value={s.roundOff}
              min={0}
              max={1}
              step={0.05}
              format={(v) => (v === 0 ? 'Off' : `${Math.round(v * 100)}%`)}
              hint="Fills tight inside corners, so a blade can follow the line."
              onChange={(v) => set('roundOff', v, 'sticker-round')}
            />
          )}
          {cornered && (
            <Slider
              label="Corners"
              value={s.corners}
              min={0}
              max={1}
              step={0.05}
              format={(v) => (v === 0 ? 'Sharp' : v === 1 ? 'Fully round' : `${Math.round(v * 100)}%`)}
              hint="From sharp to fully round (a rectangle becomes a pill)."
              onChange={(v) => set('corners', v, 'sticker-corners')}
            />
          )}
          <div>
            <span className="field-label mb-1.5 block">Color</span>
            <ColourPicker color={s.color} inks={inks} onColor={(c) => set('color', c, 'sticker-colour')} />
          </div>
          <div className="mt-1 border-t border-dashed border-rule pt-4" data-cut-line-options="">
            <label className="flex items-start justify-between gap-3">
              <span>
                <span className="block text-[13px] font-medium text-ink">Cut line</span>
                <span className="field-hint block">For Cricut, Silhouette or a print shop: a hairline on its own layer, not printed in a PNG.</span>
              </span>
              <input type="checkbox" role="switch" className="switch" aria-label="Add a cut line" checked={s.cutLine} onChange={(e) => set('cutLine', e.target.checked)} />
            </label>
          </div>
          {s.cutLine && (
            <div className="space-y-3" data-cut-options="">
              <div className="space-y-1.5">
                <span className="field-label">Cut along</span>
                <div role="radiogroup" aria-label="Cut along" className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-rule bg-rule">
                  {CUT_ALONG.map((a) => (
                    <button
                      key={a.id}
                      role="radio"
                      aria-checked={s.cutAlong === a.id}
                      onClick={() => set('cutAlong', a.id)}
                      className={`py-1.5 text-[13px] ${s.cutAlong === a.id ? 'bg-paper font-medium text-accent' : 'bg-paper-sunk text-ink hover:bg-paper'}`}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
                <p className="field-hint">
                  {s.cutAlong === 'edge'
                    ? 'The cut follows the sticker’s edge: one die-cut piece.'
                    : 'The cut goes around the art itself, inside the backing: a kiss cut, each piece of the art on its own.'}
                </p>
              </div>
              {s.cutAlong === 'edge' ? (
                <Slider
                  label="Bleed"
                  value={s.bleedMm}
                  min={0}
                  max={BLEED_MAX}
                  step={0.25}
                  format={(v) => `${v} mm`}
                  hint="The backing reaches this far past the cut, so a cut a little off never shows a gap."
                  onChange={(v) => set('bleedMm', v, 'sticker-bleed')}
                />
              ) : (
                <Slider
                  label="Offset"
                  value={s.cutOffsetMm}
                  min={0}
                  max={CUT_OFFSET_MAX}
                  step={0.25}
                  format={(v) => `${v} mm`}
                  hint="How far out from the art the cut goes, up to the margin."
                  onChange={(v) => set('cutOffsetMm', v, 'sticker-cut-offset')}
                />
              )}
              <div className="space-y-1.5">
                <span className="field-label">Line color</span>
                <div className="flex items-center gap-1.5" role="group" aria-label="Cut line color">
                  {CUT_COLORS.map((c) => (
                    <button
                      key={c}
                      aria-label={c === '#ec008c' ? 'Magenta' : c === '#00aeef' ? 'Cyan' : 'Black'}
                      aria-pressed={s.cutColor === c}
                      onClick={() => set('cutColor', c)}
                      className={`size-6 rounded-full border border-black/20 ${s.cutColor === c ? 'ring-2 ring-ink ring-offset-2 ring-offset-paper' : ''}`}
                      style={{ background: c }}
                    />
                  ))}
                  <span className="num ml-1">{s.cutColor}</span>
                </div>
              </div>
              <label className="flex items-start gap-2 text-[13px]">
                <input type="checkbox" className="mt-0.5" checked={s.cutContour} onChange={(e) => set('cutContour', e.target.checked)} />
                <span>
                  Name it CutContour
                  <span className="field-hint block">The spot color (PDF, EPS) and layer (SVG, DXF) name that print shops and their RIP software look for.</span>
                </span>
              </label>
            </div>
          )}
          <p className="num empty:hidden" aria-live="polite">
            {busy ? 'Making the backing…' : ''}
          </p>
          {error && (
            <p role="alert" className="text-[12.5px] text-accent">
              Couldn’t make the backing: {error}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
