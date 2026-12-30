import { useState } from 'react'
import { doneTo, stepsFor, type Step } from '../lib/steps'
import type { WorkMode } from '../components/Workspace'

/**
 * The studio's steps (lib/steps.ts) and the one Edit shapes sits over: the
 * last step that wasn't Edit shapes, which Done editing goes back to. A new
 * image starts from Look, so one that opens straight into Edit shapes (an SVG,
 * a restored edit) isn't put over the previous image's step. `image` is the
 * open image's object URL, new with each open: keeping or deleting what lies
 * outside an SVG's artboard reopens it, so that goes back to Look too.
 */
export function useSteps(workMode: WorkMode, cleanable: boolean, image: string | null) {
  const [homeStep, setHomeStep] = useState<Step>('trace')
  const [homeOf, setHomeOf] = useState(image)
  // Both follow during render (React's "adjusting state when a prop changes"), so no frame shows the old step.
  if (image !== homeOf) {
    setHomeOf(image)
    setHomeStep(workMode === 'edit' ? 'trace' : workMode)
  } else if (workMode !== 'edit' && workMode !== homeStep) setHomeStep(workMode)
  const steps = stepsFor(cleanable)
  return { steps, homeStep, doneStep: doneTo(homeStep, steps) }
}
