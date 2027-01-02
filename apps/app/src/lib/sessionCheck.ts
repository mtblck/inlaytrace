/**
 * A saved session's settings and edits, checked on the way back in
 * (lib/session.ts): anything malformed is dropped, since it becomes markup or
 * file contents.
 */
import { PRESETS, settingsFor, TRIANGLES, type Settings } from '../engine/presets'
import { PATH_DATA, checkGradient, normalizeHex } from './svg'
import { addColors } from './colors'
import { checkGroups, cleanName, validOpacity, type Doc, type Edits } from './doc'
import { checkLine } from './lineStyle'
import { checkText } from './textShape'
import { checkVaried } from './width'
import { checkCleanup } from './cleanup'
import { checkSticker } from './sticker'
import { fileTitle } from './image'

/** A saved name for the image, made safe again (it becomes file names); null for anything else. */
export const checkTitle = (x: unknown): string | null => (typeof x === 'string' ? fileTitle(x) : null)

export const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

/** A saved preset's defaults, overlaid with whatever saved fields have the right type. */
export function checkSettings(x: unknown): Settings {
  const preset = isObj(x) && PRESETS.some((p) => p.id === x.preset) ? (x.preset as Settings['preset']) : 'logo'
  const out = settingsFor(preset)
  if (!isObj(x)) return out
  for (const k of ['colors', 'speckle', 'smoothing', 'corners'] as const) if (typeof x[k] === 'number' && Number.isFinite(x[k])) out[k] = x[k] as number
  if (x.threshold === null || x.threshold === 'auto' || typeof x.threshold === 'number') out.threshold = x.threshold as Settings['threshold']
  if (typeof x.lightInk === 'boolean') out.lightInk = x.lightInk
  if (typeof x.linesOnly === 'boolean') out.linesOnly = x.linesOnly
  if (typeof x.closeGaps === 'boolean') out.closeGaps = x.closeGaps
  if (typeof x.exact === 'boolean') out.exact = x.exact
  if (typeof x.removeBackground === 'boolean') out.removeBackground = x.removeBackground
  if (typeof x.ignoreHoles === 'boolean') out.ignoreHoles = x.ignoreHoles
  if (typeof x.aiUpscale === 'boolean') out.aiUpscale = x.aiUpscale
  if (typeof x.fineDetail === 'boolean') out.fineDetail = x.fineDetail
  // Saved before the guide's 2× followed the look: as set, by hand.
  if (typeof x.autoFine === 'boolean') out.autoFine = x.autoFine
  if (typeof x.deblur === 'boolean') out.deblur = x.deblur
  if (typeof x.smoothShading === 'boolean') out.smoothShading = x.smoothShading
  // Saved before noisy images were smoothed by themselves: left on, as a new image has it.
  if (typeof x.autoSmooth === 'boolean') out.autoSmooth = x.autoSmooth
  if (typeof x.keepOutlines === 'boolean') out.keepOutlines = x.keepOutlines
  if (typeof x.grayscale === 'boolean') out.grayscale = x.grayscale
  if (typeof x.recogniseText === 'boolean') out.recogniseText = x.recogniseText
  if (typeof x.strokeWidth === 'number' && Number.isFinite(x.strokeWidth) && x.strokeWidth >= 0) out.strokeWidth = x.strokeWidth
  if (typeof x.triangles === 'number' && Number.isFinite(x.triangles)) out.triangles = Math.round(Math.min(TRIANGLES.max, Math.max(TRIANGLES.min, x.triangles)))
  if (x.shapes === 'stacked' || x.shapes === 'cutout' || (x.shapes === 'tiled' && (preset === 'logo' || preset === 'illustration' || preset === 'outline'))) out.shapes = x.shapes
  // Saved before Logo and Poster drew gradients by themselves: left on, as a new image has it.
  if (typeof x.autoGradients === 'boolean') out.autoGradients = x.autoGradients
  if (typeof x.gradients === 'boolean') out.gradients = x.gradients
  // Saved before Gradients was its own setting: they came with Stacked and went with Cut out.
  else if (x.shapes === 'cutout') out.gradients = false
  if (Array.isArray(x.ownColors)) out.ownColors = addColors([], x.ownColors.filter((c): c is string => typeof c === 'string'))
  if (typeof x.useOwnColors === 'boolean') out.useOwnColors = x.useOwnColors
  if (isObj(x.merge)) out.merge = Object.fromEntries(Object.entries(x.merge).filter(([a, b]) => normalizeHex(a) && typeof b === 'string' && normalizeHex(b)) as [string, string][])
  return out
}

const PATH_ID = /^[\w-]{1,64}$/

/** Saved edits with anything malformed dropped (it would become markup or file contents). */
export function checkEdits(x: unknown): Edits {
  const empty: Edits = { inks: { recolor: {}, removed: [] }, doc: null, background: null }
  if (!isObj(x)) return empty
  const inks = isObj(x.inks) ? x.inks : {}
  const recolor = isObj(inks.recolor) ? Object.fromEntries(Object.entries(inks.recolor).filter(([a, b]) => normalizeHex(a) && typeof b === 'string' && normalizeHex(b)) as [string, string][]) : {}
  const removed = Array.isArray(inks.removed) ? inks.removed.filter((h): h is string => typeof h === 'string' && !!normalizeHex(h)) : []
  const background = typeof x.background === 'string' ? normalizeHex(x.background) : null
  let doc: Doc | null = null
  const d = x.doc
  if (isObj(d) && typeof d.width === 'number' && typeof d.height === 'number' && Array.isArray(d.paths)) {
    const paths = d.paths
      // Checked as a fresh trace is (parseTrace), since they go into markup as they are.
      .filter((p): p is Doc['paths'][number] => isObj(p) && typeof p.id === 'string' && PATH_ID.test(p.id) && typeof p.d === 'string' && PATH_DATA.test(p.d) && typeof p.fill === 'string' && !!normalizeHex(p.fill))
      .map(({ id, d, fill, stroke, line: style, group, gradient, opacity, name, text: words, varied: widths, mask }) => {
        const line = checkLine(style)
        const text = checkText(words)
        const varied = checkVaried(widths)
        const g = gradient === undefined ? null : checkGradient(gradient)
        return {
          id,
          d,
          fill: normalizeHex(fill) as string,
          ...(typeof stroke === 'number' && Number.isFinite(stroke) && stroke > 0 ? { stroke, ...(line ? { line } : {}) } : {}),
          ...(typeof group === 'string' && /^g\d+$/.test(group) ? { group, ...(mask === group ? { mask } : {}) } : {}),
          ...(g ? { gradient: g } : {}),
          ...(validOpacity(opacity) ? { opacity } : {}),
          ...(cleanName(name) ? { name: cleanName(name) } : {}),
          ...(text ? { text } : {}),
          ...(varied ? { varied } : {}),
        }
      })
    const groups = checkGroups(d.groups, paths)
    doc = { width: d.width, height: d.height, paths, ...(groups ? { groups } : {}) }
  }
  const cleanup = checkCleanup(x.cleanup)
  // Path ids only, as the doc uses them.
  const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((i): i is string => typeof i === 'string' && PATH_ID.test(i)))] : [])
  // Only shapes of the saved doc (they're kept with it, as setting one detaches it).
  const inDoc = new Set(doc?.paths.map((p) => p.id) ?? [])
  const hidden = ids(x.hidden).filter((i) => inDoc.has(i))
  const locked = ids(x.locked).filter((i) => inDoc.has(i))
  const sticker = checkSticker(x.sticker)
  return { inks: { recolor, removed }, doc, background, ...(cleanup?.length ? { cleanup } : {}), ...(hidden.length ? { hidden } : {}), ...(locked.length ? { locked } : {}), ...(sticker ? { sticker } : {}) }
}
