/** The list a rail slot opens beside it (components/ToolGroup.tsx): its tools, with their keys. */
import { useEffect, useRef, type KeyboardEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { menuKeys } from './Dock'
import type { RailTool } from './RailButton'

type Props<T extends string> = {
  tools: RailTool<T>[]
  tool: T | null
  label: string
  keys: boolean
  /** Top left corner, in client pixels. */
  at: { x: number; y: number }
  /** The slot, which a press on doesn't count as a press outside. */
  slot: RefObject<HTMLElement | null>
  /** Opened by a press still held: letting go over a tool picks it, anywhere else leaves the list open. */
  held: boolean
  onPick: (id: T) => void
  onClose: (refocus: boolean) => void
}

export function ToolGroupMenu<T extends string>(p: Props<T>) {
  const list = useRef<HTMLDivElement>(null)
  const live = useRef(p)
  live.current = p

  useEffect(() => {
    // The tool in hand (or the first) takes the focus, so the arrows and Enter work at once.
    const items = [...list.current!.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]:not(:disabled)')]
    ;(items.find((b) => b.getAttribute('aria-checked') === 'true') ?? items[0])?.focus({ preventScroll: true })
    let held = live.current.held
    const away = (e: PointerEvent) => {
      if (!list.current?.contains(e.target as Node) && !live.current.slot.current?.contains(e.target as Node)) live.current.onClose(false)
    }
    const up = (e: PointerEvent) => {
      if (!held) return
      held = false
      const at = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLButtonElement>('[data-tool-option]')
      if (at && !at.disabled && list.current?.contains(at)) live.current.onPick(at.dataset.toolOption as T)
    }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('pointerup', up, true)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('pointerup', up, true)
    }
  }, [])

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    // A tool's own key goes on to the workspace, which picks it.
    if (e.key.length === 1 && e.key !== ' ') return p.onClose(true)
    // The rest stays here, or the workspace would nudge the selection with the arrows and drop it on Esc.
    e.stopPropagation()
    if (e.key === 'Escape' || e.key === 'ArrowLeft' || e.key === 'Tab') {
      e.preventDefault()
      p.onClose(true)
    } else menuKeys(e)
  }

  return createPortal(
    <div
      ref={list}
      role="menu"
      aria-label={p.label}
      onKeyDown={onKey}
      className="fixed z-50 flex min-w-48 flex-col gap-0.5 rounded-lg border border-rule bg-paper p-1 shadow-lg"
      style={{ left: p.at.x, top: p.at.y }}
      data-tool-menu=""
    >
      {p.tools.map((t) => (
        <button
          key={t.id}
          type="button"
          role="menuitemradio"
          aria-checked={p.tool === t.id}
          aria-keyshortcuts={p.keys ? t.ariaKey || t.key || undefined : undefined}
          disabled={!!t.disabled}
          title={t.disabled}
          data-tool-option={t.id}
          onClick={() => p.onPick(t.id)}
          className={`flex h-9 items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] font-medium outline-offset-[-2px] disabled:cursor-not-allowed disabled:text-ink-faint ${p.tool === t.id ? 'bg-accent-dim text-accent' : 'text-ink-muted hover:bg-paper-sunk hover:text-ink focus:bg-paper-sunk focus:text-ink'}`}
        >
          {t.icon}
          <span className="flex-1 translate-y-[1.5px]">{t.label}</span>
          {p.keys && t.key && <span aria-hidden="true" data-key={t.key} className="translate-y-px font-mono text-[12px] text-ink-faint after:content-[attr(data-key)]" />}
        </button>
      ))}
    </div>,
    document.body,
  )
}
