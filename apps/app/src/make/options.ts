/**
 * The Engrave, Tumbler wrap and Laser cut cards' options and their defaults, apart from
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
