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

/** What `scripts/ablate.mjs` sets: passes to leave out (by name, passes.ts), and a clock told how long each one took. */
export type PassHook = { skip: ReadonlySet<string>; took?: (name: string, ms: number, changed: boolean) => void }

let passes: PassHook | null = null

/** Set (or, with null, clear) the passes hook. Like `onStage`, only for measuring: nothing in the package sets it. */
export function onPasses(h: PassHook | null): void {
  passes = h
}

/** The passes hook, if a script set one. */
export const passHook = (): PassHook | null => passes
