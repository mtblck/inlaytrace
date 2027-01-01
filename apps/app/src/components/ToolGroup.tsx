/**
 * A slot in the tool rail that holds several tools, as Illustrator's do: it shows
 * one of them (the one in hand, or the last one used), a click picks that one,
 * and a press held for a moment (or a right-click, or → from the keyboard) opens
 * the rest beside it. Let go over one to pick it, or click one in the list.
 * Any tool set that shares a `group` in its RailTools gets one (Workspace.tsx).
 */
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import type { RailTool } from './Workspace'

/** How long a press is held before the group's tools open. */
export const HOLD_MS = 350

type ButtonProps<T extends string> = {
  t: RailTool<T>
  on: boolean
  slim: boolean
  keys: boolean
  btn: string
  onClick: () => void
  /** A marker in the corner: this slot holds more tools. */
  more?: ReactNode
  ref?: Ref<HTMLButtonElement>
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>

/** One tool's button in the rail: its icon, and with names shown its name and key. */
export function RailButton<T extends string>({ t, on, slim, keys, btn, onClick, more, ...rest }: ButtonProps<T>) {
  return (
    <button
      role="radio"
      aria-checked={on}
      aria-keyshortcuts={keys ? (t.ariaKey ?? t.key) : undefined}
      title={t.disabled ?? (keys ? `${t.label} (${t.key})` : t.label)}
      disabled={!!t.disabled}
      onClick={onClick}
      className={`${btn} relative ${on ? 'bg-accent-dim text-accent' : 'text-ink-muted hover:bg-paper-sunk hover:text-ink'}`}
      {...rest}
    >
      {t.icon}
      {/* Named by text, not aria-label, so it stays apart from the canvas's "Nodes" overlay checkbox for label lookups. */}
      <span className={slim ? 'sr-only' : 'flex-1 translate-y-[1.5px] truncate text-left text-[13px] font-medium'}>{t.label}</span>
      {/* The key as generated content, so it stays out of the button's name and text. */}
      {!slim && keys && <span aria-hidden="true" data-key={t.key} className="translate-y-px font-mono text-[12px] text-ink-faint after:content-[attr(data-key)]" />}
      {more}
    </button>
  )
}

export function ToolGroup<T extends string>(p: { tools: RailTool<T>[]; tool: T; onTool: (t: T) => void; slim: boolean; keys: boolean; btn: string }) {
  // The member on show: the tool in hand if it's one of these, else the last one used here.
  const last = useRef<T>(p.tools[0].id)
  const inHand = p.tools.find((t) => t.id === p.tool)
  if (inHand) last.current = inHand.id
  const shown = p.tools.find((t) => t.id === last.current) ?? p.tools[0]
  const [open, setOpen] = useState<{ x: number; y: number; held: boolean } | null>(null)
  const anchor = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const timer = useRef<number | null>(null)
  /** The click that ends a press which opened the list doesn't also pick the tool on show. */
  const swallow = useRef(false)

  const show = (held: boolean) => {
    const r = anchor.current?.getBoundingClientRect()
    // A slot low in the rail opens its list upward enough to stay on screen (rows of 38 px and the list's edges).
    if (r) setOpen({ x: r.right + 6, y: Math.max(8, Math.min(r.top, window.innerHeight - p.tools.length * 38 - 16)), held })
  }
  const stopTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
  }
  const pick = (id: T) => {
    setOpen(null)
    p.onTool(id)
    anchor.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    // Focus the tool in hand in the list (or its first), so the arrows and Enter work at once.
    const items = [...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]:not(:disabled)') ?? [])]
    ;(items.find((b) => b.getAttribute('aria-checked') === 'true') ?? items[0])?.focus({ preventScroll: true })
    const away = (e: PointerEvent) => {
      if (!list.current?.contains(e.target as Node) && !anchor.current?.contains(e.target as Node)) setOpen(null)
    }
    // A held press that slides onto a tool and lets go picks it.
    const up = (e: PointerEvent) => {
      if (!open.held) return
      const at = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLButtonElement>('[data-tool-option]')
      if (at && !at.disabled && list.current?.contains(at)) pick(at.dataset.toolOption as T)
      else setOpen((o) => (o ? { ...o, held: false } : o))
    }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('pointerup', up, true)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('pointerup', up, true)
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps -- `pick` is fresh each render; the listeners only need the list's state
  useEffect(() => stopTimer, [])

  const onListKey = (e: React.KeyboardEvent) => {
    const items = [...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]:not(:disabled)') ?? [])]
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    // A tool's own key passes through to pick it, and the list goes; the rest stays here, or the workspace would
    // nudge the selection with the arrows and drop it on Esc.
    if (e.key.length === 1 && e.key !== ' ') return setOpen(null)
    e.stopPropagation()
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
    } else if (e.key === 'Escape' || e.key === 'ArrowLeft' || e.key === 'Tab') {
      e.preventDefault()
      setOpen(null)
      anchor.current?.focus()
    }
  }

  const label = p.tools.map((t) => t.label).join(', ')
  const hint = useId()
  return (
    <>
      <RailButton
        ref={anchor}
        t={shown}
        on={p.tool === shown.id}
        slim={p.slim}
        keys={p.keys}
        btn={p.btn}
        aria-haspopup="menu"
        aria-describedby={hint}
        data-tool-group={p.tools.map((t) => t.id).join(' ')}
        onClick={() => {
          if (swallow.current) swallow.current = false
          else {
            setOpen(null)
            p.onTool(shown.id)
          }
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          swallow.current = false
          stopTimer()
          timer.current = window.setTimeout(() => {
            timer.current = null
            swallow.current = true
            show(true)
          }, HOLD_MS)
        }}
        onPointerUp={stopTimer}
        onPointerLeave={stopTimer}
        onContextMenu={(e) => {
          e.preventDefault()
          stopTimer()
          show(false)
        }}
        onKeyDown={(e) => {
          swallow.current = false
          if (e.key === 'ArrowRight') {
            // Not on to the workspace, where the arrows nudge the selection.
            e.preventDefault()
            e.stopPropagation()
            show(false)
          }
        }}
        more={
          <>
            {/* A small corner triangle, as drawing programs mark a slot with more tools in it. */}
            <svg aria-hidden="true" width="5" height="5" viewBox="0 0 5 5" className="absolute right-0.5 bottom-0.5 fill-current opacity-60">
              <path d="M5 0v5H0z" />
            </svg>
          </>
        }
      />
      {/* Outside the button, or it would become part of its name. */}
      <span id={hint} hidden>{`Hold, right-click or press the right arrow for ${label}`}</span>
      {open &&
        createPortal(
          <div
            ref={list}
            role="menu"
            aria-label={label}
            onKeyDown={onListKey}
            className="fixed z-50 flex min-w-48 flex-col gap-0.5 rounded-lg border border-rule bg-paper p-1 shadow-lg"
            style={{ left: open.x, top: open.y }}
            data-tool-menu=""
          >
            {p.tools.map((t) => (
              <button
                key={t.id}
                type="button"
                role="menuitemradio"
                aria-checked={p.tool === t.id}
                aria-keyshortcuts={p.keys ? (t.ariaKey ?? t.key) : undefined}
                disabled={!!t.disabled}
                title={t.disabled}
                data-tool-option={t.id}
                onClick={() => pick(t.id)}
                className={`flex h-9 items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] font-medium outline-offset-[-2px] disabled:cursor-not-allowed disabled:text-ink-faint ${p.tool === t.id ? 'bg-accent-dim text-accent' : 'text-ink-muted hover:bg-paper-sunk hover:text-ink focus:bg-paper-sunk focus:text-ink'}`}
              >
                {t.icon}
                <span className="flex-1 translate-y-[1.5px]">{t.label}</span>
                {p.keys && <span aria-hidden="true" data-key={t.key} className="translate-y-px font-mono text-[12px] text-ink-faint after:content-[attr(data-key)]" />}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
}
