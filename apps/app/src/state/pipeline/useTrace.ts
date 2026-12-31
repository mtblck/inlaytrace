/** The third step: trace the image in the worker, then measure what the hints need (symmetry, soft edges). */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { TraceStage } from 'inlaytrace'
import type { TraceClient } from '../../engine/client'
import { canSmooth, finerFor, maxTraceEdge, toTraceOptions, type Settings } from '../../engine/presets'
import { paintOut, type TextRun } from '../../engine/text/match'
import { BLURRY, blurPixels, pixelsOf, type Pixels, type Source } from '../../lib/image'
import { likelyAxis, type Axis } from '../../lib/mirror'
import { parseTrace, withText, type Trace } from '../../lib/svg'

export type Status = { kind: 'idle' } | { kind: 'tracing' } | { kind: 'done'; ms: number } | { kind: 'opened' } | { kind: 'error'; message: string }
export type FoundAxis = Axis & { score: number }

export type TraceEvents = {
  /** An image was traced, each time it is. */
  onTraced: (source: Source) => void
  /** Symmetry was looked for in a new set of pixels: the likeliest axis, or null for none. */
  onSymmetry: (found: FoundAxis | null) => void
}

/** `base` is the image before the AI steps, which is what soft edges are measured in. */
export function useTrace(client: TraceClient, base: Source | null, traceSource: Source | null, traceText: TextRun[], settings: Settings, { onTraced, onSymmetry }: TraceEvents) {
  const onTracedRef = useRef(onTraced)
  onTracedRef.current = onTraced
  const onSymmetryRef = useRef(onSymmetry)
  onSymmetryRef.current = onSymmetry
  // Where the running trace has got to, for the line the canvas shows meanwhile (lib/traceLines).
  const [traceStage, setTraceStage] = useState<TraceStage | null>(null)
  useEffect(() => {
    client.onStage = setTraceStage
    return () => void (client.onStage = undefined)
  }, [client])
  const [trace, setTrace] = useState<Trace | null>(null)
  /** The settings the trace on screen was made with (the guide's Colors stepper starts on what it found). */
  const [tracedWith, setTracedWith] = useState<Settings | null>(null)
  const [traceCount, setTraceCount] = useState(0)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const pixelCache = useRef<{ source: Source; maxEdge: number; upscale: boolean; fine: boolean; pixels: Pixels } | null>(null)
  /** The likeliest symmetry in the traced pixels. */
  const [detected, setDetected] = useState<FoundAxis | null>(null)
  const symmetryOf = useRef<Pixels | null>(null)
  /** Whether the last trace smoothed the image's noise away first (asked for, or because it measured noisy). */
  const [smoothedNow, setSmoothedNow] = useState(false)
  /** Whether the last trace found soft shading and so drew gradients unasked (Logo and Poster). */
  const [shadedNow, setShadedNow] = useState(false)
  /** How soft the image's edges measured (`edgeBlur`), the image it was asked for, and the asking. */
  const [blurOf, setBlurOf] = useState<{ source: Source; px: number } | null>(null)
  const blurAsked = useRef<Source | null>(null)
  const askBlur = useRef(() => {})
  // Measured on the image as given (or as cleaned up), never enlarged: enlarging alone softens edges.
  const smoothable = canSmooth(settings.preset)
  // Measured in the worker, asked for when a trace comes back and once per image: it is only a hint,
  // takes long enough to stall the page, and must not hold up a preview.
  askBlur.current = () => {
    if (!smoothable || !base || blurAsked.current === base) return
    const pixels = blurPixels(base, maxTraceEdge(settings.preset))
    if (!pixels) return
    const asked = (blurAsked.current = base)
    void client.blur(pixels.rgba, pixels.width, pixels.height).then((res) => {
      if (res?.type === 'blur') setBlurOf({ source: asked, px: res.px })
      // Dropped (a newer image's took its place, or the worker restarted): the next trace asks again.
      else if (blurAsked.current === asked) blurAsked.current = null
    })
  }
  const blurry = smoothable && !!base && blurOf?.source === base && blurOf.px > BLURRY

  useEffect(() => {
    if (!traceSource) return
    const source = traceSource
    // An SVG opened to edit isn't traced: its own shapes are the drawing.
    if (source.svg) {
      setTrace(source.svg.trace)
      setTraceCount((n) => n + 1)
      setStatus({ kind: 'opened' })
      return
    }
    // A result that lands after this effect has moved on (another image, settings, or none) is dropped.
    let live = true
    const timer = setTimeout(async () => {
      const maxEdge = maxTraceEdge(settings.preset)
      const upscale = settings.preset !== 'pixel'
      let cached = pixelCache.current
      const fine = finerFor(settings)
      if (!cached || cached.source !== source || cached.maxEdge !== maxEdge || cached.upscale !== upscale || cached.fine !== fine) {
        cached = { source, maxEdge, upscale, fine, pixels: pixelsOf(source, maxEdge, upscale, fine) }
        pixelCache.current = cached
      }
      const { rgba, width, height } = cached.pixels
      setStatus({ kind: 'tracing' })
      // Text drawn as type is painted out of what's traced, so it isn't drawn twice.
      let traced = rgba
      if (traceText.length) paintOut((traced = rgba.slice()), width, height, traceText, width / source.bitmap.width)
      const res = await client.trace(traced, width, height, toTraceOptions(settings, cached.pixels.upscale))
      if (!res || !live) return // superseded by a newer request, or the image was closed
      askBlur.current()
      if (symmetryOf.current !== cached.pixels) {
        // Once per set of pixels, not per trace: settings don't change the answer.
        // Asked after the trace, so detection never delays the first preview.
        const pixels = (symmetryOf.current = cached.pixels)
        // The last answer was for other pixels (cropped, turned, cleaned): not this trace's until this one's is in.
        setDetected(null)
        void client.symmetry(rgba, width, height).then((res) => {
          if (symmetryOf.current !== pixels) return
          // Dropped (the worker restarted) or failed: the next trace asks again.
          if (res?.type !== 'symmetry') return void (symmetryOf.current = null)
          const found = likelyAxis(res.found)
          setDetected(found)
          onSymmetryRef.current(found)
        })
      }
      if (res.type === 'error') setStatus({ kind: 'error', message: res.message })
      else if (res.type === 'traced') {
        try {
          setTrace(withText(parseTrace(res.svg), traceText, source.bitmap.width))
          setTracedWith(settings)
          setSmoothedNow(res.smoothed)
          setShadedNow(res.shaded)
          setTraceCount((n) => n + 1)
          setStatus({ kind: 'done', ms: res.ms })
          onTracedRef.current(source)
        } catch (error) {
          setStatus({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
        }
      }
    }, 120)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [client, traceSource, traceText, settings])

  /** Put the last image's trace away, before another opens. */
  const reset = useCallback(() => {
    // A trace still running for it stops, rather than finish for an image that's gone.
    client.cancel('trace')
    symmetryOf.current = null // and its symmetry, still being looked for, isn't this one's
    setTrace(null)
    // The last image's error or "Traced in" isn't about this one.
    setStatus({ kind: 'idle' })
    setDetected(null)
  }, [client])
  return { trace, tracedWith, traceCount, status, stage: traceStage, symmetry: detected, smoothed: smoothedNow, shaded: shadedNow, blurry, reset }
}
