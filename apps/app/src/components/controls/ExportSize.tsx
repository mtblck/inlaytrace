/** What the Export panel (ExportOptions) and the Export dialog (ExportDialog) share: the size fields, the PNG's resolution, the DXF's curves and the swatch formats. */
import { useState } from 'react'
import { usePersisted } from '../../lib/persisted'
import type { SwatchFormat } from '../../lib/swatches'
import { convert, pngPixels, UNITS, type ExportSize, type Unit } from '../../lib/exportSize'

export const SWATCHES: [SwatchFormat, string, string][] = [
  ['ase', '.ase', 'Adobe Swatch Exchange, for Illustrator, Photoshop and InDesign'],
  ['gpl', '.gpl', 'GIMP palette, for GIMP, Inkscape and Krita'],
  ['css', 'CSS', 'CSS custom properties'],
]

export const round = (n: number) => Math.round(n * 100) / 100

type Sized = { size: ExportSize; aspect: number; onSize: (size: ExportSize) => void }

/** Width or height: typing one sets the other by the drawing's proportions; what's typed stays as typed until the field is left. */
export function SizeField({ k, label, size, aspect, onSize, className, labelClass, inputClass }: Sized & { k: 'width' | 'height'; label: string; className: string; labelClass: string; inputClass: string }) {
  const [draft, setDraft] = useState<string | null>(null)
  const set = (raw: string) => {
    setDraft(raw)
    const v = Number(raw)
    if (!Number.isFinite(v) || v <= 0) return
    onSize(k === 'width' ? { ...size, width: v, height: v / aspect } : { ...size, height: v, width: v * aspect })
  }
  return (
    <label className={className}>
      <span className={labelClass}>{label}</span>
      <input type="number" step="any" min={0} aria-label={`Export ${k}`} className={inputClass} value={draft ?? String(round(size[k]))} onChange={(e) => set(e.target.value)} onBlur={() => setDraft(null)} />
    </label>
  )
}

/** px, mm, in or pt: the size converted, so the drawing stays the same size. */
export function UnitSelect({ size, onSize, className }: Omit<Sized, 'aspect'> & { className: string }) {
  return (
    <select
      aria-label="Export unit"
      className={className}
      value={size.unit}
      onChange={(e) => {
        const unit = e.target.value as Unit
        onSize({ unit, width: convert(size.width, size.unit, unit), height: convert(size.height, size.unit, unit) })
      }}
    >
      {UNITS.map((u) => (
        <option key={u} value={u}>
          {u}
        </option>
      ))}
    </select>
  )
}

/** The PNG's resolution: dpi for a size in mm, in or pt, a scale for one in px; its pixels, and whether browsers can draw that many. */
export function usePngSize(size: ExportSize, maxPixels: number) {
  const [scale, setScale] = useState(2)
  const [dpi, setDpi] = useState(300)
  const px = pngPixels(size, scale, dpi)
  return { scale, dpi, px, physical: size.unit !== 'px', tooBig: px.width * px.height > maxPixels, setScale, setDpi }
}

/** The PNG's dpi or scale picker, for `usePngSize`. */
export function PngResolution({ png, className }: { png: ReturnType<typeof usePngSize>; className: string }) {
  return png.physical ? (
    <select aria-label="PNG resolution" className={className} value={png.dpi} onChange={(e) => png.setDpi(Number(e.target.value))}>
      {[72, 150, 300, 600].map((d) => (
        <option key={d} value={d}>
          {d} dpi
        </option>
      ))}
    </select>
  ) : (
    <select aria-label="PNG scale" className={className} value={png.scale} onChange={(e) => png.setScale(Number(e.target.value))}>
      {[1, 2, 3, 4].map((s) => (
        <option key={s} value={s}>
          {s}×
        </option>
      ))}
    </select>
  )
}

/** DXF curves as true arcs or straight segments, kept between visits and shared by the DXF and laser cut downloads. */
export function useDxfCurves() {
  const [dxf, setDxf] = usePersisted<{ curves: 'arcs' | 'lines' }>('inlay:dxf', { curves: 'arcs' })
  const curves: 'arcs' | 'lines' = dxf.curves === 'lines' ? 'lines' : 'arcs'
  return [curves, (c: string) => setDxf({ curves: c === 'lines' ? 'lines' : 'arcs' })] as const
}
