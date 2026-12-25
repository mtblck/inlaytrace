/** The page's header: the wordmark, the studio's menus on a wide screen with a trace and the way out. */
import { REDO_KEYS, SHIFT, UNDO_KEYS } from '../../lib/keys'
import { MODE_LABEL } from '../Workspace'
import { DownloadSplit, FileMenu, PickMenu, RulerMenu } from '../Studio'
import { MoreMenu } from '../Dock'
import { IconButton, KeyboardIcon, MoonIcon, RedoIcon, SunIcon, UndoIcon } from '../IconButton'
import { Support, SUPPORT_URL } from '../Support'
import { COMPARE_HINT, MODE_HINT, VIEWS } from '../../lib/hints'
import { FileBlock } from './FileBlock'
import { ContextBar } from './ContextBar'
import { EditedDot } from './EditedDot'
import type { Workspace } from '../../state/useWorkspace'

export function Header(w: Workspace) {
  const {
    viewChosen,
    session,
    historyStep,
    detached,
    chooseMode,
    exports,
    downloadCleanPng,
    docked,
    studio,
    modes,
    workMode,
    setExportOpen,
    setShortcutsOpen,
    mode,
    setMode,
    rulerPref,
    setRulerPref,
    guides,
    setGuides,
    source,
    fileBase,
    trace,
    stickerBusy,
    theme,
    toggle,
  } = w
  return (
    <header className="sticky top-0 z-30 shrink-0 lg:static">
      <div className="app-header flex h-14 items-center justify-between border-b border-rule bg-header px-4 lg:px-5">
        <div className={`flex min-w-0 gap-3 ${studio ? 'items-center' : 'items-baseline'}`}>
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
          {/* The studio's bar, on a wide screen with a trace open: the image, the mode and the view as dropdowns, then Undo and Redo. A phone has these in its dock and panel. */}
          {studio && source && (
            <div className="flex min-w-0 items-center gap-2" data-workspace={workMode}>
              <FileMenu name={fileBase}>
                <FileBlock {...w} />
              </FileMenu>
              <span aria-hidden="true" className="h-5 w-px shrink-0 bg-rule" />
              <PickMenu
                name="Mode"
                value={workMode}
                data={modes.join(' ')}
                onPick={chooseMode}
                mark={detached && workMode !== 'edit' ? <EditedDot /> : undefined}
                items={modes.map((m) => ({ id: m, label: MODE_LABEL[m], hint: MODE_HINT[m], mark: m === 'edit' && detached ? <EditedDot /> : undefined }))}
              />
              {workMode !== 'clean' && (
                <PickMenu
                  name="View"
                  value={mode}
                  onPick={(v) => {
                    viewChosen.current = true
                    setMode(v)
                  }}
                  items={VIEWS.map(([id, label]) => ({ id, label, hint: COMPARE_HINT[id] }))}
                />
              )}
              {workMode !== 'clean' && (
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
              )}
              {workMode !== 'trace' && (
                <div role="group" aria-label="History" className="flex shrink-0 gap-0.5">
                  <IconButton label="Undo" hint={`Undo (${UNDO_KEYS})`} disabled={!session.canUndo} onClick={() => historyStep('undo')}>
                    <UndoIcon />
                  </IconButton>
                  <IconButton label="Redo" hint={`Redo (${REDO_KEYS})`} disabled={!session.canRedo} onClick={() => historyStep('redo')}>
                    <RedoIcon />
                  </IconButton>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 text-[13px]">
          {/* A phone's undo and redo: on a wide screen they are in the mode bar above the canvas. */}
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
          <span className="hidden lg:contents">
            <IconButton label="Keyboard shortcuts" hint="Keyboard shortcuts (?)" aria-keyshortcuts="?" onClick={() => setShortcutsOpen(true)}>
              <KeyboardIcon />
            </IconButton>
            <IconButton label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'} onClick={toggle}>
              {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
            </IconButton>
          </span>
          <Support />
          <MoreMenu theme={theme} onTheme={toggle} supportUrl={SUPPORT_URL} />
          {studio &&
            (workMode === 'clean' ? (
              <DownloadSplit label="Download PNG" disabled={false} onDownload={downloadCleanPng} onOptions={() => setExportOpen(true)} data={{ 'data-download-png': '' }} />
            ) : (
              <DownloadSplit label="Download SVG" disabled={!trace || stickerBusy} onDownload={exports.svg} onOptions={() => setExportOpen(true)} />
            ))}
        </div>
      </div>
      {/* The context bar belongs to the banner: the tool in hand and its options, on a wide screen with a trace open. */}
      {studio && <ContextBar {...w} />}
    </header>
  )
}
