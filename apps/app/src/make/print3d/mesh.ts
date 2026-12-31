/**
 * The 3D print card's solids and files (make/print3d/model.ts): each part's
 * polygons stood up between two heights as closed, watertight solids
 * (earcut fills the tops and bottoms), saved as one binary STL or as a 3MF
 * with each part its own colored object, so a multicolor printer can give
 * each its filament. Sizes are in millimeters; the drawing's y runs down, a
 * printer's runs away from you, so y is flipped on the way out.
 */
import earcut, { deviation } from 'earcut'
import { zipSync, strToU8 } from 'fflate'
import { ringArea, type Polygon } from './contour'

export type Part = { name: string; color: string; polygons: Polygon[]; z0: number; z1: number }

export type Mesh = { name: string; color: string; vertices: Float32Array; triangles: Uint32Array }

/** A polygon's rings with y flipped (the depth of the drawing less y), outlines counterclockwise seen from above and holes clockwise, and earcut's triangles over them. */
function filled(poly: { outer: Polygon['outer']; holes: Polygon['holes'] }, depth: number) {
  const rings = [poly.outer, ...poly.holes].map((r) => r.map((p) => ({ x: p.x, y: depth - p.y })))
  rings.forEach((r, k) => {
    const ccw = ringArea(r) > 0
    if (ccw !== (k === 0)) r.reverse()
  })
  const flat: number[] = []
  const holeAt: number[] = []
  for (const r of rings) {
    if (flat.length) holeAt.push(flat.length / 2)
    for (const p of r) flat.push(p.x, p.y)
  }
  return { flat, holeAt, tri: earcut(flat, holeAt.length ? holeAt : undefined, 2) }
}

/** A part as one mesh: every polygon a prism from z0 to z1, its faces wound outward. */
export function extrude(part: Part, depth: number): Mesh {
  const vs: number[] = []
  const ts: number[] = []
  for (const poly of part.polygons) {
    let { flat, holeAt, tri } = filled(poly, depth)
    // A thinned ring that crossed another fills short of the outline: the exact rings never cross.
    if (poly.exact && deviation(flat, holeAt, 2, tri) > 1e-6) ({ flat, holeAt, tri } = filled(poly.exact, depth))
    // Only the points the triangles use (earcut drops points in line with their neighbors), numbered afresh.
    const index = new Map<number, number>()
    const base = vs.length / 3
    for (const i of tri)
      if (!index.has(i)) {
        index.set(i, index.size)
        vs.push(flat[i * 2], flat[i * 2 + 1], part.z0)
      }
    const n = index.size
    for (const i of index.keys()) vs.push(flat[i * 2], flat[i * 2 + 1], part.z1)
    const bottom = (i: number) => base + index.get(i)!
    const edges = new Set<number>()
    const key = (a: number, b: number) => a * flat.length + b
    // earcut winds every triangle the same way: the top faces up (counterclockwise from above), the bottom down.
    // Which way is read off all of them, so a sliver with no area of its own can't turn the wrong way.
    let turn = 0
    for (let t = 0; t < tri.length; t += 3) {
      const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]]
      turn += (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) - (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[c * 2] - flat[a * 2])
    }
    for (let t = 0; t < tri.length; t += 3) {
      let [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]]
      if (turn < 0) [b, c] = [c, b]
      ts.push(bottom(a) + n, bottom(b) + n, bottom(c) + n)
      ts.push(bottom(a), bottom(c), bottom(b))
      edges.add(key(a, b)).add(key(b, c)).add(key(c, a))
    }
    // Walls along the top's own edge (each edge its triangles use one way only), so they meet the top and
    // bottom exactly: counterclockwise around the solid seen from above, so (a, b, b up) faces out.
    for (const e of edges) {
      const a = Math.floor(e / flat.length)
      const b = e % flat.length
      if (edges.has(key(b, a))) continue
      ts.push(bottom(a), bottom(b), bottom(b) + n, bottom(a), bottom(b) + n, bottom(a) + n)
    }
  }
  return { name: part.name, color: part.color, vertices: Float32Array.from(vs), triangles: Uint32Array.from(ts) }
}

export const triangleCount = (meshes: Mesh[]) => meshes.reduce((n, m) => n + m.triangles.length / 3, 0)

/** Binary STL: all the parts in one file, each triangle with its normal. */
export function stlOf(meshes: Mesh[]): Uint8Array {
  const count = triangleCount(meshes)
  const out = new Uint8Array(84 + count * 50)
  const view = new DataView(out.buffer)
  out.set(strToU8('Inlay 3D print, millimeters'.padEnd(80, ' ')))
  view.setUint32(80, count, true)
  let o = 84
  for (const m of meshes) {
    const v = m.vertices
    const t = m.triangles
    for (let k = 0; k < t.length; k += 3) {
      const a = t[k] * 3
      const b = t[k + 1] * 3
      const c = t[k + 2] * 3
      const ux = v[b] - v[a]
      const uy = v[b + 1] - v[a + 1]
      const uz = v[b + 2] - v[a + 2]
      const wx = v[c] - v[a]
      const wy = v[c + 1] - v[a + 1]
      const wz = v[c + 2] - v[a + 2]
      let nx = uy * wz - uz * wy
      let ny = uz * wx - ux * wz
      let nz = ux * wy - uy * wx
      const len = Math.hypot(nx, ny, nz) || 1
      nx /= len
      ny /= len
      nz /= len
      for (const x of [nx, ny, nz, v[a], v[a + 1], v[a + 2], v[b], v[b + 1], v[b + 2], v[c], v[c + 1], v[c + 2]]) {
        view.setFloat32(o, x, true)
        o += 4
      }
      o += 2
    }
  }
  return out
}

const num = (x: number) => String(Math.round(x * 1000) / 1000)
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

/**
 * 3MF: one object per part, each with its color (basematerials), gathered as
 * the parts of one object so a slicer keeps them lined up and lets each take
 * its own filament.
 */
export function threeMfOf(meshes: Mesh[], title: string): Uint8Array {
  const colors = [...new Set(meshes.map((m) => m.color.toUpperCase()))]
  let model =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n' +
    `<metadata name="Title">${esc(title)}</metadata>\n<metadata name="Application">Inlay</metadata>\n<resources>\n<basematerials id="1">\n` +
    colors.map((c) => `<base name="${c}" displaycolor="${c}FF"/>`).join('\n') +
    '\n</basematerials>\n'
  const parts: string[] = []
  meshes.forEach((m, k) => {
    const id = k + 2
    const v = m.vertices
    const t = m.triangles
    const vertices: string[] = []
    for (let i = 0; i < v.length; i += 3) vertices.push(`<vertex x="${num(v[i])}" y="${num(v[i + 1])}" z="${num(v[i + 2])}"/>`)
    const triangles: string[] = []
    for (let i = 0; i < t.length; i += 3) triangles.push(`<triangle v1="${t[i]}" v2="${t[i + 1]}" v3="${t[i + 2]}"/>`)
    model += `<object id="${id}" name="${esc(m.name)}" type="model" pid="1" pindex="${colors.indexOf(m.color.toUpperCase())}">\n<mesh>\n<vertices>\n${vertices.join('\n')}\n</vertices>\n<triangles>\n${triangles.join('\n')}\n</triangles>\n</mesh>\n</object>\n`
    parts.push(`<component objectid="${id}"/>`)
  })
  const top = meshes.length + 2
  model += `<object id="${top}" name="${esc(title)}" type="model">\n<components>\n${parts.join('\n')}\n</components>\n</object>\n</resources>\n<build>\n<item objectid="${top}"/>\n</build>\n</model>\n`
  return zipSync({
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>\n',
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>\n',
    ),
    '3D/3dmodel.model': strToU8(model),
  }, { level: 6 })
}
