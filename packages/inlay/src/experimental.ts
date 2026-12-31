/**
 * `inlaytrace/experimental`: the building blocks under the tracer, which the
 * app uses too: image filters, curve fitting, path data, symmetry, the
 * background shapes of a trace, and the checks under `guessPreset`. Unlike
 * the main entry, these may change in a minor release; pin the version if you
 * depend on them.
 */
export { boostLines, smoothShading } from './smooth'
export { noiseLevel } from './noise'
export { shadeLevel } from './shade'
export { deblur, edgeBlur } from './deblur'
export { fitChain, isFlat, pointAt, type Cubic, type FitOptions } from './fit'
export { parsePath, serializePath, mapPoints, type Pt, type PathNode, type Subpath } from './path'
export { detectSymmetry, detectSymmetryAsync, type Symmetry, type MirrorSymmetry, type RotationalSymmetry, type SymmetryOptions } from './symmetry'
export { backgroundsOf, type BackgroundShape } from './background'
export { inColor, isPhotograph, looksInky, looksLikePhoto } from './guess'
export { engraveGray, dither, bitmapToRgba, halftone, type GrayOptions, type DitherMethod, type DitherOptions, type Bitmap, type HalftoneShape, type HalftoneOptions } from './engrave'
export { tumblerWrap, type Tumbler, type Wrap } from './tumbler'
export { MATERIALS, materialTexture, type Material, type MaterialName } from './materials'
export { plot, MAX_LINE_POINTS, type PlotStyle, type PlotOptions } from './plotter'
export { lowPoly, type LowPolyOptions } from './lowpoly'
