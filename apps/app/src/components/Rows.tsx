/**
 * The rail's rows: each section of the settings column folds to a one-line
 * header with a summary, and only one row is open at a time, so the column
 * never outgrows the window. App keeps which row is open, for each mode, and
 * opens the tool row when a tool is picked; a Section inside a RowsProvider
 * with a `row` becomes one of these.
 */
import { createContext, useContext, useId, useMemo, useRef, type ReactNode } from 'react'

type Rows = { open: string | null; onOpen: (id: string | null) => void }
const RowsContext = createContext<Rows | null>(null)

export function RowsProvider({ open, onOpen, children }: Rows & { children: ReactNode }) {
  // The same value while the open row stays: a new one each render sent React through the whole panel.
  // onOpen is read through a ref, so the value always calls the latest one (for the mode now showing).
  const latest = useRef(onOpen)
  latest.current = onOpen
  const value = useMemo(() => ({ open, onOpen: (id: string | null) => latest.current(id) }), [open])
  return <RowsContext.Provider value={value}>{children}</RowsContext.Provider>
}

/** Whether a row is open: always, outside a RowsProvider (the guide, a dialog). */
export function useRowOpen(id: string | undefined): boolean {
  const rows = useContext(RowsContext)
  return !rows || !id || rows.open === id
}

const CHEVRON = (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-ink-faint transition-transform group-aria-expanded:rotate-90">
    <path d="M6 3l5 5-5 5" />
  </svg>
)

type RowProps = {
  id: string
  title: ReactNode
  /** One line shown on the closed row: the settings at a glance. */
  summary?: ReactNode
  /** A small action beside the title, shown while open (Reset, Guide me). */
  action?: ReactNode
  /** The row that follows the canvas's tool: marked with a dot. */
  tool?: boolean
  phone?: string
  section?: string
  children: ReactNode
}

/**
 * One row. Its header is the same height open or closed, so the name and the
 * arrow never move when it opens. Closed, its body stays mounted but hidden, so a picker or a half-typed
 * field keeps its state. Outside a RowsProvider it is a plain section, always open.
 */
export function Row({ id, title, summary, action, tool, phone, section, children }: RowProps) {
  const rows = useContext(RowsContext)
  const bodyId = useId()
  const open = !rows || rows.open === id
  return (
    <section className="border-b border-rule" data-phone={phone} data-section={section} data-row={id} data-open={open ? '' : undefined}>
      {rows ? (
        <div className="flex items-center gap-2 px-5">
          <h2 className="min-w-0 flex-1 text-[13px] font-semibold text-ink">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={bodyId}
              onClick={() => rows.onOpen(open ? null : id)}
              className={`group -mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 py-3 text-left hover:bg-paper-sunk`}
            >
              <span className="flex shrink-0 items-center gap-2">
                {tool && <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />}
                {title}
              </span>
              <span className="min-w-0 flex-1 truncate text-right text-[12.5px] font-normal text-ink-faint" data-row-summary="">
                {!open && summary}
              </span>
              {CHEVRON}
            </button>
          </h2>
          {open && action}
        </div>
      ) : (
        <div className="flex items-baseline justify-between px-5 pt-5">
          <h2 className="text-[13px] font-semibold text-ink">{title}</h2>
          {action}
        </div>
      )}
      <div id={bodyId} hidden={!open} className="px-5 pt-1 pb-5">
        {children}
      </div>
    </section>
  )
}
