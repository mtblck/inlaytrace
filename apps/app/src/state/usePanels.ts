import { useEffect, useRef, useState } from 'react'
import { usePersisted } from '../lib/persisted'
import type { WorkMode } from '../components/Workspace'

/** The parts of Trace's panel a phone shows one at a time (the dock's buttons). */
export type PhoneView = 'image' | 'type' | 'tune' | 'export'

const ROWS_KEY = 'inlay:rail-rows'
/** The row each of Trace's dock views opens on a phone. */
const PHONE_ROW: Record<PhoneView, string> = { image: 'prepare', type: 'type', tune: 'adjust', export: 'export' }

/** The panels round the canvas: the rail's rows, the wide screen's panel, a phone's dock view and tucked panel, and the dialogs. */
export function usePanels(workMode: WorkMode) {
  /** The rail's open row in each mode (components/Rows.tsx), kept in this browser. */
  const [openRows, setOpenRows] = usePersisted<Record<WorkMode, string | null>>(ROWS_KEY, { trace: 'type', clean: 'tool', edit: 'tool', sticker: 'sticker' })
  /** A wide screen's panel, which opens beside the canvas from the icon rail at the right (components/Studio.tsx); kept in this browser. */
  const [panel, setPanel] = usePersisted('inlay:panel', { open: true })
  const [exportOpen, setExportOpen] = useState(false)
  const openRow = (mode: WorkMode, id: string | null) => setOpenRows((r) => (r[mode] === id ? r : { ...r, [mode]: id }))
  /** Which part of Trace's panel a phone shows, picked in the dock. */
  const [phoneView, setPhoneView] = useState<PhoneView>('type')
  /** A line under the canvas on a phone, after a dock button that needs something first. */
  const [dockNote, setDockNote] = useState<string | null>(null)
  const aside = useRef<HTMLElement>(null)
  /** The canvas's column, which a phone's panel grip resizes while it drags. */
  const canvasColumn = useRef<HTMLDivElement>(null)
  /** A phone's options panel is tucked away under the canvas, its grip and the row under it still showing (components/PanelHandle.tsx). */
  const [panelDown, setPanelDown] = useState(false)
  // The note goes after a while, or once there is a selection or another mode (below).
  useEffect(() => {
    if (!dockNote) return
    const t = setTimeout(() => setDockNote(null), 5000)
    return () => clearTimeout(t)
  }, [dockNote])
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  /** Opened once, the shortcuts stay on the page: closing the dialog itself is what gives focus back. */
  const [shortcutsSeen, setShortcutsSeen] = useState(false)
  if (shortcutsOpen && !shortcutsSeen) setShortcutsSeen(true)
  const showPhone = (v: PhoneView) => {
    setPhoneView(v)
    openRow('trace', PHONE_ROW[v])
    setPanelDown(false)
    aside.current?.scrollTo({ top: 0 })
    // On a short screen the page scrolls, not the panel: bring the panel's top back under the header.
    if (aside.current && aside.current.getBoundingClientRect().top < 56) aside.current.scrollIntoView({ block: 'start' })
  }
  /** Scroll the panel on a phone to a part of it, for the dock's Combine and Levels. */
  const reveal = (selector: string) => {
    setPanelDown(false)
    // Open the row that holds it first, so there is something to scroll to.
    const row = aside.current?.querySelector(selector)?.closest<HTMLElement>('[data-row]')?.dataset.row
    if (row) openRow(workMode, row)
    requestAnimationFrame(() => aside.current?.querySelector(selector)?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }

  return { openRows, setOpenRows, openRow, panel, setPanel, exportOpen, setExportOpen, phoneView, showPhone, reveal, dockNote, setDockNote, aside, canvasColumn, panelDown, setPanelDown, shortcutsOpen, setShortcutsOpen, shortcutsSeen }
}
