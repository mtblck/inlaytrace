/** The panel: a phone's column under the canvas, and on a wide screen what opens over the canvas from the icon rail. */
import type { CSSProperties } from 'react'
import { counted, formatBytes } from '../../lib/svg'
import { PanelRail, type PanelItem } from '../Studio'
import { RowsProvider } from '../Rows'
import { OverlayToggles } from '../OverlayToggles'
import { PhoneDownload } from './PhoneDownload'
import { FileBlock } from './FileBlock'
import { StatusLine } from './StatusLine'
import { Prompts } from './Prompts'
import { CleanSection } from './CleanSection'
import { TraceSection } from './TraceSection'
import { StickerSection } from './StickerSection'
import { ExportSection } from './ExportSection'
import type { Workspace } from '../../state/useWorkspace'
import { onDemand } from '../onDemand'

const EditSection = onDemand(() => import('./EditSection').then((m) => m.EditSection))

/** The panel's width on a wide screen, where it opens over the canvas. */
export const PANEL_W = 340

export function SidePanel(w: Workspace) {
  const { openRow, aside, cleanable, doc, wide, stats, docked, editTools, cleanTools, studio, panelShown, pickPanel, tool, workMode, openRows, setPanel, phoneView, dockNote, panelDown, overlays, setOverlays, cleanTool, source } = w
  const toolRow = workMode === 'edit' ? editTools.find((t) => t.id === tool) : workMode === 'clean' ? cleanTools.find((t) => t.id === cleanTool) : undefined
  const panelItems: PanelItem[] =
    workMode === 'sticker'
      ? [{ id: 'sticker', label: 'Sticker & cut lines' }]
      : workMode === 'edit'
        ? [
            { id: 'tool', label: `${toolRow?.label ?? 'Tool'} options`, icon: toolRow?.icon },
            { id: 'shapes', label: 'Layers' },
            { id: 'colors', label: 'Colors' },
          ]
        : workMode === 'clean'
          ? [
              { id: 'tool', label: `${toolRow?.label ?? 'Tool'} options`, icon: toolRow?.icon },
              { id: 'rotate', label: 'Rotate and flip' },
              { id: 'levels', label: 'Levels' },
              { id: 'cleaned', label: 'Cleaned image' },
            ]
          : source?.svg
            ? []
            : [
                { id: 'type', label: 'What is it?' },
                { id: 'prepare', label: 'Prepare' },
                { id: 'adjust', label: 'Adjust' },
              ]
  return (
    <aside
      ref={aside}
      className={`flex w-full shrink-0 flex-col border-rule lg:pb-0 ${studio ? 'lg:relative lg:w-12' : 'lg:w-[340px] lg:border-l'} ${docked ? (panelDown ? 'pb-(--dock-h) lg:flex-none lg:overflow-visible' : 'min-h-0 flex-1 overflow-y-auto pb-[calc(var(--dock-h)+24px)] short:flex-none short:overflow-visible lg:flex-none lg:overflow-visible') : ''}`}
      data-panel={docked && panelDown ? (workMode === 'clean' ? 'down' : 'gone') : undefined}
      data-phone-show={docked && workMode === 'trace' && !source?.svg ? phoneView : undefined}
    >
      {studio && <PanelRail items={panelItems} open={openRows[workMode] ?? null} shown={panelShown} onPick={pickPanel} onToggle={() => setPanel({ open: !panelShown })} panelId="studio-panel" />}
      {/* On a wide screen with a trace open, the panel: it opens over the canvas, to the left of the icon rail, and stops above the status strip. A phone's panel is the column itself. */}
      <div
        id="studio-panel"
        hidden={studio && !panelShown}
        className={
          studio ? 'max-lg:contents lg:absolute lg:top-0 lg:right-full lg:bottom-13 lg:z-20 lg:flex lg:w-(--panel-w) lg:flex-col lg:border-b lg:border-l lg:border-rule lg:bg-paper lg:shadow-[-8px_0_24px_rgb(0_0_0/0.18)]' : 'contents'
        }
        style={{ '--panel-w': `${PANEL_W}px` } as CSSProperties}
        data-studio-panel={studio ? (panelShown ? 'open' : 'closed') : undefined}
      >
        {/* A phone's stats bar at the top of the panel, with the overlays (Download is above it, beside the views), or in
              Clean up, which has no views, Download itself. On a wide screen these are in the column's foot. */}
        {docked && !wide && (
          <div className="sticky top-0 z-10 flex min-h-14 items-center gap-3 border-b border-rule bg-paper px-4 py-2" data-export-bar="">
            <span className="num min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap" aria-live="polite">
              {dockNote ?? (stats ? `${stats.paths.toLocaleString()} paths · ${formatBytes(stats.bytes)}` : 'Tracing…')}
            </span>
            {workMode === 'clean' ? <PhoneDownload {...w} /> : <OverlayToggles overlays={overlays} onChange={setOverlays} />}
          </div>
        )}
        {/* A phone has no status strip: a failed re-trace says so here, at the top of the panel. */}
        {docked && !wide && w.status.kind === 'error' && (
          <p role="alert" className="border-b border-rule px-4 py-2 text-[13px] text-accent" data-phone-error="">
            {w.status.message}
          </p>
        )}
        {/* On a phone the whole aside scrolls (docked), so this must not shrink inside it. */}
        <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
          <RowsProvider open={openRows[workMode]} onOpen={(id) => openRow(workMode, id)}>
            {!wide && <FileBlock {...w} />}
            <Prompts {...w} />
            {cleanable && source && <CleanSection {...w} source={source} />}
            {doc && <EditSection {...w} />}
            <TraceSection {...w} />
            {/* The finish and the other ways out, rows like the mode's own; on a phone, the dock's Export view. */}
            {source && doc && (!studio || workMode === 'sticker') && <StickerSection {...w} doc={doc} />}
            {source && !studio && <ExportSection {...w} />}
          </RowsProvider>
        </div>

        {/* Pinned to the foot of the column on desktop, never folded: what was made, and the way out. On a phone the
              stats show in the Export view, and Download is in the bar above the panel. */}
        {source && !studio && (
          <div className="border-t border-rule bg-paper px-5 py-3" data-phone="export" data-rail-foot="">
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
      </div>
      {/* Before a trace opens there is no status strip, so one quiet line ends the sidebar. A phone has these in the header's menu. */}
      {!studio && (
        <nav aria-label="About Inlay" className="hidden items-center justify-end gap-4 border-t border-rule px-5 py-2.5 text-[12px] text-ink-muted lg:flex lg:h-13 lg:py-0">
          <a href="/docs/overview/" target="_blank" rel="noopener" className="hover:text-ink">
            Docs
          </a>
          <a href="/privacy/" target="_blank" rel="noopener" className="hover:text-ink">
            Privacy
          </a>
          <a href="https://github.com/mtblck/inlaytrace" target="_blank" rel="noopener" className="hover:text-ink">
            Source
          </a>
        </nav>
      )}
    </aside>
  )
}
