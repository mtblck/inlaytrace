/** Opening another image, and starting over: what asks first, because it would throw edits away. */
import { useCallback, useEffect, useState } from 'react'
import { settingsFor, type Settings } from '../engine/presets'
import { hasEdits } from '../lib/edits'
import { cannotOpen } from '../lib/image'
import { sampleFile, type Sample } from '../lib/sample'
import type { OutsideChoice } from '../lib/svgImport'
import type { Session } from './useSession'

/** An action that would throw away edits, waiting for the user to confirm. */
export type Pending = { message: string; confirm: string; run: () => void }

/** `guideOpen`: a sample opened in the guide gets the guide's best guess, not its own look. `reset`: what Start over puts away besides the session. */
export function useOpening(session: Session, guideOpen: boolean, reset: () => void) {
  const [pending, setPending] = useState<Pending | null>(null)
  const { edits, open: openNow, fetchFile, setError } = session

  /** Forget everything: the saved session and what's on screen. Always asks. */
  const startOver = () =>
    setPending({
      message: 'Start over? This clears the image and all your edits, here and from this browser’s storage. It can’t be undone.',
      confirm: 'Start over',
      run: () => void session.clear(reset),
    })

  /** Close the image without asking: for a first trace that's still running, when there is nothing to lose yet. */
  const closeImage = () => void session.clear(reset)

  const detached = edits.doc !== null
  /** Run `action` now, or ask first when it would discard shape edits. */
  const guard = useCallback(
    (message: string, confirm: string, action: () => void) => {
      if (detached) setPending({ message, confirm, run: action })
      else action()
    },
    [detached],
  )
  const edited = hasEdits(edits)
  /** Run `action` now, or ask first when it would discard any edit (opening another image does). */
  const guardAll = useCallback(
    (message: string, confirm: string, action: () => void) => {
      if (edited) setPending({ message, confirm, run: action })
      else action()
    },
    [edited],
  )

  /** Shapes outside an opened SVG's artboard: open it again without them, or with the artboard grown round them. */
  const chooseOutside = (choice: OutsideChoice) => {
    const run = () => void session.reopen(choice)
    if (edited) setPending({ message: 'Opening the SVG again discards your edits. This can’t be undone.', confirm: choice === 'delete' ? 'Discard and delete them' : 'Discard and keep them', run })
    else run()
  }

  const open = useCallback(
    (file: Blob, name?: string) => {
      // A file that can't open says so at once, before anything is discarded for it.
      const refused = cannotOpen(file, name ?? (file instanceof File ? file.name : 'image'))
      if (refused) return setError(refused)
      guardAll('Opening another image discards your edits. This can’t be undone.', 'Discard and open', () => void openNow(file, name))
    },
    [guardAll, openNow, setError],
  )

  /**
   * A sample opens on its own look, with your own colors kept. In the guide
   * the look is its best guess instead (Guide's sampleLook), so it gets the guide's
   * settings as any image opened there does.
   */
  const openSample = async (sample: Sample) => {
    const file = await fetchFile(() => sampleFile(sample), 'The sample could not be loaded.')
    if (!file) return
    const settings = (s: Settings): Settings => ({ ...settingsFor(sample.look), ...(guideOpen ? {} : sample.settings), ownColors: s.ownColors, useOwnColors: s.useOwnColors })
    guardAll('Opening another image discards your edits. This can’t be undone.', 'Discard and open', () => void openNow(file, sample.name, { start: { settings, picked: !guideOpen } }))
  }
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      // Not behind an open dialog (the batch, Export or Shortcuts), only the guide's, which opens images itself.
      if (document.querySelector('dialog[open]:not([data-guide])')) return
      let file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
      // SVG code copied as text (from a code editor, or Copy SVG): opened as an SVG file, unless it's going into a field.
      const el = e.target as HTMLElement | null
      const typing = !!el && ((el instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'color'].includes(el.type)) || el.tagName === 'TEXTAREA' || el.isContentEditable)
      const text = !file && !typing ? (e.clipboardData?.getData('text/plain') ?? '').trim() : ''
      if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/i.test(text)) file = new File([text], 'pasted.svg', { type: 'image/svg+xml' })
      if (file) {
        e.preventDefault()
        open(file, file.name || 'pasted-image')
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [open])

  return { pending, setPending, startOver, closeImage, guard, chooseOutside, open, openSample }
}
