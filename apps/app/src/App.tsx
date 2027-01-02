/** The app's page: what fills it is in components/layout/, and what it does in state/. */
import { useEffect } from 'react'
import { ACCEPTED } from './lib/image'
import { PhoneDock } from './components/layout/PhoneDock'
import { Header } from './components/layout/Header'
import { ExportWindow } from './components/layout/ExportWindow'
import { WorkSurface } from './components/layout/WorkSurface'
import { SidePanel } from './components/layout/SidePanel'
import { useKeyboard } from './state/useKeyboard'
import { useWorkspace } from './state/useWorkspace'
import { onDemand } from './components/onDemand'
import { useFocusRescue } from './lib/focusRescue'

const ShortcutsDialog = onDemand(() => import('./components/Shortcuts').then((m) => m.ShortcutsDialog))
const ConfirmDialog = onDemand(() => import('./components/layout/ConfirmDialog').then((m) => m.ConfirmDialog))

export default function App() {
  const w = useWorkspace()
  useKeyboard(w)
  useFocusRescue()
  const { fileInput, pipeline, open, firstTrace, docked, imageSet, shortcutsOpen, shortcutsSeen, setShortcutsOpen, setDragOver, fileBase } = w

  const take = (files: File[]) => imageSet.take(files, open)

  // The empty page scrolls; on a short screen, where the page still scrolls once a trace opens, start it at the top.
  useEffect(() => {
    if (docked && matchMedia('(max-height: 560px) and (width < 64rem)').matches) window.scrollTo(0, 0)
  }, [docked])

  // An open popup holds the page, so a file dropped on it waits for its answer, as a paste does.
  const held = () => !!document.querySelector('dialog[open]')

  return (
    <div
      className={`flex flex-col ${docked ? 'h-full short:h-auto short:min-h-full' : 'min-h-full lg:h-full'}`}
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].includes('Files')) {
          e.preventDefault()
          setDragOver(!held())
        }
      }}
      // Off the page (no relatedTarget, or one outside it): a drag out of a child never reaches the root itself.
      onDragLeave={(e) => {
        const to = e.relatedTarget as Node | null
        if (!to || !e.currentTarget.contains(to)) setDragOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        if (!held()) take([...e.dataTransfer.files])
      }}
    >
      {/* On a phone the page scrolls under it until a trace opens; then the layout fits the screen (on a short screen the page still scrolls: index.css `short`). */}
      <Header {...w} />

      {shortcutsSeen && <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />}
      <ExportWindow {...w} />
      {w.pending?.title && <ConfirmDialog pending={w.pending} setPending={w.setPending} />}

      <input
        ref={fileInput}
        type="file"
        accept={ACCEPTED.join(',')}
        multiple
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          take([...(e.target.files ?? [])])
          e.target.value = ''
        }}
      />

      <main className="flex min-h-0 flex-1 flex-col lg:flex-row" data-traces={pipeline.traceCount}>
        <WorkSurface {...w} />

        <SidePanel {...w} />
      </main>

      {/* On the page from the start, so a screen reader hears of an image's first trace; the canvas's own status arrives with it. */}
      <p role="status" className="sr-only" data-first-status="">
        {firstTrace && `${firstTrace} ${fileBase}…`}
      </p>
      {docked && <PhoneDock {...w} />}
    </div>
  )
}
