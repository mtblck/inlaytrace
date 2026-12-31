/** The page's header: the wordmark, and on a wide screen with a trace the image's menu, the steps and the way out. */
import { DownloadSplit, FileMenu } from '../Studio'
import { MoreMenu } from './MoreMenu'
import { IconButton, KeyboardIcon, MoonIcon, RedoIcon, SunIcon, UndoIcon } from '../IconButton'
import { Support, SUPPORT_URL } from '../Support'
import { FileBlock } from './FileBlock'
import { StepBar } from './StepBar'
import type { Workspace } from '../../state/useWorkspace'

export function Header(w: Workspace) {
  const {
    session,
    historyStep,
    exports,
    card,
    downloadCleanPng,
    docked,
    studio,
    workMode,
    setExportOpen,
    setShortcutsOpen,
    source,
    fileBase,
    exportable,
    theme,
    toggle,
  } = w
  return (
    <header className="sticky top-0 z-30 shrink-0 lg:static">
      <div className="app-header flex h-14 items-center justify-between border-b border-rule bg-header px-4 lg:px-5">
        <div className={`flex min-w-0 gap-3 ${studio ? 'flex-1 basis-0 items-center' : 'items-baseline'}`}>
          <h1 className="shrink-0 leading-none">
            {/* The landing page and docs live beside the app, at the site root. */}
            <a href="/" className="wordmark rounded-sm hover:text-ink-muted" title="Inlay home">
              {/* The mark from brand/mark-dark.svg; its square turns green in the light theme (brand/mark.svg). */}
              <svg className="logo-mark" viewBox="0 0 128 128" aria-hidden="true">
                <path className="logo-mark-square" d="M0 0H128V56A72 72 0 0 0 56 128H0Z" />
                <path d="M128 56V128H56A72 72 0 0 1 128 56Z" fill="#f2c230" />
              </svg>
              Inlay
            </a>
          </h1>
          {!studio && <p className="hidden text-[13px] text-ink-muted sm:block">Image to SVG, in your browser.</p>}
          {/* The image's menu on a wide screen with a trace open; the steps sit in the middle of the bar. A phone has these in its dock and panel. */}
          {studio && source && (
            <FileMenu name={fileBase}>
              <FileBlock {...w} />
            </FileMenu>
          )}
        </div>
        {studio && source && <StepBar {...w} />}
        <div className={`flex items-center gap-1 text-[13px] ${studio ? 'flex-1 basis-0 justify-end' : ''}`}>
          {/* A phone's undo and redo: on a wide screen they float over the canvas. */}
          {docked && workMode !== 'trace' && (
            <div role="group" aria-label="History" className="flex gap-0.5 lg:hidden">
              <IconButton label="Undo" disabled={!session.canUndo} onClick={() => historyStep('undo')}>
                <UndoIcon />
              </IconButton>
              <IconButton label="Redo" disabled={!session.canRedo} onClick={() => historyStep('redo')}>
                <RedoIcon />
              </IconButton>
            </div>
          )}
          {/* In the studio these two are in the More menu, to leave the steps room. */}
          <span className={studio ? 'hidden' : 'hidden lg:contents'}>
            <IconButton label="Keyboard shortcuts" hint="Keyboard shortcuts (?)" aria-keyshortcuts="?" onClick={() => setShortcutsOpen(true)}>
              <KeyboardIcon />
            </IconButton>
            <IconButton label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'} onClick={toggle}>
              {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
            </IconButton>
          </span>
          <Support />
          <MoreMenu theme={theme} onTheme={toggle} supportUrl={SUPPORT_URL} wide={studio} onShortcuts={() => setShortcutsOpen(true)} />
          {studio &&
            (workMode === 'clean' ? (
              <DownloadSplit label="Download PNG" disabled={false} onDownload={downloadCleanPng} onOptions={() => setExportOpen(true)} data={{ 'data-download-png': '' }} />
            ) : (
              // The Make step's card says what Download saves (make/cards.ts).
              <DownloadSplit label={card.download.label} disabled={card.id === 'engrave' ? !w.engravable : !exportable} onDownload={() => void card.download.run(exports)} onOptions={() => setExportOpen(true)} data={{ 'data-download': card.id }} />
            ))}
        </div>
      </div>
    </header>
  )
}
