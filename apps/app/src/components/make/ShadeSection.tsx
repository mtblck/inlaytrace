/**
 * The Plotter shading card's options (make/shade.ts): the style, the tone,
 * the size, the gap between lines and the pen. The canvas shows the strokes
 * (ShadeStage); a failed download says so at the top of the panel (SidePanel).
 */
import { useId } from 'react'
import { Slider } from '../controls/fields'
import { Row } from '../Rows'
import { clampNum } from '../../make/engrave'
import { drawnSpacing, shadeGrid, SHADE_STYLES, type ShadeOptions } from '../../make/shade'
import type { Workspace } from '../../state/useWorkspace'

const select = 'min-w-0 flex-1 rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]'
const number = 'num w-20 rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]'

export function ShadeSection({ source, jobs }: Workspace) {
  const { shade: o, setShade } = jobs
  const set = (patch: Partial<ShadeOptions>) => setShade((was) => ({ ...was, ...patch }))
  const ids = { style: useId(), width: useId(), spacing: useId(), pen: useId() }
  const style = SHADE_STYLES.find((s) => s.id === o.style) ?? SHADE_STYLES[0]
  const photo = source && !source.svg ? source : null
  const mmH = photo ? (clampNum(o.width, 10, 2000) * photo.bitmap.height) / photo.bitmap.width : 0
  // The spacing the file gets: a spiral has at most 120 turns and hatching 250 rows from the middle out.
  const drawn = photo ? drawnSpacing(o, shadeGrid(o, photo.bitmap.width, photo.bitmap.height)) : 0
  const raised = drawn > clampNum(o.spacing, 0.2, 20) * 1.01
  /** A typed number shown as typed; an emptied field stays empty. */
  const shown = (v: number) => (Number.isFinite(v) ? v : '')
  const field = (id: string, label: string, key: 'width' | 'spacing' | 'pen', lo: number, hi: number, step: number, after: string) => (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={id} className="field-label w-20">
        {label}
      </label>
      <input id={id} type="number" inputMode="decimal" min={lo} max={hi} step={step} className={number} value={shown(o[key])} onChange={(e) => set({ [key]: e.target.valueAsNumber })} onBlur={() => set({ [key]: clampNum(o[key], lo, hi) })} />
      <span className="field-hint">{after}</span>
    </div>
  )
  return (
    <Row id="shading" title="Plotter shading" summary={`${style.label}, ${Math.round(clampNum(o.width, 10, 2000))} mm wide`}>
      <div className="space-y-3 px-5 pb-4" data-shading="">
        <p className="field-hint">{photo ? 'The canvas shows the strokes as the pen will draw them.' : 'Plotter shading works from a photo or picture. Open one to draw it; an opened SVG has no photo to work from.'}</p>
        <div>
          <div className="flex items-center gap-2">
            <label htmlFor={ids.style} className="field-label w-20">
              Style
            </label>
            <select id={ids.style} className={select} value={o.style} aria-describedby={`${ids.style}-hint`} onChange={(e) => set({ style: e.target.value as ShadeOptions['style'] })}>
              {SHADE_STYLES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          <p id={`${ids.style}-hint`} className="field-hint mt-1">
            {style.hint}
          </p>
        </div>
        <Slider label="Brightness" value={o.brightness} min={-0.5} max={0.5} step={0.01} format={signed} hint="Lighter draws fewer lines; darker draws more." onChange={(v) => set({ brightness: v })} />
        <Slider label="Contrast" value={o.contrast} min={-0.5} max={0.8} step={0.01} format={signed} hint="More contrast keeps faces and edges clear." onChange={(v) => set({ contrast: v })} />
        {field(ids.width, 'Width', 'width', 10, 2000, 1, `mm (10 to 2,000)${photo ? `, ${Math.round(mmH)} mm tall` : ''}`)}
        {field(ids.spacing, 'Spacing', 'spacing', 0.2, 20, 0.1, o.style === 'spiral' ? 'mm between turns' : o.style === 'line' ? 'mm between the line’s closest passes' : 'mm between lines')}
        {raised && (
          <p className="field-hint" data-spacing-raised="">
            {o.style === 'spiral' ? 'A spiral has at most 120 turns' : 'Crosshatching has at most 250 rows from the middle out'}, so at this width the lines are {Math.round(drawn * 100) / 100} mm apart.
          </p>
        )}
        {field(ids.pen, 'Pen', 'pen', 0.05, 5, 0.05, 'mm, your pen’s line width')}
      </div>
    </Row>
  )
}

const signed = (v: number) => (v > 0 ? `+${Math.round(v * 100)}` : String(Math.round(v * 100)))
