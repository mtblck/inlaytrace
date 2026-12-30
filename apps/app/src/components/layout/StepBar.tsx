/**
 * The header's three steps on a wide screen (ADR 0016): Image, Look, Make. Each
 * is a mode underneath (Clean up, Trace, Sticker & Cut); Edit shapes is a
 * toggle over Look or Make, so it lights the step it was opened from.
 */
import { PRESETS } from '../../engine/presets'
import type { WorkMode } from '../Workspace'
import type { Workspace } from '../../state/useWorkspace'

/** A step and the mode it opens. */
export type Step = 'clean' | 'trace' | 'sticker'

export const STEP_LABEL: Record<Step, string> = { clean: 'Image', trace: 'Look', sticker: 'Make' }

/** The step a mode belongs to: Edit shapes sits over the step it was opened from. */
export const stepOf = (mode: WorkMode, home: Step): Step => (mode === 'edit' ? home : mode)

/** The line under each step's name: what it holds now. */
function stepNote(step: Step, w: Workspace): string {
  if (step === 'clean') return w.cleanup.length ? `${w.cleanup.length} ${w.cleanup.length === 1 ? 'change' : 'changes'}` : 'As it came'
  if (step === 'trace') return w.source?.svg ? 'Your SVG' : PRESETS.find((x) => x.id === w.settings.preset)?.label ?? w.settings.preset
  return w.stickerSettings ? 'Sticker' : 'What it’s for'
}

export function StepBar(w: Workspace) {
  const { steps, workMode, homeStep, chooseMode } = w
  const current = stepOf(workMode, homeStep)
  return (
    <nav aria-label="Steps" className="flex shrink-0 items-center gap-0.5 rounded-lg bg-paper-sunk p-1" data-step-bar={workMode} data-steps={steps.join(' ')}>
      <ol className="flex items-center gap-0.5">
        {steps.map((s, i) => {
          const on = s === current
          const done = steps.indexOf(current) > i
          return (
            <li key={s}>
              <button
                type="button"
                aria-current={on ? 'step' : undefined}
                onClick={() => chooseMode(s)}
                className={`flex h-10 items-center gap-2 rounded-md pr-3 pl-2 text-left ${on ? 'bg-paper shadow-sm' : 'hover:bg-paper'}`}
                data-step={s}
              >
                <span
                  aria-hidden="true"
                  className={`grid size-6 shrink-0 place-items-center rounded-full text-[12px] font-semibold ${on ? 'bg-mark text-mark-ink' : done ? 'bg-accent text-paper' : 'border border-rule text-ink-muted'}`}
                >
                  {done ? (
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 8.5l3.5 3.5L13 4.5" />
                    </svg>
                  ) : (
                    i + 1
                  )}
                </span>
                <span className="flex flex-col leading-tight">
                  <span className={`text-[13.5px] font-medium ${on ? 'text-ink' : 'text-ink-muted'}`}>{STEP_LABEL[s]}</span>
                  <span className="hidden max-w-[140px] truncate text-[12px] text-ink-muted xl:block" data-step-note="">
                    {stepNote(s, w)}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
