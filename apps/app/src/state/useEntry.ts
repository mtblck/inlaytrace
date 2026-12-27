/** How the app was opened: the SVG editor's link, the guide's, a use-case page's, or none of them. */
import { useEffect, useRef, useState } from 'react'
import { track } from '../lib/track'
import { guideSkipped } from '../lib/guide'
import { findUse } from '../lib/uses'

export function useEntry() {
  /** Opened as the SVG editor (/app/?mode=edit, from the site's /svg-editor/ page): the empty screen asks for an SVG, and the first file opens in Edit mode. */
  const [editEntry] = useState(() => typeof location !== 'undefined' && new URLSearchParams(location.search).get('mode') === 'edit')
  const editFirst = useRef(editEntry)
  /**
   * The guided trace (components/Guide.tsx): opened by the landing page's links
   * (/app/?guide) unless you asked not to be guided, or by Guide me. Never for
   * the SVG editor link.
   *
   * The job a use-case page sent you for (/app/?guide=cricut, lib/uses.ts): the guide starts set up
   * for it. Those links open the guide even if you asked not to be guided: it's what they're for.
   */
  const [useCase, setUseCase] = useState(() => (typeof location !== 'undefined' && !editEntry ? findUse(new URLSearchParams(location.search).get('guide')) : null))
  const [guideOpen, setGuideOpen] = useState(() => typeof location !== 'undefined' && new URLSearchParams(location.search).has('guide') && !editEntry && (!!useCase || !guideSkipped()))
  const [skipGuide, setSkipGuide] = useState(guideSkipped)
  // ?guide has done its job once read: a reload brings back the work, not the guide.
  useEffect(() => {
    // Arrived from a use-case page (or its link): counted once per page load, by name only, not the job.
    if (useCase) track('use_guide', 'arrival')
    const url = new URL(location.href)
    if (!url.searchParams.has('guide')) return
    url.searchParams.delete('guide')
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

  return { editEntry, editFirst, consumeEditEntry, useCase, setUseCase, guideOpen, setGuideOpen, skipGuide, setSkipGuide }
}
