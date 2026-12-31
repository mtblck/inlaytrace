/** How the app was opened: the SVG editor's link, the site's (?guide), a use-case page's, or none of them. */
import { useEffect, useRef, useState } from 'react'
import { track } from '../lib/track'
import { findUse } from '../lib/uses'

export function useEntry() {
  /** Opened as the SVG editor (/app/?mode=edit, from the site's /svg-editor/ page): the empty screen asks for an SVG, and the first file opens in Edit mode. */
  const [editEntry] = useState(() => typeof location !== 'undefined' && new URLSearchParams(location.search).get('mode') === 'edit')
  const editFirst = useRef(editEntry)
  /**
   * Arrived from the site (/app/?guide, the landing page's buttons) or a use-case page with its job
   * (/app/?guide=cricut, lib/uses.ts): images opened on this page load start on the job's look and
   * Make card with the best settings (useWorkspace's onOpened, state/useMake). Never for the SVG editor link.
   */
  const [guided] = useState(() => typeof location !== 'undefined' && !editEntry && new URLSearchParams(location.search).has('guide'))
  const [useCase] = useState(() => (guided ? findUse(new URLSearchParams(location.search).get('guide')) : null))
  /** An image dropped on the site's home page waits to open (/app/?guide&dropped, lib/handoff.ts). */
  const [dropped] = useState(() => guided && new URLSearchParams(location.search).has('dropped'))
  /** Whether the image on screen was set up for that job (set as it opens): not one restored, opened as an SVG, or opened on a look you picked yourself. */
  const [jobOn, setJobOn] = useState(false)
  // ?guide (and ?dropped) has done its job once read: a reload brings back the work as it was.
  useEffect(() => {
    // Arrived from a use-case page (or its link): counted once per page load, by name only, not the job.
    if (useCase) track('use_guide', 'arrival')
    const url = new URL(location.href)
    if (!url.searchParams.has('guide')) return
    url.searchParams.delete('guide')
    url.searchParams.delete('dropped')
    window.history.replaceState(window.history.state, '', url)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page load: ?guide is only read on the first render
  }, [])
  /**
   * Once a file has opened, ?mode=edit has done its job: drop it from the URL,
   * so a reload restores the work like any other session instead of starting empty.
   */
  const consumeEditEntry = () => {
    editFirst.current = false
    const url = new URL(location.href)
    url.searchParams.delete('mode')
    window.history.replaceState(window.history.state, '', url)
  }

  return { editEntry, editFirst, consumeEditEntry, guided, useCase, dropped, jobOn, setJobOn }
}
