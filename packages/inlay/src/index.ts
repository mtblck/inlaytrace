/**
 * Inlay: a raster-to-vector tracer whose shapes share their edges exactly,
 * like inlaid wood. Every boundary between two colors is traced and fitted
 * once and used by both neighbors, so shapes never gap. Two shapes either
 * meet along one shared edge or one is painted on the other, which runs on
 * whole under it.
 *
 * Pure TypeScript, no DOM: runs in browsers, workers and Node.
 *
 * This entry is the stable API, covered by semver. The building blocks the
 * app also uses (image filters, curve fitting, path data, symmetry) are in
 * `inlaytrace/experimental`, which may change in a minor release.
 */
export { trace, traceAsync, traceInlay, presets, clearCaches, type TraceOptions, type TraceAsyncOptions, type AbortSignalLike, type ImageLike, type ShapeMode, type PresetName, type PresetDefaults } from './presets'
export { toSvg, type InlayPath, type InlayResult, type TraceStage, type TraceStep } from './inlay'
export type { Gradient, GradientStop, GradientTransform } from './gradient'
export { peakPalette, exactPalette, quantizePalette, oklab, type Rgb } from './palette'
export { centerline, type CenterlineOptions, type CenterlineResult } from './centerline'
export { sticker, stickerSvg, type StickerOptions, type StickerResult, type StickerShape } from './sticker'
export { guessPreset } from './guess'
export { traceWarnings, type TraceWarning, type TraceWarningCode } from './warnings'
