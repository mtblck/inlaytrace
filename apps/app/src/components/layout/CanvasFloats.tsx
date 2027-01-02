/**
 * What floats over the canvas in the studio (ADR 0016): at the top left, Edit
 * shapes over Look and Make, then Undo and Redo in every step but Look (whose
 * settings aren't undone); at the top right the rulers, and Done editing while
 * Edit shapes is on; at the foot the views and a line on the tool in hand.
 */
import { useEffect, useRef } from 'react'
import { ALT, REDO_KEYS, SHIFT, UNDO_KEYS } from '../../lib/keys'
import { CLEAN_HINT, EDIT_HINT, PEN_ON_SHAPE_HINT } from '../../lib/hints'
import { RulerMenu } from '../Studio'
import { IconButton, RedoIcon, UndoIcon } from '../IconButton'
import { CompareViews } from './CompareViews'
import { showsMaterial } from '../../make/cards'
import { EditedDot } from './EditedDot'
import type { Workspace } from '../../state/useWorkspace'

const FLOAT = 'rounded-md border border-rule bg-paper shadow-sm'

export function CanvasFloats(w: Workspace) {
  const { workMode, session, historyStep, chooseMode, doneEditing, detached, tool, cleanTool, viewTool, editView, rulerPref, setRulerPref, guides, setGuides } = w
  const editing = workMode === 'edit'
  const clean = workMode === 'clean'
  // Edit shapes and Done editing take each other's place, so the one pressed hands focus to the other.
  const toggle = useRef<HTMLButtonElement>(null)
  const done = useRef<HTMLButtonElement>(null)
  const handOver = useRef(false)
  useEffect(() => {
    if (!handOver.current) return
    handOver.current = false
    ;(editing ? done : toggle).current?.focus()
  }, [editing])
  const history = (
    <div role="group" aria-label="History" className={`flex h-9 shrink-0 items-center gap-0.5 px-0.5 ${FLOAT}`}>
      <IconButton compact label="Undo" hint={`Undo (${UNDO_KEYS})`} disabled={!session.canUndo} onClick={() => historyStep('undo')}>
        <UndoIcon />
      </IconButton>
      <IconButton compact label="Redo" hint={`Redo (${REDO_KEYS})`} disabled={!session.canRedo} onClick={() => historyStep('redo')}>
        <RedoIcon />
      </IconButton>
    </div>
  )
  const zoomHint = `Click to zoom in, ${ALT}-click to zoom out.`
  const hint = editing
    ? editView === 'zoom'
      ? `${zoomHint} Esc goes back to your tool.`
      : editView === 'move'
        ? 'Drag to move around the drawing. Esc goes back to your tool.'
        : tool === 'pen' && w.selectedIds.length && !w.penNodes
          ? PEN_ON_SHAPE_HINT
          : EDIT_HINT[tool]
    : clean
      ? CLEAN_HINT[cleanTool]
      : viewTool === 'zoom'
        ? zoomHint
        : null
  return (
    <>
      {/* The top left: Edit shapes over Look and Make, then Undo and Redo, in one place for every step that has them. */}
      <div className="absolute top-[calc(var(--ruler)+0.75rem)] left-[calc(var(--ruler)+0.75rem)] z-10 flex items-center gap-2">
        {!editing && !clean && (
          <button
            ref={toggle}
            type="button"
            className={`btn flex h-9 items-center gap-2 px-3 text-[13.5px] font-medium ${FLOAT}`}
            onClick={() => {
              handOver.current = true
              chooseMode('edit')
            }}
            data-edit-toggle=""
          >
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11.5 3.5l3 3L6 15H3v-3z" />
            </svg>
            Edit shapes
            {detached && <EditedDot />}
          </button>
        )}
        {/* Under the Engrave view, Undo and the rulers would act on a trace that isn't showing. */}
        {workMode !== 'trace' && !showsMaterial(w) && history}
      </div>
      {!clean && !showsMaterial(w) && (
        <div className="absolute top-[calc(var(--ruler)+0.75rem)] right-3 z-10 flex items-center gap-2">
          <RulerMenu
            on={rulerPref.on}
            guidesShown={rulerPref.guides}
            guides={guides.length}
            unit={rulerPref.unit}
            keys={`${SHIFT} R`}
            onRulers={(on) => setRulerPref({ ...rulerPref, on })}
            onGuidesShown={(g) => setRulerPref({ ...rulerPref, guides: g })}
            onClear={() => setGuides([])}
            onUnit={(unit) => setRulerPref({ ...rulerPref, unit })}
          />
          {editing && (
            <button
              ref={done}
              type="button"
              className="btn btn-primary h-9 px-3 text-[13.5px]"
              onClick={() => {
                handOver.current = true
                doneEditing()
              }}
              data-edit-done=""
            >
              Done editing
            </button>
          )}
        </div>
      )}
      {/* The foot: the views (not in Image, which has one canvas), and a line on the tool in hand above them. */}
      <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex flex-col items-center gap-2">
        {/* Picked from the keyboard, with no button of their own, so a screen reader hears them from here. */}
        <span role="status" className="sr-only">
          {editing && editView ? `${editView === 'zoom' ? 'Zoom' : 'Hand'}. ${hint}` : ''}
        </span>
        {hint && (
          <p className="max-w-full truncate rounded-md bg-ink/80 px-3 py-1.5 text-[12.5px] text-paper" data-canvas-hint="">
            {hint}
          </p>
        )}
        {!clean && !showsMaterial(w) && (
          <div className="pointer-events-auto rounded-md shadow-sm" data-views="">
            <CompareViews {...w} />
          </div>
        )}
      </div>
    </>
  )
}
