/** A tool in the rail (components/Workspace.tsx): what it is, and its button. */
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'

/**
 * `groupEnd` draws a divider after the tool, closing a set of tools. Tools side by side with the same `group`
 * share one slot in the rail (components/ToolGroup.tsx): it shows one, and a held press offers the rest.
 */
export type RailTool<T extends string> = { id: T; label: string; /** Empty for a tool without one. */ key: string; /** The key as aria-keyshortcuts names it, where `key` is a symbol. */ ariaKey?: string; icon: ReactNode; disabled?: string; groupEnd?: boolean; group?: string }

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
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>

/** One tool's button in the rail: its icon, and with names shown its name and key. */
export function RailButton<T extends string>({ t, on, slim, keys, btn, onClick, more, ...rest }: ButtonProps<T>) {
  return (
    <button
      role="radio"
      aria-checked={on}
      aria-keyshortcuts={keys ? t.ariaKey || t.key || undefined : undefined}
      title={t.disabled ?? (keys && t.key ? `${t.label} (${t.key})` : t.label)}
      disabled={!!t.disabled}
      onClick={onClick}
      className={`${btn} relative ${on ? 'bg-accent-dim text-accent' : 'text-ink-muted hover:bg-paper-sunk hover:text-ink'}`}
      {...rest}
    >
      {t.icon}
      {/* Named by text, not aria-label, so it stays apart from the canvas's "Nodes" overlay checkbox for label lookups. */}
      <span className={slim ? 'sr-only' : 'flex-1 translate-y-[1.5px] truncate text-left text-[13px] font-medium'}>{t.label}</span>
      {/* The key as generated content, so it stays out of the button's name and text. */}
      {!slim && keys && t.key && <span aria-hidden="true" data-key={t.key} className="translate-y-px font-mono text-[12px] text-ink-faint after:content-[attr(data-key)]" />}
      {more}
    </button>
  )
}
