/** "Check this" (ADR 0019): why a trace in a set may want a look before it's used. Loads with the set's background traces and its strip. */
import type { PresetId } from '../engine/presets'
import type { SetItem } from './imageSet'

/** Looks that draw flat color or outlines: a photo traced in one of them comes out as blotches. Centerline (the Pen plotter's) and Pixel art are picked for what they do to any image. */
const FLAT: ReadonlySet<PresetId> = new Set(['logo', 'outline', 'lineart'])
/** Past this many shapes a trace in a look that should have few is likely noise: slow to cut, plot or edit. Poster and Low-poly are meant to have many. */
export const MANY_SHAPES = 3000
const MANY_OK: ReadonlySet<PresetId> = new Set(['photo', 'lowpoly'])

/** How many shapes an SVG draws. */
export const shapesIn = (svg: string) => svg.match(/<path\b/g)?.length ?? 0

/**
 * Why a trace in a set may want a look ("Check this"), or null: a photo in a
 * look made for flat art, or far more shapes than its look should make.
 */
export function checkOf(shapes: number, kind: 'photo' | 'drawing' | null, preset: PresetId): string | null {
  if (kind === 'photo' && FLAT.has(preset)) return 'looks like a photo: Poster may suit it better'
  if (shapes > MANY_SHAPES && !MANY_OK.has(preset)) return `${shapes.toLocaleString('en-US')} shapes, which may be noise`
  return null
}

/** Each ticked image of the set that wants a look, with why (`cuts`: a card that cuts is picked): "Check this" marks, and the line at the top of the strip. */
export const toCheck = (items: SetItem[], cuts: boolean) =>
  items.flatMap((i) => {
    // Thin parts only while a card that cuts is picked: they're about its files.
    const why = [i.check, cuts && i.thin ? `${i.thin} ${i.thin === 1 ? 'part' : 'parts'} too thin to cut` : null].filter(Boolean).join('; ')
    return why && !i.out ? [{ key: i.key, name: i.title ?? i.file.name, why }] : []
  })
