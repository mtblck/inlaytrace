import { useEffect, useRef, useState } from 'react'
import { menuKeys } from '../Dock'

/** The header's More menu: a phone's, and in the studio a wide screen's too, with the keyboard shortcuts in it. */
export function MoreMenu(p: { theme: 'light' | 'dark'; onTheme: () => void; supportUrl: string; wide?: boolean; onShortcuts?: () => void }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    list.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
      button.current?.focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])
  const item = 'flex h-11 w-full items-center px-4 text-left text-[14px] text-ink hover:bg-paper-sunk'
  return (
    <div className={`relative ${p.wide ? '' : 'lg:hidden'}`} data-more-menu="">
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="More"
        onClick={() => setOpen((v) => !v)}
        className="grid size-9 place-items-center rounded-md text-ink-muted hover:bg-paper-sunk hover:text-ink"
      >
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="5" r="1.7" />
          <circle cx="12" cy="12" r="1.7" />
          <circle cx="12" cy="19" r="1.7" />
        </svg>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" aria-hidden="true" onClick={() => setOpen(false)} />
          <div ref={list} role="menu" aria-label="More" onKeyDown={menuKeys} className="absolute top-11 right-0 z-50 w-56 overflow-hidden rounded-lg border border-rule bg-paper py-1 shadow-lg">
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                // The menu goes, so focus goes back to its button rather than to the page.
                setOpen(false)
                button.current?.focus()
                p.onTheme()
              }}
            >
              {p.theme === 'dark' ? 'Use light theme' : 'Use dark theme'}
            </button>
            {/* Only on a wide screen, where there's a keyboard to use them; a hidden item would still take the arrow keys. */}
            {p.wide && p.onShortcuts && (
              <button
                type="button"
                role="menuitem"
                aria-keyshortcuts="?"
                className={item}
                onClick={() => {
                  setOpen(false)
                  // The dialog hands focus back to what had it: the menu's button, not the item that goes.
                  button.current?.focus()
                  p.onShortcuts!()
                }}
              >
                Keyboard shortcuts
              </button>
            )}
            <a role="menuitem" className={item} href="/docs/overview/" target="_blank" rel="noopener">
              Docs
            </a>
            <a role="menuitem" className={item} href="/privacy/" target="_blank" rel="noopener">
              Privacy
            </a>
            <a role="menuitem" className={item} href="https://github.com/mtblck/inlaytrace" target="_blank" rel="noopener">
              Source
            </a>
            <a role="menuitem" className={item} href={p.supportUrl} target="_blank" rel="noopener">
              Support Inlay
            </a>
          </div>
        </>
      )}
    </div>
  )
}
