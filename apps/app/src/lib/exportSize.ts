/** The size of an export: its units, and an SVG or PNG at a size. Apart from the formats themselves (vectorExport.ts), which load when one is asked for. */

export type Unit = 'px' | 'mm' | 'in' | 'pt'
export const UNITS: Unit[] = ['px', 'mm', 'in', 'pt']
/** Points (1/72 in) per unit, with CSS's 96 px to the inch. */
const PT: Record<Unit, number> = { px: 0.75, mm: 72 / 25.4, in: 72, pt: 1 }
export const toPt = (v: number, u: Unit) => v * PT[u]
export const convert = (v: number, from: Unit, to: Unit) => (v * PT[from]) / PT[to]
/** Drawing px in a mm, for a drawing `drawingWidth` px wide exported at `size`. */
export const pxPerMm = (drawingWidth: number, size: ExportSize) => drawingWidth / (convert(size.width, size.unit, 'mm') || 1)
/** A size to two decimals, as the size fields show it. */
export const round = (n: number) => Math.round(n * 100) / 100

export type ExportSize = { width: number; height: number; unit: Unit }

/** A number as the files write it: three decimals, and no −0. */
export const fmt = (n: number) => {
  const r = Math.round(n * 1000) / 1000
  return Object.is(r, -0) ? '0' : String(r)
}

/**
 * Set the root <svg>'s width and height (with units), keeping its viewBox, so
 * it opens at that physical size and still scales cleanly. SVGO may have
 * dropped or kept the attributes; either way exactly one of each is written.
 */
export function withSize(svg: string, size: ExportSize): string {
  const unit = size.unit === 'px' ? '' : size.unit
  return svg.replace(/<svg\b[^>]*>/, (tag) => {
    const stripped = tag.replace(/\s(width|height)="[^"]*"/g, '')
    return stripped.replace(/^<svg/, `<svg width="${fmt(size.width)}${unit}" height="${fmt(size.height)}${unit}"`)
  })
}

/** The size in pixels for a PNG: px sizes times `scale`; physical sizes at `dpi`. */
export function pngPixels(size: ExportSize, scale: number, dpi: number) {
  const px = (v: number) => (size.unit === 'px' ? v * scale : (toPt(v, size.unit) / 72) * dpi)
  return { width: Math.max(1, Math.round(px(size.width))), height: Math.max(1, Math.round(px(size.height))) }
}
