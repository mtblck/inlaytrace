import { useRef, useState } from 'react'
import { fileTitle } from '../lib/image'

const PencilIcon = () => (
  <svg width={13} height={13} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M10.5 2.5l3 3L5.5 13.5H2.5v-3z" />
  </svg>
)

/**
 * The image's name, which you can change: downloads are named after it. Click
 * it (or the pencil) to edit; Enter or leaving the field keeps the new name,
 * Escape doesn't. An empty name goes back to the file's own (`original`).
 */
export function FileName({ name, original, onRename }: { name: string; original: string; onRename: (title: string | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  // Set once Enter or Escape has settled the edit, so the blur as the field goes doesn't settle it again.
  const settled = useRef(false)
  const start = () => {
    settled.current = false
    setDraft(name)
  }
  const commit = () => {
    if (draft === null || settled.current) return
    settled.current = true
    // Unchanged: left as it is (a file's own name can hold what a typed one drops, such as a leading `-`).
    if (draft === name) return setDraft(null)
    const next = fileTitle(draft)
    onRename(next === original ? null : next)
    setDraft(null)
  }
  if (draft !== null)
    return (
      <input
        autoFocus
        aria-label="Image name"
        className="-mx-1 w-[calc(100%+0.5rem)] rounded-md border border-rule bg-paper px-1 py-0 text-[13.5px] font-medium"
        value={draft}
        maxLength={120}
        spellCheck={false}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          else if (e.key === 'Escape') {
            e.stopPropagation()
            settled.current = true
            setDraft(null)
          }
        }}
      />
    )
  return (
    <button
      type="button"
      className="group -mx-1 flex min-h-6 max-w-[calc(100%+0.5rem)] items-center gap-1.5 rounded-md px-1 text-left text-[13.5px] font-medium hover:bg-rule/40"
      aria-label={`Rename ${name}`}
      title="Rename: downloads are named after it"
      onClick={start}
    >
      <span className="truncate" data-file-name="">
        {name}
      </span>
      <span className="shrink-0 text-ink-faint group-hover:text-ink-muted">
        <PencilIcon />
      </span>
    </button>
  )
}
