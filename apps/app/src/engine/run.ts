/**
 * One trace, from options to SVG markup: the worker calls this, and so do the
 * tests, so the two can't drift apart. Every preset is Inlay's own
 * (packages/inlay/src/presets.ts): its palette, its steps before tracing and
 * its defaults live in the package since #162.
 */
import { toSvg, trace, traceAsync, type AbortSignalLike, type InlayResult } from 'inlaytrace'
import type { TraceOptions } from './presets'

export function runTrace(pixels: Uint8Array, width: number, height: number, o: TraceOptions): string {
  return runTraceFull(pixels, width, height, o).svg
}

/**
 * `runTrace`, with whether the image's noise was smoothed away first (asked for, or because the package found it noisy),
 * and whether Logo or Poster drew gradients unasked because the package found soft shading.
 */
export function runTraceFull(pixels: Uint8Array, width: number, height: number, o: TraceOptions): { svg: string; smoothed: boolean; shaded: boolean } {
  return traced(trace({ data: pixels, width, height }, o))
}

/** `runTraceFull` as the worker runs it: pausing, so a newer request can stop it with `signal`. Same answer. */
export async function runTraceAsync(pixels: Uint8Array, width: number, height: number, o: TraceOptions, signal?: AbortSignalLike): Promise<{ svg: string; smoothed: boolean; shaded: boolean }> {
  return traced(await traceAsync({ data: pixels, width, height }, { ...o, signal }))
}

const traced = (result: InlayResult) => ({ svg: toSvg(result), smoothed: !!result.smoothed, shaded: !!result.shaded })
