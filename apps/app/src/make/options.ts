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
