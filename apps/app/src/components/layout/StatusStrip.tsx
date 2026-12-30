/** The row under the canvas: what was made, the overlays and zoom, and on a phone the views and Download. */
import { counted, formatBytes } from '../../lib/svg'
import { SHIFT, TOUCH } from '../../lib/keys'
import { IconButton, RulerIcon } from '../IconButton'
import { OverlayToggles } from '../OverlayToggles'
import { ZoomControl } from '../ZoomControl'
import { PhoneDownload } from './PhoneDownload'
import { CompareViews } from './CompareViews'
import { StatusLine } from './StatusLine'
import type { Workspace } from '../../state/useWorkspace'

export function StatusStrip(w: Workspace) {
  const { wide, studio, panelShown, stats, workMode, overlays, setOverlays, zoom, setZoom, fitScale, rulerPref, setRulerPref } = w
  return (
    <div
      className={`${workMode === 'clean' ? 'hidden lg:flex' : 'flex'} flex-wrap items-center justify-between gap-x-3 gap-y-2 border-rule px-4 py-2 lg:border-t lg:h-13 lg:flex-nowrap lg:justify-start lg:gap-x-5 lg:py-0`}
      data-status-strip=""
    >
      {!wide && (
        <div className="flex items-center gap-1.5">
          <CompareViews {...w} />
          <IconButton label="Rulers" hint={TOUCH ? 'Rulers' : `Rulers (${SHIFT} R)`} aria-keyshortcuts="Shift+R" pressed={rulerPref.on} onClick={() => setRulerPref({ ...rulerPref, on: !rulerPref.on })}>
            <RulerIcon />
          </IconButton>
        </div>
      )}
      {/* A wide screen's status strip: what was made, the overlays and zoom, and the links out. Beside the open panel it
            is 588 px wide in a 1024 px window, so the node count waits for 1536 px, the status line is cut short, and the
            links move to the panel's foot (SidePanel). */}
      {wide && (
        <div className="num flex min-w-0 shrink items-baseline gap-x-3 overflow-hidden whitespace-nowrap" aria-live="polite">
          <span data-stat="paths">{stats ? counted(stats.paths, 'path') : '—'}</span>
          <span data-stat="nodes" className="hidden 2xl:inline">{stats ? counted(stats.nodes, 'node') : '—'}</span>
          <span data-stat="size">{stats ? formatBytes(stats.bytes) : '—'}</span>
          <span className="min-w-16 truncate text-ink-faint">
            <StatusLine {...w} />
          </span>
        </div>
      )}
      {/* A phone keeps Download up here, beside the views, and the overlays in the bar below with the stats. */}
      {wide ? workMode !== 'clean' && <OverlayToggles overlays={overlays} onChange={setOverlays} /> : <PhoneDownload {...w} />}
      {workMode !== 'clean' && (
        <span className="hidden sm:contents">
          <ZoomControl zoom={zoom} fit={fitScale} onZoom={setZoom} />
        </span>
      )}
      {wide && !(studio && panelShown) && <AboutLinks className="ml-auto" />}
    </div>
  )
}

/** Docs, Privacy and Source, in new tabs so a trace in progress stays open. */
export function AboutLinks({ className = '' }: { className?: string }) {
  return (
    <nav aria-label="About Inlay" className={`${className} flex shrink-0 items-center gap-4 text-[12px] text-ink-muted`}>
      <a href="/docs/overview/" target="_blank" rel="noopener" className="inline-flex h-6 items-center hover:text-ink">
        Docs
      </a>
      <a href="/privacy/" target="_blank" rel="noopener" className="inline-flex h-6 items-center hover:text-ink">
        Privacy
      </a>
      <a href="https://github.com/mtblck/inlaytrace" target="_blank" rel="noopener" className="inline-flex h-6 items-center hover:text-ink">
        Source
      </a>
    </nav>
  )
}
