import { buildSvg, inksOf, shownFill, type Doc, type InkEdits } from './doc'
import { normalizeHex } from './svg'

/**
 * One SVG per remaining ink, each in the ink's (possibly recoloured) colour,
 * plus the background as layer 00 when there is one.
 */
export function layerFiles(doc: Doc, inks: InkEdits, baseName: string, background: string | null = null) {
  const bg = background ? normalizeHex(background) : null
  const files = inksOf(doc)
    .filter((ink) => !inks.removed.includes(ink.hex))
    .map((ink, i) => {
      const shown = shownFill(inks, ink.hex)!
      return {
        name: `${baseName}-${String(i + 1).padStart(2, '0')}-${shown.slice(1)}.svg`,
        svg: buildSvg(doc, inks, ink.hex),
      }
    })
  if (!bg) return files
  // The background alone: an only-filter no path matches, so just the rect.
  return [{ name: `${baseName}-00-background-${bg.slice(1)}.svg`, svg: buildSvg(doc, inks, '#background', bg) }, ...files]
}
