/**
 * The Engrave card's options (make/engrave.ts): the style, the material it
 * goes on, the tone, and the size. The canvas shows the burn on that
 * material (EngraveStage); a failed download says so at the top of the panel (SidePanel).
 */
import { useId } from 'react'
import { MATERIALS, type MaterialName } from 'inlaytrace/experimental'
import { Slider } from '../controls/fields'
import { Row } from '../Rows'
import { clampNum, ENGRAVE_STYLES, engravePixels, forMaterial, halftoneGrid, isHalftone, type EngraveOptions } from '../../make/engrave'
import type { Workspace } from '../../state/useWorkspace'

const select = 'min-w-0 flex-1 rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]'
const number = 'num w-20 rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]'

export function EngraveSection({ source, jobs }: Workspace) {
  const { engrave: o, setEngrave } = jobs
  const set = (patch: Partial<EngraveOptions>) => setEngrave((was) => ({ ...was, ...patch }))
  const ids = { material: useId(), style: useId(), width: useId(), dpi: useId(), cell: useId() }
  const style = ENGRAVE_STYLES.find((s) => s.id === o.style) ?? ENGRAVE_STYLES[0]
  const photo = source && !source.svg ? source : null
  const mmW = clampNum(o.width, 5, 2000)
  const mmH = photo ? (mmW * photo.bitmap.height) / photo.bitmap.width : 0
  const px = photo ? engravePixels(o, photo.bitmap.width, photo.bitmap.height) : null
  const grid = photo && isHalftone(o.style) ? halftoneGrid(o, photo.bitmap.width, photo.bitmap.height) : null
  /** A typed number shown as typed; an emptied field stays empty. */
  const shown = (v: number) => (Number.isFinite(v) ? v : '')
  return (
    <Row id="engrave" title="Engraving" summary={`${style.label} on ${MATERIALS[o.material].label.toLowerCase()}`}>
      <div className="space-y-3 px-5 pb-4" data-engrave="">
        <p className="field-hint">
          {photo ? 'The canvas shows the engraving on the material. It’s a preview: real burns depend on the material and your laser’s settings.' : 'Engraving works from a photo or picture. Open one to engrave it; an opened SVG has no photo to work from.'}
        </p>
        <div className="flex items-center gap-2">
          <label htmlFor={ids.material} className="field-label w-14">
            Material
          </label>
          <select id={ids.material} className={select} value={o.material} onChange={(e) => setEngrave((was) => forMaterial(was, e.target.value as MaterialName))}>
            {Object.values(MATERIALS).map((m) => (
              <option key={m.name} value={m.name}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <div className="flex items-center gap-2">
            <label htmlFor={ids.style} className="field-label w-14">
              Style
            </label>
            <select id={ids.style} className={select} value={o.style} aria-describedby={`${ids.style}-hint`} onChange={(e) => set({ style: e.target.value as EngraveOptions['style'] })}>
              {ENGRAVE_STYLES.map((s) => (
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
        <Slider label="Brightness" value={o.brightness} min={-0.5} max={0.5} step={0.01} format={signed} hint="Lighter lets less burn; darker burns more." onChange={(v) => set({ brightness: v })} />
        <Slider label="Contrast" value={o.contrast} min={-0.5} max={0.8} step={0.01} format={signed} hint="More contrast keeps faces and edges clear on rough wood." onChange={(v) => set({ contrast: v })} />
        <label className="flex items-start justify-between gap-3">
          <span>
            <span className="block text-[13px] font-medium text-ink">Burn the light parts</span>
            <span className="field-hint block">On for slate, black anodized metal and dark acrylic, where the laser leaves a light mark. Picking a material sets it.</span>
          </span>
          <input type="checkbox" role="switch" className="switch" checked={o.invert} onChange={(e) => set({ invert: e.target.checked })} />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={ids.width} className="field-label w-20">
            Width
          </label>
          <input id={ids.width} type="number" inputMode="decimal" min={5} max={2000} step={1} className={number} value={shown(o.width)} onChange={(e) => set({ width: e.target.valueAsNumber })} onBlur={() => set({ width: clampNum(o.width, 5, 2000) })} />
          <span className="field-hint">mm (5 to 2,000){photo ? `, ${Math.round(mmH)} mm tall` : ''}</span>
        </div>
        {isHalftone(o.style) ? (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={ids.cell} className="field-label w-20">
              Spacing
            </label>
            <input id={ids.cell} type="number" inputMode="decimal" min={0.3} max={10} step={0.1} className={number} value={shown(o.cell)} onChange={(e) => set({ cell: e.target.valueAsNumber })} onBlur={() => set({ cell: clampNum(o.cell, 0.3, 10) })} />
            <span className="field-hint">mm between {o.style === 'dots' ? 'dots' : 'lines'}</span>
            {grid?.changed && <p className="field-hint w-full">At this size the file’s spacing is {Math.round(grid.cell * 100) / 100} mm, the finest it can hold.</p>}
          </div>
        ) : (
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={ids.dpi} className="field-label w-20">
                Resolution
              </label>
              <input id={ids.dpi} type="number" inputMode="numeric" min={50} max={1200} step={1} className={number} value={shown(o.dpi)} onChange={(e) => set({ dpi: e.target.valueAsNumber })} onBlur={() => set({ dpi: Math.round(clampNum(o.dpi, 50, 1200)) })} />
              <span className="field-hint">dpi</span>
            </div>
            <p className="field-hint mt-1">
              Match your laser’s line interval: 254 dpi is 0.1 mm.{px ? ` The PNG is ${px.width} × ${px.height} px${px.capped ? ', the most a browser can draw' : ''}, with its size saved in it.` : ''}
            </p>
          </div>
        )}
      </div>
    </Row>
  )
}

const signed = (v: number) => (v > 0 ? `+${Math.round(v * 100)}` : String(Math.round(v * 100)))
