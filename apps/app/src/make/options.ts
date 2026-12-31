/**
 * The Engrave, Tumbler wrap, Laser cut and 3D print cards' options and their defaults, apart from
 * the code that makes their files (engrave.ts, tumbler.ts), which loads with
 * the Make step or at a download: the workspace holds these from the start.
 */
import type { DitherMethod, MaterialName } from 'inlaytrace/experimental'

export type EngraveStyle = DitherMethod | 'dots' | 'lines'

export type EngraveOptions = {
  style: EngraveStyle
  /** For the preview, and the default for `invert`. */
  material: MaterialName
  brightness: number
  contrast: number
  /** Burn the light parts: for slate, black anodized aluminum and dark acrylic, where the burn is the light mark. */
  invert: boolean
  /** The engraving's width in mm; its height follows the photo. */
  width: number
  /** Dots per inch, for the dithered styles. */
  dpi: number
  /** The halftone grid's spacing in mm. */
  cell: number
}

export const ENGRAVE_DEFAULTS: EngraveOptions = { style: 'floyd-steinberg', material: 'birch', brightness: 0, contrast: 0.2, invert: false, width: 100, dpi: 254, cell: 1 }

export type WrapUnit = 'mm' | 'in'

export type WrapOptions = {
  unit: WrapUnit
  /** Outside diameter at the top of the printable band. */
  top: number
  /** Outside diameter at its bottom; the same as `top` for a straight cup. */
  bottom: number
  /** The band's height, measured straight up the cup. */
  height: number
  /** How tall the art is on the cup. */
  art: number
  /** Leave out the drawing's background shape, so only the art prints or cuts. */
  noBackground: boolean
}

export const WRAP_DEFAULTS: WrapOptions = { unit: 'mm', top: 90, bottom: 72, height: 120, art: 80, noBackground: true }

/** The Laser cut card's preview: the cut drawn on a material in place of the trace, or off (the outlines over the trace). */
export type CutPreview = MaterialName | 'off'

export type ShadeStyle = 'hatch' | 'spiral' | 'line'

/** The Plotter shading card's options (make/shade.ts): the photo drawn in pen strokes. */
export type ShadeOptions = {
  style: ShadeStyle
  brightness: number
  contrast: number
  /** The drawing's width in mm; its height follows the photo. */
  width: number
  /** The gap between lines or turns, in mm (about between points for one line). */
  spacing: number
  /** The pen's width in mm, for the file's stroke and the preview. */
  pen: number
}

export const SHADE_DEFAULTS: ShadeOptions = { style: 'hatch', brightness: 0, contrast: 0.2, width: 150, spacing: 1.2, pen: 0.35 }

/** The Laser cut card's cut options, in mm: the beam's kerf (0 cuts each shared edge once) and the thinnest part to allow before warning (0: no check). */
export type CutSettings = { kerf: number; thin: number }

/** No kerf: a file for pieces cut from one sheet, as before. 0.5 mm is about the least a vinyl blade weeds or thin wood holds. */
export const CUT_DEFAULTS: CutSettings = { kerf: 0, thin: 0.5 }
/** The widest kerf taken, in mm: the offset holds for distances well under a curve's radius. */
export const MOST_KERF = 2
/** At most this many thin parts are counted (make/thinParts.ts): past it the drawing as a whole is too fine. */
export const MOST_SPOTS = 200

/** The Stencil card's options: what is cut out of the sheet, and in mm the bridges' width and the sheet's margin round the drawing. */
export type StencilOptions = { cut: 'dark' | 'light'; bridge: number; margin: number }

export const STENCIL_DEFAULTS: StencilOptions = { cut: 'dark', bridge: 1.5, margin: 10 }

/** No traced shape overlaps another: Tiled, a photo cut out (its shapes tile), or one ink. `traced` is false for an opened SVG or a drawing with a geometric edit, whose shapes may stack. */
export const tracesTiled = (traced: boolean, s: { preset: string; shapes: string }) =>
  traced && (s.shapes === 'tiled' || (s.preset === 'photo' && s.shapes === 'cutout') || s.preset === 'lineart' || s.preset === 'centerline')

/** What the 3D print card makes: a layered relief, a cookie cutter, or a keychain with a ring to hang it by. */
export type PrintKind = 'relief' | 'cutter' | 'keychain'
export type PrintFormat = '3mf' | 'stl'

export type PrintOptions = {
  kind: PrintKind
  format: PrintFormat
  /** The art's width in mm; its depth follows the drawing. */
  width: number
  /** The plate under a relief or a keychain's art, in mm. */
  base: number
  /** How far the tallest color stands above the plate, in mm. */
  raise: number
  /** A cookie cutter's height, in mm. */
  height: number
  /** Which colors stand tallest. */
  tallest: 'dark' | 'light'
  /** A relief leaves out the drawing's background (a cutter and a keychain always do). */
  noBackground: boolean
}

/** Each kind's own sizes, laid in when it is picked. */
export const PRINT_KINDS: Record<PrintKind, Pick<PrintOptions, 'width' | 'base' | 'raise'>> = {
  relief: { width: 100, base: 2, raise: 3 },
  cutter: { width: 80, base: 2, raise: 3 },
  keychain: { width: 50, base: 3, raise: 1.2 },
}

export const PRINT_DEFAULTS: PrintOptions = { kind: 'relief', format: '3mf', ...PRINT_KINDS.relief, height: 12, tallest: 'dark', noBackground: false }
