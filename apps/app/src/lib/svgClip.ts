/** An opened SVG's clip paths: the area one shows, in the drawing's space. */
import { multiply, parseTransform, type Matrix } from './doc'
import { mapPoints, parsePath, serializePath, type Subpath } from './pathdata'
import { applyMatrix, boxOf, flatten, num, reverseSub, shapePath, signedArea, toNonzero, toSubpaths } from './svgShapes'
import { coveredBox } from './dashes'
import type { Trace, TracedPath } from './svg'
import { styleOf } from './svgPaint'
import type { Box } from './transform'

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
const attr = (el: Element, name: string) => styleOf(el)[name] ?? el.getAttribute(name)

/** The element an attribute like `clip-path="url(#id)"` points to. */
export function referred(el: Element, name: string, ids: Map<string, Element>): Element | null {
  const m = /^url\(\s*['"]?#([^'")]+)['"]?\s*\)/.exec((attr(el, name) ?? '').trim())
  return (m && ids.get(m[1])) ?? null
}

/**
 * What the clip path `clip` shows, as one path in the drawing's space; `mat` is the space of the element it's on.
 * Null for one Inlay can't read: measured by the shape's own box, clipped in turn, with text in it, or sized in percent. Empty for one that shows nothing.
 */
export function clipArea(clip: Element, mat: Matrix, ids: Map<string, Element>): string | null {
  if (clip.localName !== 'clipPath' || clip.getAttribute('clipPathUnits') === 'objectBoundingBox' || attr(clip, 'clip-path')) return null
  const out: Subpath[] = []
  const add = (el: Element, m: Matrix, rule: string | null, depth: number): boolean => {
    if (attr(el, 'clip-path') || attr(el, 'mask')) return false
    if (attr(el, 'display') === 'none' || attr(el, 'visibility') === 'hidden') return true
    const here = multiply(m, parseTransform(el.getAttribute('transform') ?? '') ?? IDENTITY)
    const fill = attr(el, 'clip-rule') ?? rule
    if (el.localName === 'use') {
      // Illustrator's way: the shape is in <defs>, and the clip path uses it.
      const to = ids.get((el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? '').trim().slice(1))
      return !!to && depth < 5 && add(to, multiply(here, [1, 0, 0, 1, num(el, 'x'), num(el, 'y')]), fill, depth + 1)
    }
    if (['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry'].some((a) => el.getAttribute(a)?.trim().endsWith('%'))) return false
    const d = shapePath(el)
    if (!d) return ['title', 'desc', 'metadata', 'line'].includes(el.localName)
    const subs = mapPoints(toSubpaths(d), (p) => applyMatrix(here, p)).map((s) => ({ ...s, closed: true }))
    const solid = fill === 'evenodd' ? toNonzero(subs) : subs
    // Shapes drawn opposite ways would cut holes in each other where they overlap: each one's outline runs the same way.
    const outer = solid.map((s) => signedArea(flatten(s))).reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0)
    out.push(...(outer < 0 ? solid.map(reverseSub) : solid))
    return true
  }
  const at = multiply(mat, parseTransform(clip.getAttribute('transform') ?? '') ?? IDENTITY)
  for (const child of Array.from(clip.children)) if (!add(child, at, attr(clip, 'clip-rule'), 0)) return null
  return serializePath(out)
}

/** `clipArea`, worked out once for all the elements that share a clip. */
export function clipReader(ids: Map<string, Element>): (clip: Element, mat: Matrix) => string | null {
  const areas = new Map<string, string | null>()
  return (clip, mat) => {
    const key = `${clip.id} ${mat.join()}`
    if (!areas.has(key)) areas.set(key, clipArea(clip, mat, ids))
    return areas.get(key)!
  }
}

/** Whether a clip's area is an upright rectangle round the whole of `box`: it crops nothing there. */
export function cropsNothing(area: string, box: { x: number; y: number; w: number; h: number }): boolean {
  const subs = parsePath(area)
  if (subs.length !== 1) return false
  const { nodes } = subs[0]
  const b = boxOf(subs)
  if (!b || nodes.some((n) => n.in || n.out) || nodes.some((n) => ![b.x, b.x + b.w].some((x) => Math.abs(n.x - x) < 1e-3) || ![b.y, b.y + b.h].some((y) => Math.abs(n.y - y) < 1e-3))) return false
  const e = 1e-3 * Math.max(1, box.w, box.h)
  return b.x <= box.x + e && b.y <= box.y + e && b.x + b.w >= box.x + box.w - e && b.y + b.h >= box.y + box.h - e
}

/** The box of each imported shape as it shows: cropped to the clips round it. Null for a mask, and for a shape a clip hides. */
export function shownBoxes(paths: TracedPath[], groups: NonNullable<Trace['groups']>): (Box | null)[] {
  const clips = new Map(paths.flatMap((p) => (p.mask ? [[p.mask, boxOf(parsePath(p.d))] as const] : [])))
  return paths.map((p) => {
    let b = p.mask ? null : coveredBox(p, boxOf)
    for (let g = p.group, i = 0; b && g && i < 100; g = groups[g]?.parent, i++) {
      const c = clips.get(g)
      if (!c) continue
      const [x, y] = [Math.max(b.x, c.x), Math.max(b.y, c.y)]
      const [w, h] = [Math.min(b.x + b.w, c.x + c.w) - x, Math.min(b.y + b.h, c.y + c.h) - y]
      b = w < 0 || h < 0 ? null : { x, y, w, h }
    }
    return b
  })
}
