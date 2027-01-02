import { describe, expect, it } from 'vitest'
import { arcsToCubics, importSvg } from './svgImport'
import { parsePath } from './pathdata'
import { buildSvg, docFromTrace } from './doc'
import type { Gradient } from './svg'

const svg = (body: string, attrs = 'viewBox="0 0 100 100"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`
const nodes = (d: string) => parsePath(d).flatMap((s) => s.nodes)

describe('importing an SVG', () => {
  it('reads basic shapes as paths in the viewBox, colors as hex', () => {
    const { trace, notes } = importSvg(svg('<rect x="10" y="20" width="30" height="40" fill="red"/><circle cx="50" cy="50" r="10" style="fill: rgb(0, 128, 255)"/>', 'viewBox="5 5 100 100" width="200"'))
    expect(trace.width).toBe(100)
    expect(trace.paths.map((p) => p.fill)).toEqual(['#ff0000', '#0080ff'])
    // The viewBox's origin moves to 0, 0.
    expect(nodes(trace.paths[0].d)[0]).toMatchObject({ x: 5, y: 15 })
    expect(notes).toEqual([])
  })

  it('applies group and element transforms, and inherits fills', () => {
    const { trace } = importSvg(svg('<g fill="#00ff00" transform="translate(10 0) scale(2)"><rect width="5" height="5" transform="translate(1 1)"/></g>'))
    expect(trace.paths[0].fill).toBe('#00ff00')
    const xs = nodes(trace.paths[0].d).map((n) => n.x)
    expect(Math.min(...xs)).toBe(12)
    expect(Math.max(...xs)).toBe(22)
  })

  it('turns arcs into curves that pass through their ends and middle', () => {
    // A half circle of radius 10 from (0, 10) to (20, 10), bulging up through (10, 0).
    const d = arcsToCubics('M0 10A10 10 0 0 1 20 10')
    expect(d).toMatch(/^M0 10C/)
    const ns = nodes(d)
    expect(ns[ns.length - 1]).toMatchObject({ x: 20, y: 10 })
    expect(ns.some((n) => Math.abs(n.x - 10) < 1e-6 && Math.abs(n.y) < 1e-6)).toBe(true)
    // Run-together flags ("01") and relative arcs.
    expect(nodes(arcsToCubics('M0 0a5 5 0 0110 0')).pop()).toMatchObject({ x: 10, y: 0 })
  })

  it('rewrites an even-odd ring as nonzero: the hole turns the other way', () => {
    const { trace } = importSvg(svg('<path fill-rule="evenodd" d="M0 0H100V100H0ZM25 25H75V75H25Z"/>'))
    const subs = parsePath(trace.paths[0].d)
    const area = (s: (typeof subs)[number]) => s.nodes.reduce((a, n, i) => a + n.x * s.nodes[(i + 1) % s.nodes.length].y - s.nodes[(i + 1) % s.nodes.length].x * n.y, 0)
    expect(Math.sign(area(subs[0]))).toBe(-Math.sign(area(subs[1])))
  })

  it('opens a path of separate areas (a compound path, or an old merged export) as a shape for each', () => {
    const { trace } = importSvg(svg('<path fill="#529c91" d="M0 0H10V10H0ZM2 2V8H8V2ZM50 50H60V60H50Z"/>'))
    expect(trace.paths).toHaveLength(2)
    expect(parsePath(trace.paths[0].d)).toHaveLength(2)
    expect(trace.paths.every((p) => p.fill === '#529c91')).toBe(true)
  })

  it('keeps layers, groups and names, and drops groups that only wrap', () => {
    const r = '<rect width="5" height="5"/>'
    const file = svg(
      `<g id="Layer_1" data-name="Back layer"><g id="Trees_x20_&amp;_x20_hills">${r}${r}</g><g>${r}</g><path id="Sun" d="M0 0L5 0L5 5Z"/><g id="g12">${r}${r}</g></g>` +
        `<g inkscape:groupmode="layer" inkscape:label="Front" id="layer2" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"><g></g>${r}</g>`,
    )
    const { trace } = importSvg(file)
    const g = trace.groups!
    const named = (name: string) => Object.keys(g).find((k) => g[k].name === name)!
    expect(Object.values(g).map((v) => v.name).sort()).toEqual(['Back layer', 'Front', 'Trees & hills', undefined].sort())
    expect(g[named('Back layer')].layer && g[named('Front')].layer).toBe(true)
    expect(g[named('Trees & hills')]).toEqual({ name: 'Trees & hills', parent: named('Back layer') })
    expect(trace.paths.map((p) => p.name)).toEqual([undefined, undefined, undefined, 'Sun', undefined, undefined, undefined])
    // The lone rect's nameless group is gone: it sits in the layer itself.
    expect(trace.paths[2].group).toBe(named('Back layer'))
    const doc = docFromTrace(trace)
    expect(Object.keys(doc.groups!).every((k) => /^g\d+$/.test(k))).toBe(true)
    const out = buildSvg(doc)
    expect(out).toContain('<g id="Back_x20_layer" data-name="Back layer">')
    expect(out).toContain('<path id="Sun"')
    // Opened again, the same structure.
    expect(Object.values(importSvg(out).trace.groups!).map((v) => v.name).sort()).toEqual(['Back layer', 'Front', 'Trees & hills', undefined].sort())
    // One nameless <g> round everything is no group at all.
    expect(importSvg(svg(`<g transform="scale(2)">${r}${r}</g>`)).trace.groups).toBeUndefined()
  })

  it('keeps strokes as strokes, their width scaled by the transform', () => {
    const { trace } = importSvg(svg('<g transform="scale(2)"><line x1="0" y1="0" x2="10" y2="0" stroke="#123456" stroke-width="3"/></g>'))
    // Flat ends and sharp corners are what SVG draws unless told otherwise.
    expect(trace.paths).toEqual([{ d: 'M0 0L20 0', fill: '#123456', stroke: 6, line: { cap: 'butt', join: 'miter' } }])
  })

  it('keeps a stroke’s ends, corners and dashes, from the group or inline style', () => {
    const lineOf = (attrs: string) => importSvg(svg(`<g stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="scale(3)"><path fill="none" d="M0 0L9 0" ${attrs}/></g>`)).trace.paths[0].line
    expect(lineOf('')).toBeUndefined()
    expect(lineOf('stroke-dasharray="6px, 1"')).toEqual({ dash: [3, 0.5] })
    // pathLength: the file's own measure of the line, 90 for 9.
    expect(lineOf('pathLength="90" stroke-dasharray="20 40"')).toEqual({ dash: [1, 2] })
    // What a browser can't read, it skips; what it reads in any case, so does this.
    expect(lineOf('stroke-linecap="Square" stroke-linejoin="constructor"')).toEqual({ cap: 'square' })
    expect(lineOf('style="stroke-dasharray:4 2 !important"')).toEqual({ dash: [2, 1] })
    expect(lineOf('style="stroke-linecap:butt !important"')).toEqual({ cap: 'butt' })
    expect(lineOf('style="stroke-linecap:square;stroke-linejoin:bevel;stroke-dasharray:0 4 2"')).toEqual({ cap: 'square', join: 'bevel', dash: [0, 2, 1, 0, 2, 1] })
    for (const bad of ['10%', '3 -1', 'none', '0']) expect(lineOf(`stroke-dasharray="${bad}"`)).toBeUndefined()
  })

  it('says what it can’t keep, rather than dropping it silently', () => {
    const { trace, notes } = importSvg(
      svg(
        '<defs><pattern id="g"><rect width="1" height="1" fill="#ff8800"/></pattern></defs>' +
          '<rect width="10" height="10" fill="url(#g)"/><text x="0" y="50">Hi</text><text>there</text><image href="x.png"/><use href="#g"/><rect width="5" height="5" opacity="0.5"/>',
      ),
    )
    expect(trace.paths[0].fill).toBe('#000000')
    expect(notes).toEqual(expect.arrayContaining(['pattern (drawn in one color)', '2 × text', 'image', '<use> reference', 'transparency (drawn opaque)']))
  })

  it('refuses something that isn’t an SVG', () => {
    expect(() => importSvg('<html><body>nope</body></html>')).toThrow(/isn’t an SVG/)
  })
})

describe('shapes and paint, case by case', () => {
  const box = (d: string) => {
    const ns = nodes(d)
    const xs = ns.map((n) => n.x)
    const ys = ns.map((n) => n.y)
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  }

  it('rounds a rect’s corners, ry following rx, and never past half its side', () => {
    const [round, capped] = importSvg(svg('<rect width="40" height="20" rx="5"/><rect x="50" width="10" height="10" rx="30"/>')).trace.paths
    expect(round.d).toContain('C')
    expect(box(round.d)).toEqual([0, 0, 40, 20])
    // rx 30 on a 10 px square is capped at 5: the corners meet, the box stays.
    expect(box(capped.d)).toEqual([50, 0, 60, 10])
  })

  it('closes a polygon, and leaves a stroked polyline open', () => {
    const [polygon, polyline] = importSvg(svg('<polygon points="0,0 10,0 10,10"/><polyline points="20 0 30 0 30 10" fill="none" stroke="blue"/>')).trace.paths
    expect(polygon.d.trim().endsWith('Z')).toBe(true)
    expect(polyline.d).not.toMatch(/Z\s*$/i)
    expect(box(polyline.d)).toEqual([20, 0, 30, 10])
  })

  it('reads relative h and v from the current point', () => {
    const { trace } = importSvg(svg('<path d="M10 10h20v30h-20z"/>'))
    expect(box(trace.paths[0].d)).toEqual([10, 10, 30, 40])
  })

  it('scales an arc whose radii are too small to reach its end, as SVG does', () => {
    const d = arcsToCubics('M0 0A1 1 0 0 1 20 0')
    const ns = nodes(d)
    expect(ns.at(-1)).toMatchObject({ x: 20, y: 0 })
    // A half circle of radius 10, not a straight line.
    expect(Math.max(...ns.flatMap((n) => [n.y, n.in?.y ?? n.y, n.out?.y ?? n.y]).map(Math.abs))).toBeGreaterThan(5)
  })

  it('reads rgb() in numbers and percentages, short hex and names, and skips fill="none"', () => {
    const { trace } = importSvg(svg('<rect width="1" height="1" fill="rgb(100%, 0%, 50%)"/><rect width="1" height="1" fill="#0f0"/><rect width="1" height="1" fill="navy"/><rect width="1" height="1" fill="none"/>'))
    expect(trace.paths.map((p) => p.fill)).toEqual(['#ff0080', '#00ff00', '#000080'])
  })
})

describe('arc details', () => {
  it('reads minified flags that run into a decimal ("01.5.5")', () => {
    expect(nodes(arcsToCubics('M0 0a5 5 0 01.5.5')).pop()).toMatchObject({ x: 0.5, y: 0.5 })
  })
  it('gives S after an arc no reflected control point', () => {
    const d = arcsToCubics('M0 0A5 5 0 0 1 10 0S20 10 30 0')
    expect(d).toMatch(/C10 0 20 10 30 0$/)
  })
})

/** Where a gradient's own point lands in the drawing. */
const place = (g: Gradient, x: number, y: number) => {
  const [a, b, c, d, e, f] = g.transform ?? [1, 0, 0, 1, 0, 0]
  return { x: a * x + c * y + e, y: b * x + d * y + f }
}
const close = (p: { x: number; y: number }, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 6)
  expect(p.y).toBeCloseTo(y, 6)
}

describe('importing gradients', () => {
  it('keeps a userSpaceOnUse gradient, its gradientTransform and the groups’ transforms folded in', () => {
    const { trace, notes } = importSvg(
      svg(
        '<defs><linearGradient id="sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1" y2="0" gradientTransform="matrix(0 50 -50 0 10 0)">' +
          '<stop offset="0" stop-color="#55b7df"/><stop offset="1" stop-color="#2c7490"/></linearGradient></defs>' +
          '<g transform="translate(5 5)"><circle cx="40" cy="40" r="30" fill="url(#sky)"/></g>',
        'viewBox="0 0 100 100"',
      ),
    )
    const g = trace.paths[0].gradient!
    if (g.type !== 'linear') throw new Error('not linear')
    expect(g).toMatchObject({ type: 'linear', x1: 0, y1: 0, x2: 1, y2: 0, stops: [{ offset: 0, color: '#55b7df' }, { offset: 1, color: '#2c7490' }] })
    // Start at (10, 0) then the group's move; end 50 px straight down from it.
    close(place(g, g.x1, g.y1), 15, 5)
    close(place(g, g.x2, g.y2), 15, 55)
    // Filed under the stops' average, a color of its own.
    expect(trace.paths[0].fill).toBe('#4196b8')
    expect(notes).toEqual([])
  })

  it('places a bounding-box gradient (the default) on the shape’s own box, percentages and all', () => {
    const { trace } = importSvg(
      svg(
        '<defs><linearGradient id="g" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="20%" style="stop-color: red"/><stop offset="1" stop-color="blue"/></linearGradient></defs>' +
          '<g transform="scale(2)"><rect x="10" y="20" width="30" height="10" fill="url(#g)"/></g>',
      ),
    )
    const g = trace.paths[0].gradient!
    expect(g.stops).toEqual([{ offset: 0.2, color: '#ff0000' }, { offset: 1, color: '#0000ff' }])
    if (g.type !== 'linear') throw new Error('not linear')
    close(place(g, g.x1, g.y1), 20, 40)
    close(place(g, g.x2, g.y2), 20, 60)
  })

  it('puts a radial gradient’s default circle on the box of a curved shape, not its handles', () => {
    const { trace } = importSvg(svg('<defs><radialGradient id="r"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient></defs><circle cx="50" cy="50" r="20" fill="url(#r)"/>'))
    const g = trace.paths[0].gradient!
    if (g.type !== 'radial') throw new Error('not radial')
    close(place(g, g.cx, g.cy), 50, 50)
    close(place(g, g.cx + g.r, g.cy), 70, 50)
  })

  it('borrows stops and settings with href, and keeps the gradient on every separate area', () => {
    const { trace } = importSvg(
      svg(
        '<defs><linearGradient id="base" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffe700"/><stop offset="1" stop-color="#fff69f"/></linearGradient>' +
          '<linearGradient id="g" xlink:href="#base" x1="0" y1="0" x2="100" y2="0"/></defs>' +
          '<path d="M0 0H10V10H0Z M50 0H60V10H50Z" fill="url(#g)"/>',
        'viewBox="0 0 100 100" xmlns:xlink="http://www.w3.org/1999/xlink"',
      ),
    )
    expect(trace.paths).toHaveLength(2)
    for (const p of trace.paths) expect(p.gradient).toEqual({ type: 'linear', x1: 0, y1: 0, x2: 100, y2: 0, stops: [{ offset: 0, color: '#ffe700' }, { offset: 1, color: '#fff69f' }] })
  })

  it('draws one stop flat, none not at all, and says what a gradient loses', () => {
    const { trace, notes } = importSvg(
      svg(
        '<defs><linearGradient id="one"><stop offset="0" stop-color="#ff8800"/></linearGradient><linearGradient id="none"/>' +
          '<radialGradient id="off" fx="20%" spreadMethod="reflect"><stop offset="0" stop-color="#fff" stop-opacity="0.5"/><stop offset="1" stop-color="#000"/></radialGradient></defs>' +
          '<rect width="10" height="10" fill="url(#one)"/><rect width="10" height="10" fill="url(#none)"/>' +
          '<rect width="10" height="10" fill="url(#off)"/><line x2="10" stroke="url(#off)"/>',
      ),
    )
    expect(trace.paths.map((p) => [p.fill, Boolean(p.gradient)])).toEqual([
      ['#ff8800', false],
      ['#808080', true],
      ['#ffffff', false],
    ])
    expect(notes).toEqual(
      expect.arrayContaining(['radial gradient focal point (drawn centered)', 'repeating gradient (drawn padded)', 'transparency (drawn opaque)', 'gradient stroke (drawn in its first color)']),
    )
  })

  it('reads units, notes a gradient it couldn’t read, and paints a missing one’s fallback', () => {
    const { trace, notes } = importSvg(
      svg(
        '<defs><linearGradient id="mm" gradientUnits="userSpaceOnUse" x1="0" x2="10mm"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>' +
          '<linearGradient id="bad" x1="calc(1px)"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient></defs>' +
          '<rect width="50" height="10" fill="url(#mm)"/><rect width="10" height="10" fill="url(#bad)"/><rect width="10" height="10" fill="url(#gone) #ff0000"/><rect width="10" height="10" fill="url(#gone)"/>',
      ),
    )
    const g = trace.paths[0].gradient!
    if (g.type !== 'linear') throw new Error('not linear')
    expect(g.x2).toBeCloseTo(37.795, 2)
    expect(trace.paths.map((p) => [p.fill, Boolean(p.gradient)])).toEqual([
      ['#808080', true],
      ['#ffffff', false],
      ['#ff0000', false],
    ])
    expect(notes).toEqual(['gradient it couldn’t read (drawn in one color)'])
  })

  it('thins a gradient of more than 16 stops to 16, keeping its ends and order', () => {
    const stops = Array.from({ length: 40 }, (_, i) => `<stop offset="${i / 39}" stop-color="#${i.toString(16).padStart(2, '0')}0000"/>`).join('')
    const { trace, notes } = importSvg(svg(`<defs><linearGradient id="g">${stops}</linearGradient></defs><rect width="10" height="10" fill="url(#g)"/>`))
    const kept = trace.paths[0].gradient!.stops
    expect(kept).toHaveLength(16)
    expect(kept[0]).toEqual({ offset: 0, color: '#000000' })
    expect(kept[15]).toEqual({ offset: 1, color: '#270000' })
    for (let i = 1; i < kept.length; i++) expect(kept[i].offset).toBeGreaterThan(kept[i - 1].offset)
    expect(notes).toEqual(['gradient with more than 16 stops (some left out)'])
  })

  it('writes the gradients back out when the drawing is exported', () => {
    const { trace } = importSvg(svg('<defs><linearGradient id="g"><stop offset="0" stop-color="#55b7df"/><stop offset="1" stop-color="#2c7490"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/>'))
    const out = buildSvg(docFromTrace(trace))
    expect(out).toMatch(/<linearGradient [^>]*gradientUnits="userSpaceOnUse"[^>]*>.*#55b7df.*#2c7490.*<\/linearGradient>/)
    expect(out).toMatch(/fill="url\(#/)
  })
})

describe('shapes outside the artboard', () => {
  const file = svg(
    '<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="-40" x2="-20"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient></defs>' +
      '<rect x="10" y="10" width="20" height="20" fill="#ff0000"/>' +
      '<rect x="-40" y="-30" width="20" height="20" fill="url(#g)"/>' +
      '<line x1="90" y1="120" x2="110" y2="120" stroke="#0000ff" stroke-width="4"/>' +
      '<rect x="90" y="40" width="30" height="20" fill="#00ff00"/>',
    'viewBox="0 0 100 100" width="2in" height="2in"',
  )

  it('counts the shapes wholly outside it, and keeps them all until asked', () => {
    const { trace, outside, outsideChoice, grown } = importSvg(file)
    expect(outside).toBe(2)
    expect(trace.paths).toHaveLength(4)
    expect([trace.width, trace.height, outsideChoice, grown]).toEqual([100, 100, undefined, undefined])
  })

  it('deletes them, leaving a shape only partly outside', () => {
    const { trace, outsideChoice } = importSvg(file, 'delete')
    expect(outsideChoice).toBe('delete')
    expect(trace.paths.map((p) => p.fill)).toEqual(['#ff0000', '#00ff00'])
    expect([trace.width, trace.height]).toEqual([100, 100])
  })

  it('keeps them, growing the artboard round everything and moving the drawing into it', () => {
    const { trace, grown, size } = importSvg(file, 'keep')
    // From x -40 (the gradient square) to 120 (the green box); y -30 to 122 (the blue line's half width).
    expect(grown).toEqual({ x: 40, y: 30, width: 100, height: 100 })
    expect([trace.width, trace.height]).toEqual([160, 152])
    expect(nodes(trace.paths[0].d)[0]).toMatchObject({ x: 50, y: 40 })
    // The gradient moves with its square.
    const g = trace.paths[1].gradient!
    if (g.type !== 'linear') throw new Error('not linear')
    expect([g.x1, g.x2]).toEqual([0, 20])
    // The same scale on paper: 100 units were 2 inches, so 160 are 3.2.
    expect(size).toEqual({ width: 3.2, unit: 'in' })
  })

  it('reads the file’s physical width for the export, cm and pc in mm and pt; px or none leaves it alone', () => {
    expect(importSvg(svg('<rect width="1" height="1"/>', 'viewBox="0 0 10 10" width="3.5in"')).size).toEqual({ width: 3.5, unit: 'in' })
    expect(importSvg(svg('<rect width="1" height="1"/>', 'viewBox="0 0 10 10" width="5cm"')).size).toEqual({ width: 50, unit: 'mm' })
    expect(importSvg(svg('<rect width="1" height="1"/>', 'viewBox="0 0 10 10" width="2pc"')).size).toEqual({ width: 24, unit: 'pt' })
    expect(importSvg(svg('<rect width="1" height="1"/>', 'viewBox="0 0 10 10" width="300px"')).size).toBeUndefined()
    expect(importSvg(svg('<rect width="1" height="1"/>', 'viewBox="0 0 10 10"')).size).toBeUndefined()
    // A height that doesn't match the viewBox's shape: the export (height from proportions) couldn't keep both.
    expect(importSvg(svg('<rect width="1" height="1"/>', 'viewBox="0 0 10 10" width="2in" height="1in"')).size).toBeUndefined()
  })
})
