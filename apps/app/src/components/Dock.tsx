/**
 * The phone's dock (below lg): a bar along the foot of the screen. In Look and
 * Make it holds the steps themselves (Image, Look, Make, Edit and the export
 * dialog); in Image (Clean up) and Edit shapes, two tools either side and the
 * Steps button at its centre, which opens the step picker (Edit: Select, Nodes,
 * Combine, Draw; Clean up: Crop, Brush, Erase, Levels). On a wide screen the
 * header's step bar and the studio's panel do this instead (ADR 0016).
 *
 * A slot may hold a few tools: tapping it picks its tool, and tapping it again
 * while it is picked lists the others just above it.
 */
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import type { WorkMode } from './Workspace'

/** Arrow keys, Home and End move focus between a menu's enabled items (the menu pattern's roving focus). */
export function menuKeys(e: ReactKeyboardEvent<HTMLElement>) {
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
  if (step === undefined && e.key !== 'Home' && e.key !== 'End') return
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')]
  if (!items.length) return
  e.preventDefault()
  const at = items.indexOf(document.activeElement as HTMLElement)
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : (at + step! + items.length) % items.length
  items[next].focus({ preventScroll: true })
}

/** One tool or view in a slot's list. */
export type DockItem = {
  id: string
  label: string
  icon: ReactNode
  disabled?: string
  /** A choice to make straight after picking this tool (Shape's shapes, Mirror's axes): the list swaps to it, and picking from it closes the list. */
  then?: DockChoice
}
/** The follow-up choice of a tool in a slot's list. */
export type DockChoice = { label: string; items: DockItem[]; current?: string; onItem: (id: string) => void }

/** A slot either side of the Steps button, or in its place. */
export type DockSlot = {
  id: string
  label: string
  icon: ReactNode
  active: boolean
  /** Why it can't be used now, as its title (an opened SVG has no Image step). */
  disabled?: string
  /** A step of its own (Look and Make's dock): it marks the step in use, as the header's step bar does. */
  step?: boolean
  /** It opens a dialog (Export). */
  dialog?: boolean
  /** Picks the slot's tool or view. */
  onSelect: () => void
  /** More tools under this slot, listed when it is tapped while active. */
  items?: DockItem[]
  /** List the tools on the first tap too, instead of picking one (a slot with no obvious first tool, like Draw). */
  listFirst?: boolean
  /** The item in `items` that is in use. */
  current?: string
  onItem?: (id: string) => void
}

const svg = (children: ReactNode, size = 24) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
)

/** The dock's icons, drawn on a 24 px grid. */
export const DOCK_ICON = {
  export: svg(<path d="M12 4v11M7 10l5 5 5-5M5 20h14" />),
  select: svg(<path className="f" d="M5 3l14 8-6 2-3 6z" />),
  nodes: svg(
    <>
      <path d="M4 18C7 7 17 17 20 6" />
      <rect className="f" x="2.5" y="16.5" width="3" height="3" />
      <rect className="f" x="18.5" y="4.5" width="3" height="3" />
    </>,
  ),
  combine: svg(
    <>
      <circle className="f" cx="9" cy="12" r="6" fillOpacity="0.35" />
      <circle className="f" cx="15" cy="12" r="6" fillOpacity="0.35" />
    </>,
  ),
  draw: svg(
    <>
      <path className="f" d="M4 20h4L19 9l-4-4L4 16z" />
    </>,
  ),
  crop: svg(<path d="M6 2v16h16M2 6h16v16" />),
  brush: svg(
    <>
      <path className="f" d="M18 3l3 3-9 9-3-3z" />
      <path d="M9 12c-3 0-5 2-5 5 0 2-1 3-2 3 4 1 9 0 9-5" />
    </>,
  ),
  erase: svg(
    <>
      <path className="f" d="M14 4l6 6-9 9H7l-4-4z" />
      <path d="M11 20h10" />
    </>,
  ),
  levels: svg(<path d="M4 20V11M10 20V4M16 20v-8M22 20H2" />),
  // Shape's shapes and Mirror's axes, for their follow-up choices.
  rect: svg(<rect x="4" y="6" width="16" height="12" rx="1.5" />),
  ellipse: svg(<ellipse cx="12" cy="12" rx="9" ry="6.5" />),
  polygon: svg(<path d="M12 3.5l8.5 6.2-3.2 10H6.7l-3.2-10z" />),
  line: svg(<path d="M5 19L19 5" />),
  vertical: svg(<path d="M12 3v18M9 7l-5 5 5 5M15 7l5 5-5 5" />),
  horizontal: svg(<path d="M3 12h18M7 9l5-5 5 5M7 15l5 5 5-5" />),
  rotation: svg(
    <>
      <path d="M20 12a8 8 0 1 1-3-6.2" />
      <path d="M17 2v4h4" />
    </>,
  ),
}

/** Each mode's icon: in the step picker, and on the Steps button for the step in use. */
const modeIcon = (size: number): Record<WorkMode, ReactNode> => ({
  // Make.
  sticker: svg(<path d="M4 4h16v10l-6 6H4zM20 14h-6v6" />, size),
  trace: svg(
    <>
      <path d="M4 18c3-9 6-12 8-12s3 3 2 6-1 6 6 6" />
      <circle cx="4" cy="18" r="1.6" fill="currentColor" />
      <circle cx="20" cy="18" r="1.6" fill="currentColor" />
      <circle cx="12" cy="6" r="1.6" fill="currentColor" />
    </>,
    size,
  ),
  clean: svg(
    <>
      <path d="M14 4l6 6-8 8H6v-6z" />
      <path d="M4 21h16" />
    </>,
    size,
  ),
  edit: svg(
    <>
      <path d="M12 3l8 8-8 8-8-8z" />
      <circle cx="12" cy="3" r="1.4" fill="currentColor" />
      <circle cx="20" cy="11" r="1.4" fill="currentColor" />
      <circle cx="12" cy="19" r="1.4" fill="currentColor" />
      <circle cx="4" cy="11" r="1.4" fill="currentColor" />
    </>,
    size,
  ),
})
const STEP_ICON_LARGE = modeIcon(28)
/** The steps' icons for a slot (24 px), as the step picker draws them. */
export const STEP_ICON = modeIcon(24)

/**
 * `modes` are what the step picker offers, named by `labels`. `center`, given, takes the Steps button's place
 * (Look and Make, where the steps are the slots themselves).
 */
export function Dock(p: { modes: WorkMode[]; labels: Record<WorkMode, string>; mode: WorkMode; onMode: (m: WorkMode) => void; edited: boolean; slots: [DockSlot, DockSlot, DockSlot, DockSlot]; center?: DockSlot }) {
  const [picking, setPicking] = useState(false)
  /** The slot whose list is open, by id. */
  const [list, setList] = useState<string | null>(null)
  /** The tool in the open list whose follow-up choice is showing, by id. */
  const [follow, setFollow] = useState<string | null>(null)
  useEffect(() => setFollow(null), [list])
  const modesButton = useRef<HTMLButtonElement>(null)
  const nav = useRef<HTMLElement>(null)
  // Closing a menu by choosing from it hands focus back to the button that opened it (WCAG 2.4.3).
  const focusSlot = (id: string) => nav.current?.querySelector<HTMLElement>(`[data-dock-slot="${id}"]`)?.focus({ preventScroll: true })

  // Escape closes whichever is open; a new mode closes a list that belonged to the old one.
  useEffect(() => {
    if (!picking && !list) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setPicking(false)
      setList(null)
      modesButton.current?.focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [picking, list])
  /** Whether focus was last in the dock or its lists, so a new step only takes focus from them. */
  const inDock = useRef(false)
  useEffect(() => {
    const on = (e: FocusEvent) => (inDock.current = !!(e.target as Element | null)?.closest?.('[data-dock], [data-mode-picker], [data-dock-list]'))
    document.addEventListener('focusin', on)
    return () => document.removeEventListener('focusin', on)
  }, [])
  // A new step closes the step picker too, and when the dock changes its layout under the finger (Look's Edit, or
  // a step picked in the Steps list), focus goes to the new step's slot or Steps button, not to the page (WCAG 2.4.3).
  useEffect(() => {
    setList(null)
    setPicking(false)
    const n = nav.current
    if (!n || document.activeElement !== document.body || !inDock.current) return
    ;(n.querySelector<HTMLElement>('[aria-current="step"]') ?? modesButton.current)?.focus({ preventScroll: true })
  }, [p.mode])

  // Opening a menu moves focus into it, onto the item in use, so a keyboard or screen reader lands there.
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const m = menu.current
    if (picking || list) (m?.querySelector<HTMLElement>('[aria-checked="true"]:not(:disabled)') ?? m?.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)'))?.focus({ preventScroll: true })
  }, [picking, list, follow])

  const open = p.slots.find((s) => s.id === list)
  /** What the open list shows: the slot's tools, or the follow-up choice of the one just picked. */
  const choice: DockChoice | null = open?.items
    ? (open.items.find((it) => it.id === follow)?.then ?? { label: open.label, items: open.items, current: open.current, onItem: (id) => open.onItem?.(id) })
    : null
  const others = p.modes.filter((m) => m !== p.mode)

  const slot = (s: DockSlot) => (
    <button
      key={s.id}
      type="button"
      aria-pressed={s.step || s.dialog ? undefined : s.active}
      aria-current={s.step && s.active ? 'step' : undefined}
      disabled={!!s.disabled}
      title={s.disabled}
      aria-haspopup={s.dialog ? 'dialog' : s.items && s.items.length > 1 ? 'true' : undefined}
      aria-expanded={s.items && s.items.length > 1 ? list === s.id : undefined}
      onClick={() => {
        setPicking(false)
        if ((s.active || s.listFirst) && s.items && s.items.length > 1) setList((l) => (l === s.id ? null : s.id))
        else {
          setList(null)
          s.onSelect()
        }
      }}
      className={`relative flex min-w-0 flex-1 flex-col items-center gap-1 pt-2.5 text-[11.5px] disabled:opacity-40 ${s.active ? 'dock-on font-semibold text-ink' : 'font-medium text-ink-faint'}`}
      data-dock-slot={s.id}
    >
      {s.icon}
      <span className="flex items-center gap-0.5 truncate">
        {s.label}
        {s.items && s.items.length > 1 && (
          <svg aria-hidden="true" width="8" height="8" viewBox="0 0 8 8" className="opacity-60">
            <path d="M1.5 5.5L4 3l2.5 2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        )}
      </span>
    </button>
  )

  return (
    <>
      {(picking || open) && (
        <div
          className="fixed inset-0 z-40 bg-[#0d1613]/90 lg:hidden"
          aria-hidden="true"
          onClick={() => {
            setPicking(false)
            setList(null)
          }}
        />
      )}

      {open && choice && (
        // A slot's tools, as round buttons in a row above the dock, like the mode picker; smaller when there are more of them, and two rows from seven.
        <div
          ref={menu}
          role="menu"
          aria-label={choice.label}
          onKeyDown={menuKeys}
          className={`pointer-events-none fixed inset-x-0 bottom-[calc(var(--dock-h)+18px)] z-50 flex items-start justify-center lg:hidden ${choice.items.length >= 7 ? 'flex-wrap gap-x-1.5 gap-y-3 px-[max(8px,calc(50vw-150px))]' : choice.items.length >= 5 ? 'gap-1.5' : choice.items.length === 4 ? 'gap-2' : 'gap-5'}`}
          data-dock-list={open.id}
          data-dock-choice={follow ?? undefined}
        >
          {choice.items.map((it) => {
            const on = choice.current === it.id
            const n = choice.items.length
            return (
              <button
                key={it.id}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                disabled={!!it.disabled}
                title={it.disabled}
                onClick={() => {
                  choice.onItem(it.id)
                  // A tool with a follow-up choice keeps the list open, showing that choice.
                  if (!follow && it.then) return setFollow(it.id)
                  focusSlot(open.id)
                  setList(null)
                }}
                className={`pointer-events-auto flex flex-col items-center gap-2 text-center disabled:cursor-not-allowed disabled:opacity-40 ${n >= 5 ? 'w-[min(64px,18vw)]' : n === 4 ? 'w-[min(76px,22vw)]' : 'w-[88px]'}`}
              >
                <span className={`grid place-items-center rounded-full text-[#16201c] shadow-lg ${n >= 5 ? 'size-12 [&_svg]:size-5' : n === 4 ? 'size-14 [&_svg]:size-6' : 'size-16 [&_svg]:size-6'} ${on ? 'bg-mark ring-4 ring-white' : 'bg-[#f5f6f2]'}`}>{it.icon}</span>
                <span className={`font-semibold text-white ${n >= 5 ? 'text-[12.5px]' : 'text-[14px]'}`}>{it.label}</span>
              </button>
            )
          })}
        </div>
      )}

      {picking && (
        <div ref={menu} role="menu" aria-label="Steps" onKeyDown={menuKeys} className={`pointer-events-none fixed inset-x-0 bottom-[calc(var(--dock-h)+18px)] z-50 flex items-start justify-center lg:hidden ${p.modes.length >= 4 ? 'gap-2' : 'gap-5'}`} data-mode-picker="">
          {p.modes.map((m) => (
            <button
              key={m}
              type="button"
              role="menuitemradio"
              aria-checked={m === p.mode}
              onClick={() => {
                modesButton.current?.focus({ preventScroll: true })
                setPicking(false)
                if (m !== p.mode) p.onMode(m)
              }}
              className={`pointer-events-auto flex flex-col items-center gap-2 text-center ${p.modes.length >= 4 ? 'w-[min(80px,22vw)]' : 'w-[88px]'}`}
              data-step={m}
            >
              <span className={`grid size-16 place-items-center rounded-full text-[#16201c] shadow-lg ${m === p.mode ? 'bg-mark ring-4 ring-white' : 'bg-[#f5f6f2]'}`}>{STEP_ICON_LARGE[m]}</span>
              <span className="text-[14px] font-semibold text-white">
                {p.labels[m]}
                {m === 'edit' && p.edited && <span className="sr-only"> (edited)</span>}
              </span>
            </button>
          ))}
        </div>
      )}

      <nav ref={nav} aria-label={p.center ? 'Steps' : 'Tools'} className="dock fixed inset-x-0 bottom-0 z-40 flex lg:hidden" data-dock={p.mode}>
        {slot(p.slots[0])}
        {slot(p.slots[1])}
        {p.center ? slot(p.center) : <button
          ref={modesButton}
          type="button"
          aria-haspopup="menu"
          aria-expanded={picking}
          aria-label={`Steps (now ${p.labels[p.mode]})`}
          title={others.length ? `Switch to ${others.map((m) => p.labels[m]).join(', ')}` : undefined}
          onClick={() => {
            setList(null)
            setPicking((v) => !v)
          }}
          className={`relative flex min-w-0 flex-1 flex-col items-center gap-1 pt-2.5 text-[11.5px] text-ink ${picking ? 'font-semibold' : 'font-medium'}`}
          data-mode-button=""
        >
          {/* The step in use, and a chevron: the steps open above the dock. It turns over while they are open. */}
          {STEP_ICON[p.mode]}
          <span className="flex items-center gap-0.5 truncate">
            Steps
            <svg aria-hidden="true" width="8" height="8" viewBox="0 0 8 8" className={`opacity-60 transition-transform duration-150 ${picking ? 'rotate-180' : ''}`}>
              <path d="M1.5 5.5L4 3l2.5 2.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </span>
        </button>}
        {slot(p.slots[2])}
        {slot(p.slots[3])}
      </nav>
    </>
  )
}

