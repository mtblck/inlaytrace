/**
 * The command line's trace flags, one for each of `trace`'s options: what `--help` lists, what the parser takes and
 * how each becomes its option. A new option without a flag fails test/cli.mjs.
 */
import { presets } from '../dist/index.js'

const PRESETS = Object.keys(presets)
const SHAPES = ['cutout', 'tiled', 'layers']

/** A bad value, whose message is fit to print. */
export class UsageError extends Error {}

const number = (v, flag) => {
  const n = Number(v)
  if (!v.trim() || !Number.isFinite(n) || n < 0) throw new UsageError(`${flag} needs a number, not "${v}"`)
  return n
}
const oneOf = (names, what) => (v) => {
  if (!names.includes(v)) throw new UsageError(what(v))
  return v
}
const color = (v, flag) => {
  const c = v.trim().toLowerCase()
  if (!/^#[0-9a-f]{6}$/.test(c)) throw new UsageError(`${flag} colors are #rrggbb, not "${v.trim()}"`)
  return c
}

/**
 * `option`: the trace option it sets. `value`: what follows the flag in the help, and `read` turns it into the option;
 * a flag without one is on, or off as `--no-…`. `help`: its lines in `--help`.
 */
export const FLAGS = [
  {
    flag: 'preset', short: 'p', value: '<name>', option: 'preset',
    read: oneOf(['auto', ...PRESETS], (v) => `no preset "${v}". Use auto or one of: ${PRESETS.join(', ')}`),
    help: [`auto, ${PRESETS.join(', ')} (default logo).`, 'auto picks poster, illustration, lineart or logo for each image'],
  },
  { flag: 'colors', short: 'c', value: '<n>', option: 'colors', read: number, help: ['at most this many colors'] },
  { flag: 'palette', value: '<list>', option: 'palette', read: (v, flag) => v.split(',').map((c) => color(c, flag)), help: ["your own colors, comma-separated: '#111111,#e63946'"] },
  {
    flag: 'merge', value: '<list>', option: 'merge',
    read: (v, flag) => {
      const into = {}
      for (const pair of v.split(',')) {
        const ends = pair.split('=')
        if (ends.length !== 2) throw new UsageError(`${flag} takes from=into pairs of colors, not "${pair.trim()}"`)
        const [from, to] = ends.map((c) => color(c, flag))
        if (into[from]) throw new UsageError(`${flag} folds ${from} into two colors`)
        into[from] = to
      }
      return into
    },
    help: ["fold traced colors into others: '#e9a13b=#d9542b', comma-separated"],
  },
  { flag: 'speckle', value: '<px>', option: 'speckle', read: number, help: ['merge regions smaller than this square'] },
  { flag: 'tolerance', value: '<px>', option: 'tolerance', read: number, help: ['how far the outline may stray from the pixels'] },
  { flag: 'corner', value: '<deg>', option: 'cornerAngle', read: number, help: ['turns sharper than this stay corners'] },
  { flag: 'smoothing', value: '<px>', option: 'smoothing', read: number, help: ['how much of the pixel staircase is smoothed at once (default 12)'] },
  { flag: 'scale', value: '<n>', option: 'scale', read: number, help: ['how many times the image was enlarged before this (default 1)'] },
  { flag: 'shapes', value: '<mode>', option: 'shapes', read: oneOf(SHAPES, (v) => `--shapes is cutout, tiled or layers, not "${v}"`), help: ['color presets: cutout, tiled (no overlaps) or layers'] },
  { flag: 'exact-shapes', option: 'exactShapes', help: ['draw circles and rectangles exactly'] },
  { flag: 'gradients', option: 'gradients', help: ['color presets: draw soft shading as gradients'] },
  { flag: 'strokes', option: 'strokes', help: ['color presets: draw thin outlines as stroked lines'] },
  { flag: 'close-gaps', option: 'closeGaps', help: ['join lines across small breaks'] },
  { flag: 'deblur', option: 'deblur', help: ['color presets: take the blur out of a soft image first'] },
  { flag: 'smooth-shading', option: 'smoothShading', help: ['color presets: even out noise and painted shading first'] },
  { flag: 'keep-outlines', option: 'keepOutlines', help: ['color presets: keep faint painted outlines'] },
  { flag: 'grayscale', option: 'grayscale', help: ['color presets: grays only, --colors of them'] },
  {
    flag: 'threshold', value: '<0-255>', option: 'threshold',
    read: (v, flag) => (v === 'auto' ? 'auto' : v === 'adaptive' ? null : number(v, flag)),
    help: ['lineart and centerline: ink is darker than this; auto (the', 'default), or adaptive for paper in uneven light'],
  },
  { flag: 'invert', option: 'invert', help: ['lineart and centerline: light ink on a dark background'] },
  { flag: 'lines-only', option: 'linesOnly', help: ['lineart and centerline: only the lines, not dark areas'] },
  { flag: 'stroke-width', value: '<px>', option: 'strokeWidth', read: number, help: ['centerline: the stroke width'] },
  { flag: 'triangles', value: '<n>', option: 'triangles', read: number, help: ['lowpoly: about how many triangles (default 2000)'] },
]

/** The flags for Node's `parseArgs`. */
export const parserOptions = Object.fromEntries(FLAGS.map(({ flag, short, value }) => [flag, { type: value ? 'string' : 'boolean', ...(short ? { short } : {}) }]))

const COLUMN = 26
/** The flags as `--help` lists them. */
export const flagHelp = FLAGS.map(({ flag, short, value, help }) =>
  help.map((line, i) => (i ? '' : `  ${short ? `-${short}, ` : '    '}--${flag}${value ? ` ${value}` : ''}`).padEnd(COLUMN - 1) + ` ${line}`).join('\n'),
).join('\n')

/** Trace options from the parsed flags; the ones not given are left out, so the preset's defaults win. Throws a UsageError. */
export function traceOptions(values) {
  const options = {}
  for (const { flag, option, read } of FLAGS) {
    const v = values[flag]
    if (v !== undefined) options[option] = read ? read(v, `--${flag}`) : v
  }
  return options
}
