/**
 * The one SVGO configuration, for the export, the numbers shown and the
 * target-size search, so all three agree. Groups (#41) are kept: their ids
 * aren't referenced, so SVGO's defaults would drop the ids and then the
 * groups themselves.
 *
 * mergePaths is off: it joins neighbors in paint order that share a fill into
 * one <path>, so a shape and another of its color far across the drawing
 * (a pocket and a patch by the knee) became one shape in any editor the SVG
 * was opened in, Inlay's included. Keeping them apart costs about 1.5% (the
 * beach skater: 125.5 KB merged, 127.4 KB not).
 *
 * Attributes at their default value are kept (removeUnknownsAndDefaults'
 * defaultAttrs off): without it stroke-width="1" was dropped, and cutting
 * software that doesn't apply SVG's default width (Leonardo for Siser) drew
 * those lines as outlines.
 */
import type { Config } from 'svgo/browser'

export const SVGO: Config = {
  multipass: true,
  floatPrecision: 2,
  plugins: [{ name: 'preset-default', params: { overrides: { cleanupIds: false, mergePaths: false, removeUnknownsAndDefaults: { defaultAttrs: false } } } }],
}
