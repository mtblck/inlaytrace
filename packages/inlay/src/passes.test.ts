// The regions the clean-up passes keep between them (#361, regions.ts `RegionMap`) must be the regions of the labels
// as they are whenever a pass reads them: a pass that wrote a label and did not say so would hand the next one stale
// regions, and byte-identical output on today's fixtures would not show it.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Resvg } from '@resvg/resvg-js'
import jpeg from 'jpeg-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { trace, type ImageLike, type PresetName } from './index'
import { RegionMap, components } from './regions'
import { ownShadeSteps } from './recolor'

const FIXTURES = join(__dirname, '../../../scripts/fixtures')

function render(svg: string, width: number): ImageLike {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: width }, background: '#ffffff', font: { loadSystemFonts: false } }).render()
  return { data: new Uint8Array(r.pixels), width: r.width, height: r.height }
}

function lossy(img: ImageLike): ImageLike {
  const enc = jpeg.encode({ data: Uint8Array.from(img.data), width: img.width, height: img.height }, 72)
  const d = jpeg.decode(enc.data, { useTArray: true, formatAsRGBA: true })
  return { data: d.data, width: d.width, height: d.height }
}

/** Every `get` checked against regions found afresh; returns how many were stale. */
function watchRegions() {
  const get = RegionMap.prototype.get
  let stale = 0
  vi.spyOn(RegionMap.prototype, 'get').mockImplementation(function (this: RegionMap) {
    const kept = get.call(this)
    const fresh = (this as unknown as { find: () => ReturnType<typeof components> }).find()
    if (kept.comp.length !== fresh.comp.length || kept.comp.some((c, i) => c !== fresh.comp[i]) || kept.compLabel.length !== fresh.compLabel.length || kept.compLabel.some((l, i) => l !== fresh.compLabel[i]))
      stale++
    return kept
  })
  return () => stale
}

afterEach(() => vi.restoreAllMocks())

describe('regions kept between passes', () => {
  // Small and few: CI runs the test files side by side, and this took 100 s there at 320 px over five fixtures.
  const SPREAD = ['junctions-hair', 'painted', 'gradients-soft']
  const files = readdirSync(FIXTURES).filter((f) => SPREAD.includes(f.replace(/\.svg$/, '')))
  const PRESETS: PresetName[] = ['logo', 'illustration', 'outline', 'poster', 'lineart']

  it.each(files)('%s: every pass reads the regions of the labels as they are', (file) => {
    const svg = readFileSync(join(FIXTURES, file), 'utf8')
    const clean = render(svg, 200)
    const images = [clean, lossy(clean)]
    const stale = watchRegions()
    for (const img of images) for (const preset of PRESETS) trace(img, { preset })
    expect(stale()).toBe(0)
  }, 60_000)

  it('ownShades: a shade that takes a color the palette has already moves labels, and says so', () => {
    // The left half is labeled #f00000 but is exactly #ff0000, which the palette has: no color is added.
    const w = 40
    const h = 40
    const rgba = new Uint8ClampedArray(w * h * 4)
    const labels = new Int32Array(w * h)
    for (let i = 0; i < w * h; i++) {
      const left = i % w < 20
      rgba.set(left ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4)
      labels[i] = left ? 0 : 2
    }
    const colors = ['#f00000', '#ff0000', '#0000ff']
    const drawn = [true, true, true]
    const regions = new RegionMap(labels, w, h, (l) => drawn[l])
    regions.get()
    const steps = ownShadeSteps(labels, rgba, w, h, colors, drawn, 4, undefined, null, null, regions)
    let r = steps.next()
    while (!r.done) r = steps.next()
    expect(r.value).toBe(0)
    expect(labels[0]).toBe(1)
    const fresh = components(labels, w, h, (l) => drawn[l])
    expect(Array.from(regions.get().compLabel)).toEqual(Array.from(fresh.compLabel))
  })
})
