/**
 * The Engrave card's options (make/engrave.ts): the style, the material it
 * goes on, the tone, and the size, with a preview of the burn on that
 * material. The preview is drawn smaller than the file, so its dots are
 * coarser than the laser's; the materials are approximations, not color
 * matches (inlaytrace's materials.ts).
 */
import { useEffect, useId, useRef, useState } from 'react'
import { MATERIALS, type MaterialName } from 'inlaytrace/experimental'
import { Slider } from '../controls/fields'
import { Row } from '../Rows'
import { clampNum, ENGRAVE_STYLES, engravePixels, forMaterial, isHalftone, type EngraveOptions } from '../../make/engrave'
import { drawEngraving } from '../../make/engravePreview'
import type { Workspace } from '../../state/useWorkspace'

const select = 'min-w-0 flex-1 rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]'
const number = 'num w-20 rounded-md border border-rule bg-paper px-1.5 py-1 text-[13px]'

export function EngraveSection({ source, jobs, studio }: Workspace) {
  const { engrave: o, setEngrave, jobError } = jobs
  const set = (patch: Partial<EngraveOptions>) => setEngrave((was) => ({ ...was, ...patch }))
  const ids = { material: useId(), style: useId(), width: useId(), dpi: useId(), cell: useId() }
  const style = ENGRAVE_STYLES.find((s) => s.id === o.style) ?? ENGRAVE_STYLES[0]
  const photo = source && !source.svg ? source : null
  const mmH = photo ? (o.width * photo.bitmap.height) / photo.bitmap.width : 0
  const px = photo ? engravePixels(o, photo.bitmap.width, photo.bitmap.height) : null
  return (
    <Row id="engrave" title="Engraving" summary={`${style.label} on ${MATERIALS[o.material].label.toLowerCase()}`}>
      <div className="space-y-3 px-5 pb-4" data-engrave="">
        {jobError && (
          <p role="alert" className="field-hint text-accent">
            {jobError}
          </p>
        )}
        {!photo ? (
          <p className="field-hint">Engraving works from a photo or picture. Open one to engrave it; an opened SVG has no photo to work from.</p>
        ) : studio ? (
          <p className="field-hint">The canvas shows the engraving on the material. It’s a preview: real burns depend on the material and your laser’s settings.</p>
        ) : (
          <figure>
            <EngravePreview bitmap={photo.bitmap} o={o} most={720} className="block h-auto w-full rounded-md border border-rule" />
            <figcaption className="field-hint mt-1">A preview: real burns depend on the material and your laser’s settings.</figcaption>
          </figure>
        )}
        <div className="flex items-center gap-2">
          <label htmlFor={ids.material} className="field-label w-20">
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
            <label htmlFor={ids.style} className="field-label w-20">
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
          <input id={ids.width} type="number" inputMode="decimal" min={5} max={2000} step={1} className={number} value={o.width} onChange={(e) => set({ width: e.target.valueAsNumber })} onBlur={() => set({ width: clampNum(o.width, 5, 2000) })} />
          <span className="field-hint">mm{photo ? `, ${Math.round(mmH)} mm tall` : ''}</span>
        </div>
        {isHalftone(o.style) ? (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={ids.cell} className="field-label w-20">
              Spacing
            </label>
            <input id={ids.cell} type="number" inputMode="decimal" min={0.3} max={10} step={0.1} className={number} value={o.cell} onChange={(e) => set({ cell: e.target.valueAsNumber })} onBlur={() => set({ cell: clampNum(o.cell, 0.3, 10) })} />
            <span className="field-hint">mm between {o.style === 'dots' ? 'dots' : 'lines'}</span>
          </div>
        ) : (
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={ids.dpi} className="field-label w-20">
                Resolution
              </label>
              <input id={ids.dpi} type="number" inputMode="numeric" min={50} max={1200} step={1} className={number} value={o.dpi} onChange={(e) => set({ dpi: e.target.valueAsNumber })} onBlur={() => set({ dpi: Math.round(clampNum(o.dpi, 50, 1200)) })} />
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

/** The burn on the material, redrawn a moment after the options stop changing: on the canvas on a wide screen (EngraveStage), here on a phone. */
export function EngravePreview({ bitmap, o, most, className }: { bitmap: ImageBitmap; o: EngraveOptions; most: number; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  // At the file's own pixels where it can, so the dots look as they will: at most `most` across.
  const file = engravePixels(o, bitmap.width, bitmap.height)
  const w = Math.max(1, Math.min(most, isHalftone(o.style) ? bitmap.width : file.width))
  const h = Math.max(1, Math.round((w * bitmap.height) / bitmap.width))
  useEffect(() => {
    const t = setTimeout(() => {
      const ctx = ref.current?.getContext('2d')
      if (!ctx) return
      try {
        drawEngraving(ctx, bitmap, o, w, h)
        setFailed(false)
      } catch {
        setFailed(true)
      }
    }, 150)
    return () => clearTimeout(t)
  }, [bitmap, o, w, h])
  return (
    <>
      <canvas ref={ref} width={w} height={h} className={className} role="img" aria-label={`Preview of the engraving on ${MATERIALS[o.material].label.toLowerCase()}`} data-engrave-preview="" />
      {failed && <p className="field-hint">The preview couldn’t be drawn; the download still works.</p>}
    </>
  )
}
