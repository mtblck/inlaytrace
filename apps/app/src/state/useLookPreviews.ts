import { useEffect, useRef, useState } from 'react'
import type { TraceStage } from 'inlaytrace'
import { TraceClient } from '../engine/client'
import { toTraceOptions, type PresetId } from '../engine/presets'
import { kindOf, lookFor, LOOKS, MORE_LOOKS, previewSettings } from '../lib/guide'
import { pixelsOf, type Source } from '../lib/image'

/** The long side of the quick copy each Look card is first traced from. */
const PREVIEW_EDGE = 512

type Previews = { source: Source; guess: PresetId; svgs: Partial<Record<PresetId, string | null>> }

/**
 * Each look traced from a 512 px copy (Pixel art from 256 px), the best guess
 * first, so every card has something in a second or two. The card you pick then
 * shows the app's own trace of the image (LookStep), at full size with every
 * setting on: only the look in use is traced in full. Tracing them all that way
 * took minutes on a poster, and held up the one you wanted.
 *
 * The guide's Look step and the studio's (components/look/LookStep.tsx) share
 * it. `start` holds it back: the studio waits for the image's own first trace,
 * so the quick copies don't slow the one on the canvas. Each runs in a worker of
 * its own, put away with the hook.
 */
export function useLookPreviews(source: Source, pick?: (guess: PresetId) => PresetId, start = true) {
  const pickNow = useRef(pick)
  pickNow.current = pick
  const [previews, setPreviews] = useState<Previews | null>(null)
  // The card being traced and the tracer's step in it, for the card's line (lib/traceLines).
  const [now, setNow] = useState<{ id: PresetId; stage: TraceStage | null } | null>(null)
  useEffect(() => {
    if (!start) return
    const client = new TraceClient()
    let stopped = false
    let tracing: PresetId | null = null
    client.onStage = (stage) => {
      const id = tracing
      if (!stopped && id) setNow({ id, stage })
    }
    const guessed = lookFor(source)
    const guess = pickNow.current ? pickNow.current(guessed) : guessed
    // At 256 px a drawing's outlines were a pixel or two wide, so Poster dropped them and the other looks came out rough.
    const card = pixelsOf(source, PREVIEW_EDGE, false)
    const image = kindOf(source)
    setPreviews({ source, guess, svgs: {} })
    const order = [guess, ...[...LOOKS, ...MORE_LOOKS].map((l) => l.id).filter((id) => id !== guess)]
    void (async () => {
      for (const id of order) {
        // Pixel art stays small: its card shows the squares, and a photo as pixel art at 512 px is a lot of them.
        const px = id === 'pixel' ? pixelsOf(source, 256, false) : card
        tracing = id
        // Bare settings: Remove blur alone took a blurry truck's first card from 0.3 to 3.6 s.
        const res = await client.trace(px.rgba, px.width, px.height, toTraceOptions(previewSettings(id, image)))
        if (stopped) return
        const svg = res?.type === 'traced' ? res.svg : null
        setPreviews((p) => (p && p.source === source ? { ...p, svgs: { ...p.svgs, [id]: svg } } : p))
      }
      tracing = null
      setNow(null)
    })()
    return () => {
      stopped = true
      setNow(null)
      client.dispose()
    }
  }, [source, start])
  return { previews: previews?.source === source ? previews : null, now: previews?.source === source ? now : null }
}
