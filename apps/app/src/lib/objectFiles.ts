/** The Objects zip's files. Apart from objects.ts, which the app loads at once: measuring a styled line isn't needed until a download. */
import { coveredBox } from './dashes'
import { buildSvgOf, visiblePaths, type Doc, type InkEdits } from './doc'
import { findObjects } from './objects'
import { subsBounds, type Box } from './transform'

/** One SVG per object, cropped to it (whole pixels round it), named by its place in the paint order; and its box. */
export function objectFiles(doc: Doc, inks: InkEdits, baseName: string) {
  const boxes = new Map<string, Box>()
  for (const p of visiblePaths(doc, inks)) {
    const b = coveredBox(p, subsBounds)
    if (b) boxes.set(p.id, b)
  }
  return findObjects(doc, inks).map((ids, i) => {
    const bs = ids.map((id) => boxes.get(id)!)
    const x = Math.floor(Math.min(...bs.map((b) => b.x)))
    const y = Math.floor(Math.min(...bs.map((b) => b.y)))
    const box = { x, y, w: Math.ceil(Math.max(...bs.map((b) => b.x + b.w))) - x, h: Math.ceil(Math.max(...bs.map((b) => b.y + b.h))) - y }
    return { name: `${baseName}-object-${String(i + 1).padStart(2, '0')}.svg`, svg: buildSvgOf(doc, inks, new Set(ids), box), box }
  })
}
