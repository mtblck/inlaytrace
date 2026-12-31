/**
 * Runs every preset through the real engine (Inlay, via the worker's own
 * runTrace), so a change to the option mapping that breaks a preset fails
 * here rather than in the browser.
 */
import { describe, expect, expectTypeOf, it } from 'vitest'
import { runTrace } from './run'
import { PRESETS, canOwnColors, gradientsOn, ownPaletteOf, settingsFor, smoothingOn, toTraceOptions, type TraceOptions, finerFor } from './presets'
import { parseTrace } from '../lib/svg'
import { inksOf } from '../lib/doc'
import { checkSettings } from '../lib/sessionCheck'
import { peakPalette, type ImageLike, type TraceOptions as PackageOptions } from 'inlaytrace'

/** A 96×64 test card: background, a red disc, a blue bar, a dark outline, and noise. */
function testCard() {
  const w = 96
  const h = 64
  const px = new Uint8ClampedArray(w * h * 4)
  let seed = 7
  const noise = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) % 9) - 4
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let c = [246, 242, 234]
      if ((x - 30) ** 2 + (y - 32) ** 2 < 18 ** 2) c = [214, 64, 32]
      if (x > 58 && x < 86 && y > 16 && y < 48) c = [40, 80, 200]
      if (x === 4 || x === 91 || y === 4 || y === 59) c = [20, 18, 16]
      if (x === 3 && y < 4) c = [133, 130, 125] // a few anti-aliased edge pixels (0.1%)
      px.set([c[0] + noise(), c[1] + noise(), c[2] + noise(), 255], (y * w + x) * 4)
    }
  return { px: new Uint8Array(px.buffer), w, h }
}

/** The worker's own entry point; it may flip pixels in place, so it gets a copy. */
const trace = (px: Uint8Array, w: number, h: number, options: TraceOptions) => parseTrace(runTrace(px.slice(), w, h, options))

describe('presets against the real engine', () => {
  const { px, w, h } = testCard()

  for (const preset of PRESETS) {
    it(`${preset.label} produces a usable trace`, () => {
      const t = trace(px, w, h, toTraceOptions(settingsFor(preset.id)))
      expect(t.width).toBe(w)
      expect(t.paths.length).toBeGreaterThan(0)
      const inks = inksOf(t).length
      if (preset.id === 'lineart') expect(inks).toBe(1)
      else expect(inks).toBeLessThanOrEqual(preset.defaults.colors)
    })
  }

  it('line art with light ink traces the light shapes, not the dark background', () => {
    // A light disc on a dark card: dark ink would trace the card around the hole;
    // light ink should trace the disc itself, which is one compact shape.
    const w = 64
    const h = 64
    const card = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = (x - 32) ** 2 + (y - 32) ** 2 < 14 ** 2 ? 240 : 12
        card.set([v, v, v, 255], (y * w + x) * 4)
      }
    const light = { ...settingsFor('lineart'), lightInk: true }
    const opts = toTraceOptions(light)
    expect(opts.invert).toBe(true)
    const t = trace(card, w, h, opts)
    // Every traced shape starts on the disc (x, y ≥ 18), not at the card's corner.
    for (const p of t.paths) {
      const [x, y] = p.d.match(/^M\s*([\d.]+)[ ,]([\d.]+)/)!.slice(1).map(Number)
      expect(Math.min(x, y)).toBeGreaterThan(10)
    }
    // And the control: dark ink on the same card does trace from the corner.
    const dark = trace(card, w, h, toTraceOptions(settingsFor('lineart')))
    const edge = (d: string) => {
      const [x, y] = d.match(/^M\s*([\d.]+)[ ,]([\d.]+)/)!.slice(1).map(Number)
      return x === 0 || x === w || y === 0 || y === h
    }
    expect(dark.paths.some((p) => edge(p.d))).toBe(true) // starts on the card's edge
    expect(toTraceOptions(settingsFor('lineart')).invert).toBeUndefined()
  })

  it('the color cap is honored', () => {
    const s = { ...settingsFor('illustration'), colors: 3 }
    expect(inksOf(trace(px, w, h, toTraceOptions(s))).length).toBeLessThanOrEqual(3)
  })
})

describe('peak palette', () => {
  const { px } = testCard()

  it('returns the flat colors, not their anti-aliased blends', () => {
    const palette = peakPalette(px, 8)
    // Background, red, blue and the dark outline; the grey edge shade is too rare to count.
    expect(palette).toHaveLength(4)
    const near = (hex: string, [r, g, b]: number[]) =>
      Math.abs(parseInt(hex.slice(1, 3), 16) - r) + Math.abs(parseInt(hex.slice(3, 5), 16) - g) + Math.abs(parseInt(hex.slice(5, 7), 16) - b) < 12
    for (const c of [[246, 242, 234], [214, 64, 32], [40, 80, 200], [20, 18, 16]]) expect(palette.some((h) => near(h, c))).toBe(true)
  })

  it('respects the cap, most common first', () => {
    expect(peakPalette(px, 2)).toHaveLength(2)
    expect(peakPalette(px, 2)[0].startsWith('#f')).toBe(true)
  })
})

describe('exact shapes setting', () => {
  it('is on for the flat-art presets and only reaches the tracer there', () => {
    for (const p of PRESETS) {
      const on = p.id === 'logo' || p.id === 'illustration' || p.id === 'outline' || p.id === 'lineart'
      expect(settingsFor(p.id).exact).toBe(on)
      expect(!!toTraceOptions(settingsFor(p.id)).exactShapes).toBe(on)
      // Turned on by hand, Poster and Pixel art still don't use it.
      expect(!!toTraceOptions({ ...settingsFor(p.id), exact: true }).exactShapes).toBe(on)
      // Low-poly fits no outlines, so it isn't told either way.
      expect(toTraceOptions({ ...settingsFor(p.id), exact: false }).exactShapes).toBe(p.id === 'lowpoly' ? undefined : false)
    }
  })

  it('survives a saved session, and a session from before it gets the default', () => {
    expect(checkSettings({ ...settingsFor('logo'), exact: false }).exact).toBe(false)
    const { exact: _, ...old } = settingsFor('illustration')
    expect(checkSettings(old).exact).toBe(true)
  })
})

describe('Outline art', () => {
  it('is the only preset that traces lines as strokes', () => {
    for (const p of PRESETS) expect(!!toTraceOptions(settingsFor(p.id)).strokes).toBe(p.id === 'outline')
  })

  it('cuts every look but Poster out by default, so each edge is traced once and shared', () => {
    for (const p of PRESETS) {
      expect(settingsFor(p.id).shapes).toBe(p.id === 'photo' ? 'stacked' : 'cutout')
      expect(toTraceOptions(settingsFor(p.id)).shapes).toBe(p.id === 'photo' ? 'layers' : p.id === 'pixel' || p.id === 'lineart' || p.id === 'centerline' || p.id === 'lowpoly' ? undefined : 'cutout')
      // Only the package's own spelling: none of its deprecated ones.
      expect(toTraceOptions(settingsFor(p.id))).not.toHaveProperty('layers')
    }
  })

  it('cuts every shape out to tile when Tiled, in the flat-art looks', () => {
    for (const id of ['logo', 'illustration', 'outline'] as const) {
      expect(toTraceOptions({ ...settingsFor(id), shapes: 'tiled' }).shapes).toBe('tiled')
      expect(toTraceOptions({ ...settingsFor(id), shapes: 'tiled' })).not.toHaveProperty('wholeBackground')
    }
  })

  it('draws gradients in Illustration and Outline art, cut out or stacked, until turned off', () => {
    for (const id of ['illustration', 'outline'] as const) {
      expect(toTraceOptions(settingsFor(id)).gradients).toBe(true)
      expect(toTraceOptions({ ...settingsFor(id), shapes: 'stacked' }).gradients).toBe(true)
      expect(toTraceOptions({ ...settingsFor(id), gradients: false }).gradients).toBe(false)
      expect(toTraceOptions({ ...settingsFor(id), useOwnColors: true, ownColors: ['#000000', '#ffffff'] }).gradients).toBe(false)
    }
    for (const id of ['logo', 'photo'] as const) expect(toTraceOptions(settingsFor(id)).gradients).toBeUndefined()
  })

  it('smooths painted shading only when asked, and only for the peak-palette presets', () => {
    for (const id of ['logo', 'illustration', 'outline'] as const) {
      expect(toTraceOptions(settingsFor(id)).smoothShading).toBeUndefined()
      expect(toTraceOptions({ ...settingsFor(id), smoothShading: true }).smoothShading).toBe(true)
      // Turned off by hand, the package is told so: left out, it smooths a noisy image by itself.
      expect(toTraceOptions({ ...settingsFor(id), autoSmooth: false }).smoothShading).toBe(false)
    }
    for (const id of ['photo', 'pixel', 'lineart', 'centerline'] as const) expect(toTraceOptions({ ...settingsFor(id), smoothShading: true }).smoothShading).toBeUndefined()
  })

  it('takes the blur out only when asked, and only for the peak-palette presets', () => {
    for (const id of ['logo', 'illustration', 'outline'] as const) {
      expect(toTraceOptions(settingsFor(id)).deblur).toBeUndefined()
      expect(toTraceOptions({ ...settingsFor(id), deblur: true }).deblur).toBe(true)
    }
    for (const id of ['photo', 'pixel', 'lineart', 'centerline'] as const) expect(toTraceOptions({ ...settingsFor(id), deblur: true }).deblur).toBeUndefined()
  })

  it('keeps painted outlines only when asked, telling the package how far the image was enlarged', () => {
    expect(toTraceOptions(settingsFor('illustration')).keepOutlines).toBeUndefined()
    expect(toTraceOptions(settingsFor('lineart')).linesOnly).toBeUndefined()
    expect(toTraceOptions({ ...settingsFor('lineart'), linesOnly: true }).linesOnly).toBe(true)
    expect(toTraceOptions({ ...settingsFor('centerline'), linesOnly: true }).linesOnly).toBe(true)
    expect(toTraceOptions({ ...settingsFor('illustration'), keepOutlines: true }).keepOutlines).toBe(true)
    expect(toTraceOptions({ ...settingsFor('illustration'), keepOutlines: true }, 2).scale).toBe(2)
    expect(toTraceOptions({ ...settingsFor('photo'), keepOutlines: true }).keepOutlines).toBeUndefined()
  })

  it('passes on how far the image was enlarged, for every preset (its speck size is in the pixels of the image as given)', () => {
    expect(toTraceOptions(settingsFor('outline'), 2.5).scale).toBe(2.5)
    expect(toTraceOptions(settingsFor('outline')).scale).toBeUndefined()
    expect(toTraceOptions(settingsFor('illustration'), 2.5).scale).toBe(2.5)
    expect(toTraceOptions(settingsFor('photo'), 2.5).scale).toBe(2.5)
    expect(toTraceOptions(settingsFor('pixel'), 2).scale).toBe(2)
    expect(toTraceOptions(settingsFor('lineart'), 2).scale).toBe(2)
  })

  it('traces an outlined card with a stroked line, the fills meeting beneath it', () => {
    // A pale card outlined 3 px in blue, on white.
    const w = 120
    const h = 80
    const px = new Uint8Array(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const inside = x >= 20 && x < 100 && y >= 15 && y < 65
        const edge = inside && (x < 23 || x >= 97 || y < 18 || y >= 62)
        px.set([...(edge ? [76, 132, 172] : inside ? [226, 238, 246] : [255, 255, 255]), 255], (y * w + x) * 4)
      }
    const t = trace(px, w, h, toTraceOptions(settingsFor('outline')))
    const lines = t.paths.filter((p) => p.stroke)
    expect(lines).toHaveLength(1)
    expect(lines[0].stroke).toBeGreaterThan(2.5)
    expect(lines[0].stroke).toBeLessThan(3.6)
    expect(t.paths.filter((p) => !p.stroke && p.fill === lines[0].fill)).toHaveLength(0)
    // Illustration, the same but shapes: the outline is a filled ring.
    expect(trace(px, w, h, toTraceOptions(settingsFor('illustration'))).paths.some((p) => p.stroke)).toBe(false)
  })
})

describe('your own colors', () => {
  const { px, w, h } = testCard()
  const mine = ['#111111', '#ffffff', '#cc0000', '#ffcc00', '#0044aa', '#00aa44']

  it('are offered on the color presets whose palettes are picked', () => {
    for (const p of PRESETS) expect(canOwnColors(p.id)).toBe(p.id === 'logo' || p.id === 'illustration' || p.id === 'outline' || p.id === 'photo' || p.id === 'lowpoly')
  })

  it('reach the tracer only when switched on, offered and not empty', () => {
    const s = { ...settingsFor('logo'), ownColors: mine }
    expect(toTraceOptions(s).palette).toBeUndefined()
    expect(toTraceOptions({ ...s, useOwnColors: true }).palette).toEqual(mine)
    expect(toTraceOptions({ ...s, ownColors: [], useOwnColors: true }).palette).toBeUndefined()
    expect(ownPaletteOf({ ...s, preset: 'pixel', useOwnColors: true })).toBeNull()
    expect(toTraceOptions({ ...s, preset: 'lineart', useOwnColors: true }).palette).toBeUndefined()
  })

  it('turn off gradients, whose stops would bring back the image’s colors', () => {
    // The package turns them off for a given palette; the app passes Gradients explicitly, so it must pass it off.
    expect(toTraceOptions({ ...settingsFor('illustration'), ownColors: mine, useOwnColors: true }).gradients).toBe(false)
    const t = trace(px, w, h, toTraceOptions({ ...settingsFor('illustration'), ownColors: mine, useOwnColors: true }))
    expect(t.paths.some((p) => p.gradient)).toBe(false)
  })

  for (const id of ['logo', 'illustration', 'outline', 'photo'] as const)
    it(`trace ${id} in only those colors`, () => {
      const t = trace(px, w, h, toTraceOptions({ ...settingsFor(id), ownColors: mine, useOwnColors: true }))
      expect(t.paths.length).toBeGreaterThan(0)
      for (const p of t.paths) expect(mine).toContain(p.fill)
      // The red disc comes out in my red, the blue bar in my blue.
      expect(inksOf(t).map((i) => i.hex)).toEqual(expect.arrayContaining(['#cc0000', '#0044aa']))
    })

  it('survive a saved session, malformed entries dropped', () => {
    const s = checkSettings({ ...settingsFor('logo'), ownColors: ['#CC0000', 'nope', 3, '#cc0000', '#abc'], useOwnColors: true })
    expect(s.ownColors).toEqual(['#cc0000', '#aabbcc'])
    expect(s.useOwnColors).toBe(true)
    const { ownColors: _, useOwnColors: __, ...old } = settingsFor('logo')
    expect(checkSettings(old)).toMatchObject({ ownColors: [], useOwnColors: false })
  })
})

describe('close small gaps (#145)', () => {
  it('is on for Line art, Centerline and Outline art, and off when unticked', () => {
    for (const p of PRESETS) {
      const on = p.id === 'lineart' || p.id === 'centerline' || p.id === 'outline'
      expect(toTraceOptions(settingsFor(p.id)).closeGaps, p.id).toBe(on ? true : undefined)
      // Off is said out loud where the package's preset would otherwise close gaps.
      expect(toTraceOptions({ ...settingsFor(p.id), closeGaps: false }).closeGaps).toBe(on ? false : undefined)
    }
  })

  it('is kept in a saved session', () => {
    expect(checkSettings({ ...settingsFor('lineart'), closeGaps: false })).toMatchObject({ closeGaps: false })
  })
})

describe('grays only (#196)', () => {
  it('reaches the tracer only on Poster, Illustration and Low-poly, and not with your own colors', () => {
    for (const p of PRESETS) expect(!!toTraceOptions({ ...settingsFor(p.id), grayscale: true }).grayscale).toBe(p.id === 'photo' || p.id === 'illustration' || p.id === 'lowpoly')
    expect(toTraceOptions(settingsFor('photo')).grayscale).toBeUndefined()
    expect(toTraceOptions({ ...settingsFor('photo'), grayscale: true, ownColors: ['#ff0000', '#ffffff'], useOwnColors: true }).grayscale).toBeUndefined()
  })

  it('traces Poster in grays, as many as the slider says', () => {
    const { px, w, h } = testCard()
    const t = trace(px, w, h, toTraceOptions({ ...settingsFor('photo'), grayscale: true, colors: 4 }))
    const inks = inksOf(t).map((i) => i.hex)
    expect(inks.length).toBeLessThanOrEqual(4)
    for (const hex of inks) expect(hex.slice(1, 3) === hex.slice(3, 5) && hex.slice(3, 5) === hex.slice(5, 7)).toBe(true)
  })

  it('is kept in a saved session', () => {
    expect(checkSettings({ ...settingsFor('photo'), grayscale: true }).grayscale).toBe(true)
  })
})

describe('whether Smooth noise and shading shows as on', () => {
  const base = settingsFor('logo')
  it('is on when asked for, whatever the last trace did', () => {
    for (const smoothed of [false, true]) for (const autoSmooth of [false, true]) expect(smoothingOn({ ...base, smoothShading: true, autoSmooth }, smoothed)).toBe(true)
  })
  it('left to the tracer, follows whether the last trace smoothed', () => {
    expect(smoothingOn(base, true)).toBe(true)
    expect(smoothingOn(base, false)).toBe(false)
  })
  it('stays off once turned off by hand', () => {
    for (const smoothed of [false, true]) expect(smoothingOn({ ...base, autoSmooth: false }, smoothed)).toBe(false)
  })
})

describe('Gradients in Logo and Poster are left to the tracer until set by hand', () => {
  it('passes no gradients option by default, false once turned off, true once turned on', () => {
    for (const id of ['logo', 'photo'] as const) {
      const base = settingsFor(id)
      expect('gradients' in toTraceOptions(base)).toBe(false)
      expect(toTraceOptions({ ...base, autoGradients: false }).gradients).toBe(false)
      expect(toTraceOptions({ ...base, gradients: true, autoGradients: false }).gradients).toBe(true)
      // Your own colors: the package turns gradients off itself.
      expect('gradients' in toTraceOptions({ ...base, gradients: true, ownColors: ['#112233', '#445566'], useOwnColors: true })).toBe(false)
    }
    expect(toTraceOptions(settingsFor('illustration')).gradients).toBe(true)
    expect('gradients' in toTraceOptions(settingsFor('pixel'))).toBe(false)
  })

  it('shows the switch on when asked for, or when the last trace found soft shading', () => {
    for (const id of ['logo', 'photo'] as const) {
      const base = settingsFor(id)
      expect(gradientsOn(base, false)).toBe(false)
      expect(gradientsOn(base, true)).toBe(true)
      expect(gradientsOn({ ...base, autoGradients: false }, true)).toBe(false)
      expect(gradientsOn({ ...base, gradients: true, autoGradients: false }, false)).toBe(true)
      expect(gradientsOn({ ...base, ownColors: ['#112233', '#445566'], useOwnColors: true }, true)).toBe(false)
    }
    // Illustration always looks for shades: the switch is its setting, whatever the image.
    expect(gradientsOn(settingsFor('illustration'), false)).toBe(true)
    expect(gradientsOn({ ...settingsFor('illustration'), gradients: false }, true)).toBe(false)
    expect(gradientsOn(settingsFor('lineart'), true)).toBe(false)
  })
})

describe('the package API, as the browser sees it (#163)', () => {
  it("takes the DOM's ImageData as it is, and the options the app sends", () => {
    // Type-level: the package has no DOM types, so ImageData fits by its shape alone.
    expectTypeOf<ImageData>().toExtend<ImageLike>()
    expectTypeOf<ReturnType<typeof toTraceOptions>>().toExtend<PackageOptions>()
  })
})

describe('Low-poly', () => {
  it('leaves a 2× carried over from another look off', () => {
    expect(finerFor({ ...settingsFor('lowpoly'), fineDetail: true })).toBe(false)
    expect(finerFor({ ...settingsFor('illustration'), fineDetail: true })).toBe(true)
  })
  it('passes only its own options: colors, triangles, grays and your own colors', () => {
    expect(toTraceOptions(settingsFor('lowpoly'))).toEqual({ preset: 'lowpoly', colors: 32, triangles: 2000 })
    expect(toTraceOptions({ ...settingsFor('lowpoly'), triangles: 500, ownColors: ['#ff0000', '#ffffff'], useOwnColors: true })).toEqual({ preset: 'lowpoly', colors: 32, triangles: 500, palette: ['#ff0000', '#ffffff'] })
  })
})
