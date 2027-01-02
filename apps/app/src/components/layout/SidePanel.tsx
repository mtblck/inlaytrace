/** The panel: the step's column beside the canvas on a wide screen, and under it on a phone (ADR 0016). Before a trace opens, the drop box's column. */
import { counted, formatBytes } from '../../lib/svg'
import { RowsProvider } from '../Rows'
import { OverlayToggles } from '../OverlayToggles'
import { PhoneDownload } from './PhoneDownload'
import { FileBlock } from './FileBlock'
import { StatusLine } from './StatusLine'
import { AboutLinks } from './AboutLinks'
import { Prompts } from './Prompts'
import { StepFoot, StepHead } from './StepHead'
import { CleanSection } from './CleanSection'
import { TraceSection } from './TraceSection'
import { ExportSection } from './ExportSection'
import type { Workspace } from '../../state/useWorkspace'
import { onDemand } from '../onDemand'
import { showsMaterial } from '../../make/cards'

const EditSection = onDemand(() => import('./EditSection').then((m) => m.EditSection))
// The sticker controls show only once there is a trace.
const StickerSection = onDemand(() => import('./StickerSection').then((m) => m.StickerSection))
const MakeStep = onDemand(() => import('../make/MakeStep').then((m) => m.MakeStep))

export function SidePanel(w: Workspace) {
  const { openRow, aside, cleanable, doc, wide, stats, docked, studio, workMode, openRows, dockNote, panelDown, overlays, setOverlays, source } = w
  return (
    <aside
      ref={aside}
      className={`flex w-full shrink-0 flex-col border-rule lg:w-[340px] lg:pb-0 ${studio ? 'lg:border-l lg:bg-paper' : 'lg:border-l'} ${docked ? (panelDown ? 'pb-(--dock-h) lg:flex-none lg:overflow-visible' : 'min-h-0 flex-1 overflow-y-auto pb-[calc(var(--dock-h)+24px)] short:flex-none short:overflow-visible lg:flex-none lg:overflow-visible') : ''}`}
      data-panel={docked && panelDown ? (workMode === 'clean' ? 'down' : 'gone') : undefined}
    >
      {/* With a trace open, the step's panel: its title, its rows, then the way back and on. On a wide screen it is a column of its own; a phone's is the column itself. */}
      <div id="studio-panel" className={studio ? 'lg:flex lg:min-h-0 lg:flex-1 lg:flex-col' : 'contents'} data-studio-panel={docked ? workMode : undefined}>
        {studio && <StepHead {...w} />}
        {/* A phone's stats bar at the top of the panel, with the overlays (Download is above it, beside the views), or in
              Clean up, which has no views, Download itself. On a wide screen these are in the column's foot. */}
        {docked && !wide && (
          <div className="sticky top-0 z-10 flex min-h-14 items-center gap-3 border-b border-rule bg-paper px-4 py-2" data-export-bar="">
            <span className="num min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap" aria-live="polite">
              {dockNote ?? (stats ? `${stats.paths.toLocaleString()} paths · ${formatBytes(stats.bytes)}` : 'Tracing…')}
            </span>
            {workMode === 'clean' ? <PhoneDownload {...w} /> : !showsMaterial(w) && <OverlayToggles overlays={overlays} onChange={setOverlays} />}
          </div>
        )}
        {/* A failed re-trace says so here, at the top of the panel: a phone has no status strip, and beside the open
              panel a wide screen's strip has room for only the start of the message. */}
        {docked && w.status.kind === 'error' && (
          <p role="alert" className="border-b border-rule px-4 py-2 text-[13px] text-accent" data-phone-error="">
            {w.status.message}
          </p>
        )}
        {docked && !wide && <StepHead {...w} />}
        {/* Download saves the Make card's file at every step: a failed one says so here. */}
        {docked &&
          [w.exports.copyError, w.exports.fileError, w.exports.layersError, w.jobs.errorFor(w.card.id)].filter(Boolean).map((e) => (
            <p key={e} role="alert" className="border-b border-rule px-5 py-2 text-[13px] text-accent" data-download-error="">
              {e}
            </p>
          ))}
        {/* Always there, so a screen reader hears it start: a large engraving holds the page for a few seconds. */}
        {docked && (
          <p role="status" className="border-b border-rule px-5 py-2 text-[13px] text-ink empty:hidden" data-making="">
            {w.jobs.making === 'engrave' ? 'Making the engraving… a large one can take a few seconds.' : w.jobs.making === 'shading' ? 'Drawing the strokes… a large one can take a few seconds.' : w.jobs.making === 'tumbler' ? 'Making the wrap…' : w.jobs.making === 'print3d' ? 'Making the 3D file… a detailed drawing can take a few seconds.' : ''}
          </p>
        )}
        {/* On a phone the whole aside scrolls (docked), so this must not shrink inside it. */}
        <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <RowsProvider open={openRows[workMode]} onOpen={(id) => openRow(workMode, id)}>
            {!wide && !docked && <FileBlock {...w} />}
            {/* A phone's All images covers the panel, so it has these questions itself (SetGrid.tsx). */}
            {(wide || !w.imageSet.grid) && <Prompts {...w} />}
            {cleanable && source && <CleanSection {...w} source={source} />}
            {doc && <EditSection {...w} />}
            <TraceSection {...w} />
            {/* Make's cards (with the sticker's options in its card); every file type is in the export dialog. */}
            {docked && workMode === 'sticker' && <MakeStep {...w} />}
            {source && doc && !docked && <StickerSection {...w} doc={doc} />}
            {source && !docked && <ExportSection {...w} />}
            {/* A phone's file (its name, Replace, Start over) after the step's own parts, which come first. */}
            {!wide && docked && <FileBlock {...w} />}
          </RowsProvider>
        </div>

        {/* Before a trace opens, pinned to the foot of the column, never folded: what was made, and the way out.
              Once one is open, a wide screen has these under the canvas and a phone above the panel. */}
        {source && !docked && (
          <div className="border-t border-rule bg-paper px-5 py-3" data-rail-foot="">
            <div className="num flex min-h-[1.25em] items-baseline justify-between gap-3" aria-live="polite">
              <span data-stat="paths">{stats ? counted(stats.paths, 'path') : '—'}</span>
              <span data-stat="nodes">{stats ? counted(stats.nodes, 'node') : '—'}</span>
              <span data-stat="size">{stats ? formatBytes(stats.bytes) : '—'}</span>
            </div>
            <p className="num mt-1 min-h-[1.25em] text-ink-faint" aria-live="polite">
              <StatusLine {...w} />
            </p>
          </div>
        )}
        {/* A phone's status line (the trace's time), which a wide screen has under the canvas; an error is at the panel's top. */}
        {docked && !wide && w.status.kind !== 'error' && (
          <p className="num border-t border-rule px-5 py-2 text-[12px] text-ink-faint empty:hidden" aria-live="polite" data-phone-status="">
            <StatusLine {...w} />
          </p>
        )}
        {docked && <StepFoot {...w} />}
      </div>
      {/* Before a trace opens there is no status strip, so one quiet line ends the sidebar. A phone has these in the header's menu. */}
      {!studio && <AboutLinks className="hidden justify-end border-t border-rule px-5 lg:flex lg:h-13" />}
    </aside>
  )
}
