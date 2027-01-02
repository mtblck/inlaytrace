/** Opening another image, and starting over: what asks first, because it would throw edits away. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { settingsFor, type Settings } from '../engine/presets'
import { hasEdits } from '../lib/edits'
import { cannotOpen } from '../lib/image'
import { sampleFile, type Sample } from '../lib/sample'
import type { OutsideChoice } from '../lib/svgImport'
import type { Session } from './useSession'
import { isTextField } from '../lib/keys'
import { isSvgText } from '../lib/svgText'

/**
 * An action that would throw away edits, waiting for the user to confirm. With a `title` it is asked in a popup
 * (components/layout/ConfirmDialog.tsx): what can't be undone. Without one, in the panel beside the setting that raised it
 * (Prompts.tsx), which a popup would cut off mid-drag: what Undo brings back.
 */
export type Pending = { title?: string; message: string; confirm: string; run: () => void }

/** `reset`: what Start over puts away besides the session. */
export function useOpening(session: Session, reset: () => void) {
  const [pending, setPending] = useState<Pending | null>(null)
  /** The set of images, once there is one (state/useImageSet): opening an image from outside it ends it, so that asks first, and a paste joins it instead. */
  const outside = useRef<{ size: number; add: (files: File[]) => void } | null>(null)
  const { edits, open: openNow, fetchFile, setError } = session

  /** Forget everything: the saved session and what's on screen. Always asks. */
  const startOver = () =>
    setPending({
      title: 'Start over?',
      message: `This clears ${(outside.current?.size ?? 0) > 1 ? `the ${outside.current!.size} images of this set` : 'the image'} and all your edits, here and from this browser’s storage. It can’t be undone.`,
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
  /** Open another image with `action` now, or ask first when it would discard any edit. */
  const guardOpen = useCallback(
    (action: () => void) => {
      const set = outside.current?.size ?? 0
      if (set > 1) setPending({ title: 'Close this set?', message: `Opening another image closes this set of ${set} images, with their edits. This can’t be undone.`, confirm: 'Close the set and open', run: action })
      else if (edited) setPending({ title: 'Discard your edits?', message: 'Opening another image discards them. This can’t be undone.', confirm: 'Discard and open', run: action })
      else action()
    },
    [edited],
  )

  /** Shapes outside an opened SVG's artboard: open it again without them, or with the artboard grown round them. */
  const chooseOutside = (choice: OutsideChoice) => {
    const run = () => void session.reopen(choice)
    if (edited) setPending({ title: 'Discard your edits?', message: 'Opening the SVG again discards them. This can’t be undone.', confirm: choice === 'delete' ? 'Discard and delete them' : 'Discard and keep them', run })
    else run()
  }

  const open = useCallback(
    (file: Blob, name?: string) => {
      // A file that can't open says so at once, before anything is discarded for it.
      const refused = cannotOpen(file, name ?? (file instanceof File ? file.name : 'image'))
      if (refused) return setError(refused)
      guardOpen(() => void openNow(file, name))
    },
    [guardOpen, openNow, setError],
  )

  /** A sample opens on its own look and settings, with your own colors kept. */
  const openSample = async (sample: Sample) => {
    const file = await fetchFile(() => sampleFile(sample), 'The sample could not be loaded.')
    if (!file) return
    const settings = (s: Settings): Settings => ({ ...settingsFor(sample.look), ...sample.settings, ownColors: s.ownColors, useOwnColors: s.useOwnColors })
    guardOpen(() => void openNow(file, sample.name, { start: { settings, picked: true } }))
  }
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      // Not behind an open dialog (Export or Shortcuts).
      if (document.querySelector('dialog[open]')) return
      let file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))
      // SVG code copied as text (from a code editor, or Copy SVG): opened as an SVG file, unless it's going into a field.
      const text = !file && !isTextField(e.target) ? (e.clipboardData?.getData('text/plain') ?? '').trim() : ''
      if (isSvgText(text)) file = new File([text], 'pasted.svg', { type: 'image/svg+xml' })
      if (!file) return
      e.preventDefault()
      // With a set open, a pasted image joins it, as a dropped one does.
      if ((outside.current?.size ?? 0) > 1 && !isSvgText(text)) outside.current!.add([new File([file], file.name || 'pasted-image', { type: file.type })])
      else open(file, file.name || 'pasted-image')
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [open])

  return { pending, setPending, startOver, closeImage, guard, chooseOutside, open, openSample, outside }
}
