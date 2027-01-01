/** The canvas's column: the drop zone, the first trace on its way, then the canvas with its status strip. On a phone with a trace, a fixed share of the screen (more with a set's strip), the panel scrolling under it; before one, the drop zone. */
import { PanelHandle } from '../PanelHandle'
import { FirstTrace } from '../Tracing'
import type { TraceStage } from 'inlaytrace'

/** The tracer's steps in order, for a first trace's "3 of 6" (removing blur, when it runs, comes before them). */
const STEPS: TraceStage[] = ['palette', 'label', 'clean', 'regions', 'fit', 'shapes']
const traceStep = (stage: TraceStage | null, busy: string) => (busy === 'Tracing' && stage && STEPS.includes(stage) ? { n: STEPS.indexOf(stage) + 1, of: STEPS.length } : null)
import { Empty } from '../Empty'
import { ModeRail } from './ModeRail'
import { StatusStrip } from './StatusStrip'
import { PrepNotice } from './PrepNotice'
import { SymmetryNotice } from './SymmetryNotice'
import { DetailNotice } from './DetailNotice'
import { Stage } from './Stage'
import type { Workspace } from '../../state/useWorkspace'
import { useEffect, useRef } from 'react'
import { onDemand } from '../onDemand'
import { rescueFocus } from '../../lib/focus'

const SetStrip = onDemand(() => import('./SetStrip').then((m) => m.SetStrip))
const SetGrid = onDemand(() => import('./SetGrid').then((m) => m.SetGrid))

export function WorkSurface(w: Workspace) {
  const { aside, canvasColumn, fileInput, session, openSample, wide, traceLine, firstTrace, docked, editEntry, workMode, panelDown, setPanelDown, dragOver, source, trace, status, prep } = w
  // A sample card or the drop zone's button had focus and is gone: the drawing takes it, not the page.
  const stage = useRef<HTMLDivElement>(null)
  const showing = !!(source && trace)
  const grid = w.imageSet.active && w.imageSet.grid && <SetGrid {...w} />
  useEffect(() => {
    if (showing) rescueFocus(stage.current)
  }, [showing])
  return (
    <div ref={canvasColumn} className={`relative flex min-w-0 flex-col lg:min-h-0 lg:flex-1 ${docked ? (panelDown ? 'min-h-0 flex-1' : `${w.imageSet.active ? 'h-[calc(46svh+60px)]' : 'h-[46svh]'} min-h-[260px] shrink-0 short:h-[calc(100svh-var(--dock-h)-56px)] short:min-h-[220px] lg:h-auto lg:min-h-0`) : 'min-h-[52vh] flex-1'}`}>
      {source && trace ? (
        <>
          {/* All images takes the canvas's place; the canvas stays as it is underneath, hidden. */}
          {wide && grid}
          <div ref={stage} tabIndex={-1} role="region" aria-label="Drawing" data-stage-region="" className={`min-h-0 flex-1 flex-col outline-none lg:flex-row ${w.imageSet.active && w.imageSet.grid ? 'hidden' : 'flex'}`}>
            {/* Docked down the left edge in every mode, so the canvas keeps its place when the mode changes. */}
            {wide && <ModeRail {...w} />}
            <Stage {...w} source={source} />
          </div>
          {w.imageSet.active && <SetStrip {...w} />}
          {/* One row, the same height as the sidebar's footer beside it (lg): the overlays and zoom on the left (a wide screen has
                  Split, Difference and Vector above, beside the modes). The hint shows where there's room for it, at the right
                  (each view's button carries it as a tooltip too), and shortens rather than wrapping. */}
          {/* A phone's panel starts here, under the canvas: its grip, then this row. */}
          {/* A file that didn't open over the work on screen: said here, since the drop zone that shows errors is hidden. */}
          {session.error && (
            <div role="alert" className="flex items-start gap-3 border-t border-rule bg-paper-sunk px-4 py-2 text-[13px] text-accent">
              <span className="min-w-0 flex-1">{session.error}</span>
              <button
                type="button"
                className="shrink-0 text-ink-muted underline hover:text-ink"
                onClick={() => {
                  session.setError(null)
                  stage.current?.focus({ preventScroll: true })
                }}
              >
                Dismiss
              </button>
            </div>
          )}
          <PrepNotice prep={prep} takeSharper={w.takeSharper} />
          <DetailNotice detail={w.pipeline.detail} />
          <SymmetryNotice symmetric={w.pipeline.symmetric} />
          <PanelHandle down={panelDown} onDown={setPanelDown} column={canvasColumn} aside={aside} keepBar={workMode === 'clean'} />
          <StatusStrip {...w} />
        </>
      ) : source && firstTrace ? (
        <FirstTrace imageUrl={source.url} width={source.originalWidth} height={source.originalHeight} busy={firstTrace} line={traceLine} error={prep.errorBlocks ? prep.error : null} step={traceStep(w.pipeline.stage, firstTrace)} onCancel={w.closeImage} />
      ) : (
        <Empty editFirst={editEntry} error={session.error ?? (status.kind === 'error' ? status.message : null)} onChoose={() => fileInput.current?.click()} onSample={openSample} />
      )}
      {/* A phone's covers the screen, so it stays open while the next image traces after the one on screen is taken out. */}
      {!wide && grid}
      {dragOver && <div className="pointer-events-none absolute inset-3 grid place-items-center rounded-lg border-2 border-dashed border-accent bg-paper/80 text-[15px] font-medium text-accent">Drop to trace</div>}
    </div>
  )
}
