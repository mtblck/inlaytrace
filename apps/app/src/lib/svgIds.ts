/** Names as SVG ids and back, spelled the way Illustrator spells them (doc.ts writes them, svgImport.ts reads them). */

/** A name as an SVG id, the way Illustrator writes one: anything but letters, digits, - and _ (and a leading digit) as _xHEX_. */
export function svgIdOf(name: string): string {
  const hex = (c: string) => `_x${c.codePointAt(0)!.toString(16).toUpperCase()}_`
  return [...name].map((c, i) => (/[A-Za-z_-]/.test(c) || (i > 0 && /\d/.test(c)) ? c : hex(c))).join('')
}

/** The name an id spells (`Layer_x20_1` is "Layer 1"; Illustrator also writes a plain _ for a space). */
export function nameOfSvgId(id: string): string {
  return id.replace(/_x([0-9A-Fa-f]{1,6})_/g, (m, h: string) => {
    const n = Number.parseInt(h, 16)
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m
  })
}
