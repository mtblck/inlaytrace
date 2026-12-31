/** The top and foot of the step's panel, on a wide screen and a phone: which step this is and what it is for, then the way back and on (ADR 0016). */
import { STEP_LABEL, stepOf, type Step } from '../../lib/steps'
import type { Workspace } from '../../state/useWorkspace'
import { useTips } from '../../state/useTips'
import { cardForUse } from '../../make/cards'

const TITLE: Record<Step | 'edit', [string, string]> = {
  clean: ['Fix the image', 'Crop, straighten or paint out marks before it is traced. Skip this if the image is fine.'],
  trace: ['Pick a look', 'How the image is turned into shapes. Change it and the drawing traces again.'],
  sticker: ['What it’s for', 'Pick what you’re making: it sets up the drawing and what Download saves.'],
  edit: ['Editing shapes', 'Move, reshape and recolor the shapes. Done editing goes back to the step you came from.'],
}

/** An opened SVG's Look: there is nothing to trace unless you ask. */
const SVG_LOOK: [string, string] = ['Your SVG', 'What was kept from the file. Trace it as an image instead to pick a look.']

/** First-run tips (state/useTips), one per step, in place of the guided trace. */
const TIP: Record<Step | 'edit', string> = {
  clean: 'This step is optional: most images can go straight to Look. Use it to crop, straighten or paint out a mark first.',
  trace: 'Each tile is your image traced in that look, and Best guess marks the one picked for you. Download is in the header whenever you’re ready.',
  sticker: 'Each card sets the drawing up for a job and changes what Download saves. Edit shapes, at the top left of the canvas, changes the drawing itself.',
  edit: 'Pick a tool from the tool box beside the canvas, or press its key. Undo takes back any edit.',
}
/** Where a phone's lines and tips differ: its Download is above the panel, and its dock holds Edit and the tools. */
const PHONE_TIP: Partial<Record<Step | 'edit', string>> = {
  trace: 'Each tile is your image traced in that look, and Best guess marks the one picked for you. Download is just above whenever you’re ready.',
  sticker: 'Each card sets the drawing up for a job and changes what Download saves. Edit, at the foot of the screen, changes the drawing itself.',
  edit: 'Pick a tool at the foot of the screen; tap one again for the others it holds. Undo takes back any edit.',
}
const PHONE_LINE: Partial<Record<Step | 'edit', string>> = {
  edit: 'Move, reshape and recolor the shapes. Steps, at the foot of the screen, goes back to the others.',
}

/** What the next step is for, on its button. */
const NEXT: Record<Step, string> = { clean: 'pick a look', trace: 'what it’s for', sticker: '' }

export function StepHead(w: Workspace) {
  const { workMode, steps, homeStep, source, useCase, jobOn, card, wide } = w
  const step = stepOf(workMode, homeStep, steps)
  const at = workMode === 'edit' ? 'edit' : step
  const svgLook = workMode === 'trace' && !!source?.svg
  const [title, wideLine] = svgLook ? SVG_LOOK : TITLE[at]
  const line = (!wide && !svgLook && PHONE_LINE[at]) || wideLine
  // From the open, so the tip doesn't push the tiles down as they arrive.
  const tip = useTips(at, !!source && !svgLook)
  // What a use-case page set up, while the image on screen has it and its card is still the job's.
  const setUp = useCase && jobOn && card.id === cardForUse(useCase.id) ? useCase : null
  return (
    <div className="border-b border-rule px-5 pt-4 pb-3" data-step-head={workMode}>
      <p className="num text-[12px] text-ink-faint">{workMode === 'edit' ? 'Edit shapes' : `Step ${steps.indexOf(step) + 1} of ${steps.length}`}</p>
      <h2 className="mt-0.5 text-[17px] font-semibold text-ink">{title}</h2>
      <p className="mt-1 text-[13px] text-ink-muted">{line}</p>
      {/* Arrived from a use-case page: what it set up, in every step. */}
      {setUp && (
        <p className="mt-2 text-[12.5px] text-ink" data-use={setUp.id}>
          <span aria-hidden="true">✓ </span>
          {setUp.title}.
        </p>
      )}
      {tip.shown && (
        <div className="mt-3 flex items-start gap-3 rounded-md bg-paper-sunk px-3 py-2 text-[12.5px] text-ink" role="note" aria-label="Tip" data-tip={at}>
          <p className="flex-1">{(!wide && PHONE_TIP[at]) || TIP[at]}</p>
          <button type="button" className="-my-1 min-h-6 shrink-0 px-1 font-medium max-lg:-my-3 max-lg:min-h-11 max-lg:px-2 text-accent hover:underline" onClick={tip.close} data-tip-close="">
            Got it
          </button>
        </div>
      )}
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
    <nav aria-label="Step buttons" className="flex h-13 shrink-0 items-center max-lg:h-15 justify-between gap-3 border-t border-rule px-5" data-step-foot="">
      {back ? (
        <button type="button" className="flex h-9 items-center gap-1.5 rounded-md px-1 text-[13.5px] text-ink-muted hover:text-ink max-lg:h-11" onClick={() => chooseMode(back)} data-step-back={back}>
          <span aria-hidden="true">←</span> {STEP_LABEL[back]}
        </button>
      ) : (
        <span />
      )}
      {next && (
        <button type="button" className="btn btn-primary h-9 px-3 text-[13.5px] max-lg:h-11" onClick={() => chooseMode(next)} data-step-next={next}>
          Next: {NEXT[workMode as Step]} <span aria-hidden="true">→</span>
        </button>
      )}
    </nav>
  )
}
