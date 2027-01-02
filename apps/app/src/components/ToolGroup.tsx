/**
 * A slot in the tool rail that holds several tools, as Illustrator's do: it shows
 * one of them (the one in hand, or the last one used), a click picks that one,
 * and a press held for a moment (or a right-click, or Alt + ↓ from the keyboard)
 * opens the rest beside it. Let go over one to pick it, or click one in the list.
 * Any tool set that shares a `group` in its RailTools gets one (Workspace.tsx).
 */
import { useEffect, useId, useRef, useState } from 'react'
import { ALT } from '../lib/keys'
import { RailButton, type RailTool } from './RailButton'
import { ToolGroupMenu } from './ToolGroupMenu'

/** How long a press is held before the group's tools open. */
export const HOLD_MS = 350

export function ToolGroup<T extends string>(p: { tools: RailTool<T>[]; tool: T | null; onTool: (t: T) => void; slim: boolean; keys: boolean; btn: string }) {
  // The member on show: the tool in hand if it's one of these, else the last one used here.
  const last = useRef<T>(p.tools[0].id)
  const inHand = p.tools.find((t) => t.id === p.tool)
  if (inHand) last.current = inHand.id
  // One that's off for this drawing would take the slot's others with it.
  const shown = p.tools.find((t) => t.id === last.current && !t.disabled) ?? p.tools.find((t) => !t.disabled) ?? p.tools[0]
  const [open, setOpen] = useState<{ x: number; y: number; held: boolean } | null>(null)
  const anchor = useRef<HTMLButtonElement>(null)
  const timer = useRef<number | null>(null)
  /** The click that ends a press which opened the list doesn't also pick the tool on show. */
  const swallow = useRef(false)

  const show = (held: boolean) => {
    const r = anchor.current?.getBoundingClientRect()
    // A slot low in the rail opens its list far enough up to stay on screen (rows of 38 px and the list's edges).
    if (r) setOpen({ x: r.right + 6, y: Math.max(8, Math.min(r.top, window.innerHeight - p.tools.length * 38 - 16)), held })
  }
  const stopTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => stopTimer, [])
  const close = (refocus: boolean) => {
    setOpen(null)
    if (refocus) anchor.current?.focus()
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
        title={shown.disabled ?? `${shown.label}${p.keys && shown.key ? ` (${shown.key})` : ''}. Hold (or ${ALT} ↓) for ${p.tools.filter((t) => t !== shown).map((t) => t.label).join(', ')}`}
        aria-haspopup="menu"
        aria-describedby={hint}
        data-tool-group={p.tools.map((t) => t.id).join(' ')}
        onClick={() => {
          if (swallow.current) {
            swallow.current = false
            return
          }
          setOpen(null)
          p.onTool(shown.id)
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          swallow.current = false
          stopTimer()
          timer.current = window.setTimeout(() => {
            timer.current = null
            swallow.current = true
            // Let go anywhere else, no click comes to the slot: the next one counts.
            window.addEventListener('pointerup', () => setTimeout(() => (swallow.current = false)), { once: true })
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
          // With Alt, as a select opens: the plain arrows move through the rail's tools (lib/radioGroups.ts).
          if (e.key !== 'ArrowDown' || !e.altKey) return
          e.preventDefault()
          e.stopPropagation()
          show(false)
        }}
        more={
          // A small corner triangle, as drawing programs mark a slot with more tools in it.
          <svg aria-hidden="true" width="5" height="5" viewBox="0 0 5 5" className="absolute right-0.5 bottom-0.5 fill-current opacity-60">
            <path d="M5 0v5H0z" />
          </svg>
        }
      />
      {/* Outside the button, or it would become part of its name. */}
      <span id={hint} hidden>{`Hold, right-click or press ${ALT === '⌥' ? 'Option' : 'Alt'} and the down arrow for ${label}`}</span>
      {open && (
        <ToolGroupMenu
          tools={p.tools}
          tool={p.tool}
          label={label}
          keys={p.keys}
          at={open}
          slot={anchor}
          held={open.held}
          onPick={(id) => {
            close(true)
            p.onTool(id)
          }}
          onClose={close}
        />
      )}
    </>
  )
}
