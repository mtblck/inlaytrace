/** An opened SVG's paint, as its elements inherit it (svgImport.ts): attributes, and inline `style` over them. */
import { checkLine, type LineStyle } from './lineStyle'

export type Paint = { fill: string; stroke: string; strokeWidth: string; cap: string; join: string; dash: string; dashOffset: string; fillRule: string; display: string; visibility: string }

const CAPS = new Map(Object.entries({ butt: 'butt', round: 'round', square: 'square', initial: 'butt' }))
/** SVG 2's two newer corners come closest to sharp, which is what browsers without them fall back to. */
const JOINS = new Map(Object.entries({ miter: 'miter', round: 'round', bevel: 'bevel', initial: 'miter', 'miter-clip': 'miter', arcs: 'miter' }))

export function styleOf(el: Element): Record<string, string> {
  const out: Record<string, string> = {}
  for (const decl of (el.getAttribute('style') ?? '').split(';')) {
    const i = decl.indexOf(':')
    if (i > 0) out[decl.slice(0, i).trim()] = decl.slice(i + 1).trim()
  }
  return out
}

export function paintOf(el: Element, parent: Paint): Paint {
  const style = styleOf(el)
  const get = (name: string, prev: string) => {
    const v = style[name] ?? el.getAttribute(name)
    return v == null || v === 'inherit' ? prev : v.trim().replace(/\s*!important$/i, '')
  }
  // A browser skips a value it doesn't know and keeps the one it had.
  const pick = (name: string, known: Map<string, string>, prev: string) => known.get(get(name, prev).toLowerCase()) ?? prev
  return {
    fill: get('fill', parent.fill),
    stroke: get('stroke', parent.stroke),
    strokeWidth: get('stroke-width', parent.strokeWidth),
    cap: pick('stroke-linecap', CAPS, parent.cap),
    join: pick('stroke-linejoin', JOINS, parent.join),
    dash: get('stroke-dasharray', parent.dash),
    dashOffset: get('stroke-dashoffset', parent.dashOffset),
    fillRule: get('fill-rule', parent.fillRule),
    display: style.display ?? el.getAttribute('display') ?? 'inline',
    visibility: get('visibility', parent.visibility),
  }
}

/** How a stroke `width` wide is drawn. `unit` is how long the file's 1 is along this shape (`pathLength`). A dash in percent, of the view, or anything else unreadable leaves the line unbroken, as a bad value does in a browser. */
export function lineOf(paint: Paint, width: number, unit = 1): LineStyle | undefined {
  const dash = paint.dash.split(/[\s,]+/).filter(Boolean).map((v) => (/^\+?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?(px)?$/i.test(v) ? (Number.parseFloat(v) * unit) / width : NaN))
  return checkLine({ cap: paint.cap, join: paint.join, dash })
}
