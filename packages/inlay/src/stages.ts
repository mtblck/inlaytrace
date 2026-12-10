/**
 * An internal hook for measuring a trace stage by stage (`npm run score:detail`
 * follows each small feature through it to see where it is lost). Not part of
 * the package's API (index.ts doesn't export it), and it does nothing unless a
 * script sets it: no change to any output.
 *
 * Called with the stage's name, then either the pixels the trace works from
 * (`smoothed`, RGBA, no colors) or the label of each pixel and the color of
 * each label (every stage after `label`).
 */
export type StageHook = (stage: string, data: ArrayLike<number>, colors: string[] | null) => void

let hook: StageHook | null = null

/** Set (or, with null, clear) the hook. */
export function onStage(fn: StageHook | null): void {
  hook = fn
}

/** Report a stage to the hook, if there is one. */
export function stage(name: string, data: ArrayLike<number>, colors: string[] | null): void {
  hook?.(name, data, colors)
}
