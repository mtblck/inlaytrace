import { describe, expect, it } from 'vitest'
import { peakPalette, presets, toSvg, trace, traceInlay } from './index'
import { parsePath } from './path'

/** 60 × 40: a red disc and a blue bar on white, drawn hard-edged. */
function card() {
  const width = 60
  const height = 40
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const c = (x - 18) ** 2 + (y - 20) ** 2 < 10 ** 2 ? [220, 40, 30] : x >= 36 && x < 52 && y >= 8 && y < 32 ? [30, 60, 200] : [255, 255, 255]
      data.set([...c, 255], (y * width + x) * 4)
    }
  return { data, width, height }
}

/** 60 × 40: a black ring 3 px wide on white, or white on black. */
function ring(light = false) {
  const width = 60
  const height = 40
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const r = Math.hypot(x - 30, y - 20)
      const ink = r > 11 && r < 14
      const v = ink !== light ? 0 : 255
      data.set([v, v, v, 255], (y * width + x) * 4)
    }
  return { data, width, height }
}

describe('trace(image, { preset }) (#162, #163)', () => {
  it('takes anything shaped like ImageData, and is Logo with no options', () => {
    const img = card()
    const r = trace(img)
    expect(r.width).toBe(60)
    expect(r.paths.map((p) => p.fill).sort()).toEqual(['#1e3cc8', '#dc281e', '#ffffff'])
    // The same as the old call with Logo's recipe written out.
    const logo = presets.logo
    const old = trace(img.data, img.width, img.height, { mode: 'palette', palette: peakPalette(img.data, 8, { width: img.width }), speckle: logo.speckle!, tolerance: logo.tolerance!, cornerAngle: logo.cornerAngle!, shapes: true, wholeBackground: true })
    expect(toSvg(r)).toBe(toSvg(old))
    expect(traceInlay(img, { preset: 'logo' })).toBe(toSvg(r))
  })

  it('lets any option override the preset', () => {
    const img = card()
    const fills = (r: { paths: { fill: string }[] }) => new Set(r.paths.map((p) => p.fill)).size
    expect(fills(trace(img, { colors: 2 }))).toBe(2)
    expect(fills(trace(img))).toBe(3)
  })

  it('traces in your own colors only, and never shades them with gradients', () => {
    const mine = ['#ffffff', '#cc0000', '#0044aa']
    for (const preset of ['logo', 'illustration', 'poster'] as const) {
      const r = trace(card(), { preset, palette: mine })
      for (const p of r.paths) {
        expect(mine).toContain(p.fill)
        expect(p.gradient).toBeUndefined()
      }
    }
  })

  it('traces line art as ink only, light ink when told, and leaves the caller’s pixels alone', () => {
    expect(trace(ring(), { preset: 'lineart' }).paths).toHaveLength(1)
    const light = ring(true)
    const before = Uint8ClampedArray.from(light.data)
    const inverted = trace(light, { preset: 'lineart', invert: true })
    expect(inverted.paths).toHaveLength(1)
    expect(toSvg(inverted)).toBe(toSvg(trace(ring(), { preset: 'lineart' })))
    expect(light.data).toEqual(before)
  })

  it('gives centerline strokes the same shape as every other path', () => {
    const r = trace(ring(), { preset: 'centerline' })
    expect(r.paths).toHaveLength(1)
    expect(r.paths[0]!.fill).toBe('#000000')
    expect(r.paths[0]!.stroke).toBeGreaterThan(2)
    expect(r.measuredWidth).toBe(r.paths[0]!.stroke)
    expect(trace(ring(), { preset: 'centerline', strokeWidth: 1.5 }).paths[0]!.stroke).toBe(1.5)
  })

  it('keeps pixel art’s exact colors and staircase', () => {
    const r = trace(card(), { preset: 'pixel' })
    for (const p of r.paths) expect(p.d).not.toContain('C')
  })

  it('says what went wrong with an unknown preset or too few bytes', () => {
    expect(() => trace(card(), { preset: 'nope' as 'logo' })).toThrow(/Unknown preset "nope"/)
    expect(() => trace(card(), { preset: 'toString' as 'logo' })).toThrow(/Unknown preset "toString"/)
    expect(() => trace({ data: new Uint8Array(10), width: 4, height: 4 })).toThrow(/4 × 4 × 4 bytes/)
  })

  it('lists every preset with its defaults', () => {
    expect(Object.keys(presets).sort()).toEqual(['centerline', 'illustration', 'lineart', 'logo', 'outline', 'pixel', 'poster'])
    expect(presets.outline.strokes).toBe(true)
    for (const name of ['logo', 'illustration', 'outline'] as const) expect(presets[name].layers).toBe(false)
    expect(presets.poster.layers).toBe(true)
  })
})

describe('grayscale (#196)', () => {
  it('traces in grays only, as many as asked, and keeps light and dark apart', () => {
    for (const preset of ['poster', 'illustration', 'logo'] as const) {
      const r = trace(card(), { preset, grayscale: true, colors: 3 })
      const fills = new Set(r.paths.map((p) => p.fill))
      expect(fills.size).toBeLessThanOrEqual(3)
      for (const f of fills) expect(f.slice(1, 3) === f.slice(3, 5) && f.slice(3, 5) === f.slice(5, 7)).toBe(true)
      // White stays white; the red disc is a darker grey than white and lighter than black.
      expect(fills.has('#ffffff')).toBe(true)
    }
  })

  it('changes nothing when off', () => {
    expect(toSvg(trace(card(), { preset: 'poster', grayscale: false }))).toBe(toSvg(trace(card(), { preset: 'poster' })))
  })
})

describe('Keep painted outlines', () => {
  it('puts the outlines’ ink on top of the color cap, so it pushes out no fill', () => {
    // Two near-equal tans parted by a faint 2 px line, with a small red square and a blue one; a cap of 3.
    const w = 120
    const h = 80
    const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let c = x === 59 || x === 60 ? [150, 110, 80] : x < 59 ? [200, 160, 120] : [210, 170, 130]
        if (x >= 20 && x < 30 && y >= 20 && y < 30) c = [220, 40, 50]
        if (x >= 80 && x < 100 && y >= 40 && y < 60) c = [30, 60, 160]
        data.set([...c, 255], (y * w + x) * 4)
      }
    const fills = (keepOutlines: boolean) => new Set(traceInlay({ data, width: w, height: h }, { preset: 'logo', colors: 3, shapes: false, keepOutlines }).match(/#[0-9a-f]{6}/g))
    // Without it the line is one of the three, and red is cut.
    expect(fills(false).has('#dc2832')).toBe(false)
    const kept = fills(true)
    expect(kept.size).toBe(4)
    expect(kept.has('#dc2832')).toBe(true)
  })
})

describe('a large pale fill beside the page (the jay’s belly)', () => {
  // A cream page, an off-white belly 0.05 from it, and more small colours than the cap holds.
  const width = 200
  const height = 120
  const SMALL: [number, number, number][] = [
    [9, 20, 44],
    [81, 126, 187],
    [41, 74, 158],
    [130, 132, 139],
    [149, 195, 229],
    [129, 84, 59],
    [196, 197, 197],
    [14, 46, 93],
    [200, 60, 60],
  ]
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const belly = x >= 20 && x < 60 && y >= 20 && y < 60
      const k = y >= 80 && y < 100 && x >= 10 && x < 190 ? Math.floor((x - 10) / 20) : -1
      data.set([...(belly ? [233, 230, 225] : k >= 0 ? SMALL[k] : [252, 249, 242]), 255], (y * width + x) * 4)
    }

  it('is a colour of its own at any cap, ahead of smaller details', () => {
    for (const colors of [4, 8, 10]) expect(peakPalette(data, colors, { width })).toContain('#e9e6e1')
  })

  it('so the belly never traces as a tint added later', () => {
    const fills = (colors: number) => trace({ data, width, height }, { preset: 'logo', colors }).paths.map((p) => p.fill)
    expect(fills(8)).toContain('#e9e6e1')
    expect(fills(10)).toContain('#e9e6e1')
  })
})

describe('cut out, each shape written whole under what is painted on it', () => {
  const subpaths = (d: string) => (d.match(/M/g) ?? []).length
  it('drops the holes the other shapes sit in, and paints it first', () => {
    const r = trace(card())
    expect(r.paths[0]!.fill).toBe('#ffffff')
    expect(subpaths(r.paths[0]!.d)).toBe(1)
    // The others are as they were: cut out, each its own outline.
    const cut = trace(card(), { wholeBackground: false })
    expect(subpaths(cut.paths[0]!.d)).toBe(3)
    expect(r.paths.slice(1).map((p) => p.d).sort()).toEqual(cut.paths.slice(1).map((p) => p.d).sort())
  })

  it('keeps a hole that has transparency in it', () => {
    const img = card()
    // A transparent window inside the white, away from both shapes.
    for (let y = 2; y < 6; y++) for (let x = 2; x < 30; x++) img.data[(y * img.width + x) * 4 + 3] = 0
    const back = trace(img).paths.find((p) => p.fill === '#ffffff')!
    expect(subpaths(back.d)).toBe(2)
  })

  it('writes a host whole under a thin shape painted on it, and keeps side-by-side shapes apart', () => {
    // 80 × 60: a green leaf on white, a dark vein 4 px wide from its middle out past its right edge, and a blue bar beside it.
    const width = 80
    const height = 60
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const c = x >= 30 && x < 74 && y >= 28 && y < 32 ? [20, 70, 30] : x >= 10 && x < 70 && y >= 10 && y < 50 ? [90, 180, 90] : x >= 4 && x < 8 && y >= 10 && y < 50 ? [30, 60, 200] : [255, 255, 255]
        data.set([...c, 255], (y * width + x) * 4)
      }
    const opts = { palette: ['#ffffff', '#5ab45a', '#14461e', '#1e3cc8'], shapes: false }
    // Even-odd over the path's nodes: every edge here is straight.
    const inside = (d: string, x: number, y: number) => {
      let n = 0
      for (const { nodes } of parsePath(d))
        nodes.forEach((a, k) => {
          const b = nodes[(k + 1) % nodes.length]!
          if (a.y > y !== b.y > y && x < a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)) n++
        })
      return n % 2 === 1
    }
    const r = trace({ data, width, height }, opts)
    const leaf = r.paths.find((p) => p.fill === '#5ab45a')!
    const vein = r.paths.find((p) => p.fill === '#14461e')!
    const bar = r.paths.find((p) => p.fill === '#1e3cc8')!
    // The leaf runs on under its vein, which is painted on it, and the vein stays as traced.
    expect(inside(leaf.d, 50, 30)).toBe(true)
    expect(r.paths.indexOf(vein)).toBeGreaterThan(r.paths.indexOf(leaf))
    const cut = trace({ data, width, height }, { ...opts, wholeBackground: false })
    expect(inside(cut.paths.find((p) => p.fill === '#5ab45a')!.d, 50, 30)).toBe(false)
    expect(vein.d).toBe(cut.paths.find((p) => p.fill === '#14461e')!.d)
    // The bar meets the background side by side and is written over it whole, as the background is under everything; it
    // and the leaf never reach under each other.
    expect(inside(bar.d, 20, 30)).toBe(false)
    expect(inside(leaf.d, 6, 30)).toBe(false)
  })

  it('leaves stacked shapes, Poster and Pixel art alone', () => {
    for (const o of [{ layers: true }, { preset: 'poster' }, { preset: 'pixel' }] as const) expect(toSvg(trace(card(), o))).toBe(toSvg(trace(card(), { ...o, wholeBackground: false })))
  })
})

describe('each shape in its own measured color', () => {
  // 300 × 200: paper, a field of leaves' green, and a small book cover in a green of its own, 0.017 away in OKLab.
  // Too small and too close for the palette to pick, so it is labelled as the leaves' green.
  const GREEN = '#2d4d29'
  const COVER = '#244a2e'
  function shelf() {
    const width = 300
    const height = 200
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const c = x >= 20 && x < 200 && y >= 20 && y < 180 ? [45, 77, 41] : x >= 230 && x < 260 && y >= 50 && y < 80 ? [36, 74, 46] : [251, 242, 220]
        data.set([...c, 255], (y * width + x) * 4)
      }
    return { data, width, height }
  }
  const fills = (options: Parameters<typeof trace>[1]) => new Set(trace(shelf(), options).paths.map((p) => p.fill))

  it('draws it in that color, though the palette has no such color', () => {
    expect(peakPalette(shelf().data, 24, { width: 300 })).not.toContain(COVER)
    expect(fills({ preset: 'illustration' })).toEqual(new Set(['#fbf2dc', GREEN, COVER]))
  })

  it('adds no color when the count you set held the palette back, or the palette is your own', () => {
    expect(fills({ preset: 'illustration', colors: 2 })).toEqual(new Set(['#fbf2dc', GREEN]))
    expect(fills({ preset: 'illustration', palette: ['#fbf2dc', GREEN] })).toEqual(new Set(['#fbf2dc', GREEN]))
  })

  it('merges the new color like any other', () => {
    expect(fills({ preset: 'illustration', merge: { [COVER]: GREEN } })).toEqual(new Set(['#fbf2dc', GREEN]))
    // And a merge of the paper leaves the cover its own.
    expect(fills({ preset: 'illustration', merge: { '#fbf2dc': GREEN } })).toEqual(new Set([GREEN, COVER]))
  })
})
