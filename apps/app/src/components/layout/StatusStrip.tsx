/** The row under the canvas: what was made, the overlays and zoom, and on a phone the views and Download. */
import { counted, formatBytes } from '../../lib/svg'
import { SHIFT, TOUCH } from '../../lib/keys'
import { IconButton, RulerIcon } from '../IconButton'
import { OverlayToggles } from '../OverlayToggles'
import { ZoomControl } from '../ZoomControl'
import { showsEngraving } from '../../make/cards'
import { PhoneDownload } from './PhoneDownload'
import { CompareViews } from './CompareViews'
import { StatusLine, statusText } from './StatusLine'
import { AboutLinks } from './AboutLinks'
import type { Workspace } from '../../state/useWorkspace'

export function StatusStrip(w: Workspace) {
  const { wide, studio, stats, workMode, overlays, setOverlays, zoom, setZoom, fitScale, rulerPref, setRulerPref } = w
  return (
    <div
      className={`${workMode === 'clean' ? 'hidden lg:flex' : 'flex'} flex-wrap items-center justify-between gap-x-3 gap-y-2 border-rule px-4 py-2 lg:border-t lg:h-13 lg:flex-nowrap lg:justify-start lg:gap-x-5 lg:py-0`}
      data-status-strip=""
    >
      {!wide && !showsEngraving(w) && (
        <div className="flex items-center gap-1.5">
          <CompareViews {...w} />
          <IconButton label="Rulers" hint={TOUCH ? 'Rulers' : `Rulers (${SHIFT} R)`} aria-keyshortcuts="Shift+R" pressed={rulerPref.on} onClick={() => setRulerPref({ ...rulerPref, on: !rulerPref.on })}>
            <RulerIcon />
          </IconButton>
        </div>
      )}
      {/* A wide screen's status strip: what was made, the overlays and zoom. Beside the studio's panel it is 636 px wide
            in a 1024 px window, so the node count waits for 1536 px, the status line is cut short (its title has it whole;
            an error also shows at the top of the panel) and the links out are in the header's More menu. */}
      {wide && (
        <div className="num flex min-w-0 shrink items-baseline gap-x-3 overflow-hidden whitespace-nowrap" aria-live="polite">
          <span data-stat="paths">{stats ? counted(stats.paths, 'path') : '—'}</span>
          <span data-stat="nodes" className={studio ? 'hidden 2xl:inline' : undefined}>{stats ? counted(stats.nodes, 'node') : '—'}</span>
          <span data-stat="size">{stats ? formatBytes(stats.bytes) : '—'}</span>
          <span className="min-w-16 truncate text-ink-faint" title={statusText(w) ?? undefined}>
            <StatusLine {...w} />
          </span>
        </div>
      )}
      {/* A phone keeps Download up here, beside the views, and the overlays in the bar below with the stats. */}
      {/* The Engrave card's view is the photo, not the trace: no overlays or zoom (make/cards.ts). */}
      {wide ? workMode !== 'clean' && !showsEngraving(w) && <OverlayToggles overlays={overlays} onChange={setOverlays} /> : <PhoneDownload {...w} />}
      {workMode !== 'clean' && !showsEngraving(w) && (
        <span className="hidden sm:contents">
          <ZoomControl zoom={zoom} fit={fitScale} onZoom={setZoom} />
        </span>
      )}
      {wide && !studio && <AboutLinks className="ml-auto flex" />}
    </div>
  )
}
