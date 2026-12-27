/** The app's page: what fills it is in components/layout/, and what it does in state/. */
import { useEffect } from 'react'
import { ACCEPTED } from './lib/image'
import { PhoneDock } from './components/layout/PhoneDock'
import { Header } from './components/layout/Header'
import { ExportWindow } from './components/layout/ExportWindow'
import { BatchWindow } from './components/layout/BatchWindow'
import { WorkSurface } from './components/layout/WorkSurface'
import { SidePanel } from './components/layout/SidePanel'
import { useKeyboard } from './state/useKeyboard'
import { useWorkspace } from './state/useWorkspace'
import { onDemand } from './components/onDemand'
import { useFocusRescue } from './lib/focusRescue'

const GuideWindow = onDemand(() => import('./components/layout/GuideWindow').then((m) => m.GuideWindow))
const ShortcutsDialog = onDemand(() => import('./components/Shortcuts').then((m) => m.ShortcutsDialog))

export default function App() {
  const w = useWorkspace()
  useKeyboard(w)
  useFocusRescue()
  const { fileInput, pipeline, open, firstTrace, docked, batch, setBatch, guideOpen, shortcutsOpen, shortcutsSeen, setShortcutsOpen, setDragOver, fileBase } = w

  // The empty page scrolls; on a short screen, where the page still scrolls once a trace opens, start it at the top.
  useEffect(() => {
    if (docked && matchMedia('(max-height: 560px) and (width < 64rem)').matches) window.scrollTo(0, 0)
  }, [docked])

  return (
    <div
      className={`flex flex-col ${docked ? 'h-full short:h-auto short:min-h-full' : 'min-h-full lg:h-full'}`}
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].includes('Files')) {
          e.preventDefault()
          setDragOver(true)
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
        // A batch is open (and modal): drops onto it are ignored, not traced behind it.
        if (batch) return
        const files = [...e.dataTransfer.files]
        if (files.length > 1) setBatch(files)
        else if (files[0]) open(files[0])
      }}
    >
      {/* On a phone the page scrolls under it until a trace opens; then the layout fits the screen (on a short screen the page still scrolls: index.css `short`). */}
      <Header {...w} />

      {shortcutsSeen && <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />}
      <ExportWindow {...w} />
      {guideOpen && <GuideWindow {...w} />}
      <BatchWindow {...w} />

      <input
        ref={fileInput}
        type="file"
        accept={ACCEPTED.join(',')}
        multiple
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          if (files.length > 1) setBatch(files)
          else if (files[0]) open(files[0])
          e.target.value = ''
        }}
      />

      <main className="flex min-h-0 flex-1 flex-col lg:flex-row" data-traces={pipeline.traceCount}>
        <WorkSurface {...w} />

        <SidePanel {...w} />
      </main>

      {/* On the page from the start, so a screen reader hears of an image's first trace; the canvas's own status arrives with it. */}
      <p role="status" className="sr-only" data-first-status="">
        {firstTrace && !guideOpen && `${firstTrace} ${fileBase}…`}
      </p>
      {docked && <PhoneDock {...w} />}
    </div>
  )
}
