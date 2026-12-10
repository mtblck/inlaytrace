/**
 * Inlay: a raster-to-vector tracer whose shapes share their edges exactly,
 * like inlaid wood. Every boundary between two colors is traced and fitted
 * once and used by both neighbors, so shapes never gap. Two shapes either
 * meet along one shared edge or one is painted on the other, which runs on
 * whole under it.
 *
 * Pure TypeScript, no DOM: runs in browsers, workers and Node.
 */
export { trace, traceAsync, traceInlay, presets, clearCaches, type TraceOptions, type TraceAsyncOptions, type AbortSignalLike, type ImageLike, type ShapeMode, type PresetName, type PresetDefaults } from './presets'
export { toSvg, type InlayOptions, type InlayPath, type InlayResult, type TraceStage, type TraceStep } from './inlay'
export type { Gradient, GradientStop, GradientTransform } from './gradient'
export { peakPalette, exactPalette, quantizePalette, oklab, type Rgb } from './palette'
export { boostLines, smoothShading } from './smooth'
export { noiseLevel } from './noise'
export { shadeLevel } from './shade'
export { deblur, edgeBlur } from './deblur'
export { centerline, traceCenterline, centerlineToSvg, type CenterlineOptions, type CenterlineResult } from './centerline'
export { detectSymmetry, detectSymmetryAsync, type Symmetry, type MirrorSymmetry, type RotationalSymmetry, type SymmetryOptions } from './symmetry'
export { fitChain, isFlat, pointAt, type Cubic, type FitOptions } from './fit'
export { parsePath, serializePath, mapPoints, type Pt, type PathNode, type Subpath } from './path'
export { sticker, stickerSvg, type StickerOptions, type StickerResult, type StickerShape } from './sticker'
export { backgroundsOf, type BackgroundShape } from './background'
