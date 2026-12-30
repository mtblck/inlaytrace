/** The top and foot of the studio's panel: which step this is and what it is for, then the way back and on (ADR 0016). */
import { STEP_LABEL, stepOf, type Step } from '../../lib/steps'
import type { Workspace } from '../../state/useWorkspace'

const TITLE: Record<Step | 'edit', [string, string]> = {
  clean: ['Fix the image', 'Crop, straighten or paint out marks before it is traced. Skip this if the image is fine.'],
  trace: ['Pick a look', 'How the image is turned into shapes. Change it and the drawing traces again.'],
  sticker: ['What it’s for', 'Add a backing and a cut line for a cutter or print shop, or pick another file type.'],
  edit: ['Editing shapes', 'Move, reshape and recolor the shapes. Done editing goes back to the step you came from.'],
}

/** An opened SVG's Look: there is nothing to trace unless you ask. */
const SVG_LOOK: [string, string] = ['Your SVG', 'What was kept from the file. Trace it as an image instead to pick a look.']

/** What the next step is for, on its button. */
const NEXT: Record<Step, string> = { clean: 'pick a look', trace: 'what it’s for', sticker: '' }

export function StepHead(w: Workspace) {
  const { workMode, steps, homeStep, source } = w
  const step = stepOf(workMode, homeStep, steps)
  const [title, line] = workMode === 'trace' && source?.svg ? SVG_LOOK : TITLE[workMode === 'edit' ? 'edit' : step]
  return (
    <div className="border-b border-rule px-5 pt-4 pb-3" data-step-head={workMode}>
      <p className="num text-[12px] text-ink-faint">{workMode === 'edit' ? 'Edit shapes' : `Step ${steps.indexOf(step) + 1} of ${steps.length}`}</p>
      <h2 className="mt-0.5 text-[17px] font-semibold text-ink">{title}</h2>
      <p className="mt-1 text-[13px] text-ink-muted">{line}</p>
    </div>
  )
}

export function StepFoot(w: Workspace) {
  const { workMode, steps, chooseMode } = w
  if (workMode === 'edit') return null
  const at = steps.indexOf(workMode)
  const back = steps[at - 1]
  const next = steps[at + 1]
  return (
    <nav aria-label="Step buttons" className="flex h-13 shrink-0 items-center justify-between gap-3 border-t border-rule px-5" data-step-foot="">
      {back ? (
        <button type="button" className="flex h-9 items-center gap-1.5 rounded-md px-1 text-[13.5px] text-ink-muted hover:text-ink" onClick={() => chooseMode(back)} data-step-back={back}>
          <span aria-hidden="true">←</span> {STEP_LABEL[back]}
        </button>
      ) : (
        <span />
      )}
      {next && (
        <button type="button" className="btn btn-primary h-9 px-3 text-[13.5px]" onClick={() => chooseMode(next)} data-step-next={next}>
          Next: {NEXT[workMode as Step]} <span aria-hidden="true">→</span>
        </button>
      )}
    </nav>
  )
}
