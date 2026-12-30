/** The studio's three steps (ADR 0016): each is a mode underneath, and Edit shapes sits over Look or Make. */
import type { WorkMode } from '../components/Workspace'

/** A step and the mode it opens. */
export type Step = 'clean' | 'trace' | 'sticker'

export const STEP_LABEL: Record<Step, string> = { clean: 'Image', trace: 'Look', sticker: 'Make' }

/** The steps an image has: Image only when it can be cleaned up (an opened SVG can't). */
export const stepsFor = (cleanable: boolean): Step[] => (cleanable ? ['clean', 'trace', 'sticker'] : ['trace', 'sticker'])

/** The step a mode belongs to: Edit shapes sits over the step it was opened from, or Look if that isn't one of these steps. */
export function stepOf(mode: WorkMode, home: Step, steps: Step[]): Step {
  const step = mode === 'edit' ? home : mode
  return steps.includes(step) ? step : 'trace'
}

/** Where Done editing goes: back to the step Edit shapes was opened from; Image has no Edit shapes, so Look. */
export const doneTo = (home: Step, steps: Step[]): Step => (home === 'clean' || !steps.includes(home) ? 'trace' : home)
