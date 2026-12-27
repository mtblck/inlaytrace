/** The second step, when a setting asks for it: background removal, upscaling and finding text, in the AI worker. */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PrepStage } from '../../engine/prep'
import type { PrepClient } from '../../engine/prepClient'
import { canSetText, ownPaletteOf, type Settings } from '../../engine/presets'
import type { TextRun } from '../../engine/text/match'
import type { CleanupOp } from '../../lib/cleanup'
import { nearestColor } from '../../lib/colors'
import { pixelsOf, UPSCALE_BELOW, type Source } from '../../lib/image'
import { track } from '../../lib/track'

const NO_TEXT: TextRun[] = []

/** What each step downloads, for an error that says which download failed. */
const DOWNLOAD: Record<PrepStage, string> = {
  runtime: 'the AI runtime',
  background: 'the background model',
  upscale: 'the upscaling model',
  textData: 'the text recognition data',
  text: 'the fonts',
}
/** The worker's error in words for the person: a failed download says what and how to retry, not "Failed to fetch". */
export function prepMessage(message: string, stage: PrepStage | null) {
  if (/failed to fetch|networkerror|load failed|network|fetch/i.test(message))
    return `Couldn’t download ${DOWNLOAD[stage ?? 'runtime']}. Check your connection, then try again.`
  return message
}

/** `showsTraced`: the image on screen is the one that was prepared, not one Clean up has changed since. */
export function usePrepared(prepClient: PrepClient, source: Source | null, base: Source | null, ops: CleanupOp[], settings: Settings, showsTraced: boolean) {
  // `text`: lines found in the image, drawn as type (recognise text), in the prepared image's pixels.
  // The worker's result as it came back (`prepRaw`), then with the mask strokes laid over it (`prepared`, keyed by both).
  type PrepRaw = { key: string; source: Source; rgba: Uint8ClampedArray; width: number; height: number; text: TextRun[] }
  const [prepRaw, setPrepRaw] = useState<PrepRaw | null>(null)
  const prepRawRef = useRef<PrepRaw | null>(null)
  const [prepared, setPrepared] = useState<{ key: string; mask: string; source: Source; text: TextRun[] } | null>(null)
  const [prepStatus, setPrepStatus] = useState<{ stage: PrepStage; done: number; total: number } | null>(null)
  const [prepError, setPrepError] = useState<string | null>(null)
  /** Bumped by Try again: the same steps run once more. */
  const [attempt, setAttempt] = useState(0)
  const stageRef = useRef<PrepStage | null>(null)
  // Background removal and 4× upscaling run before tracing, in a worker of
  // their own, and give a prepared copy of the image that's traced (and
  // compared against) instead. Upscaling only applies to small images.
  // Recognising text finds lines to draw as type; the tracer gets the image
  // with them painted out.
  const wantUpscale = settings.aiUpscale && !!base && Math.max(base.bitmap.width, base.bitmap.height) < UPSCALE_BELOW
  const wantText = settings.recogniseText && canSetText(settings.preset) && !!base && !base.svg
  const prepKey = base && (settings.removeBackground || wantUpscale || wantText) ? `${base.url}|${settings.removeBackground}|${settings.removeBackground && settings.ignoreHoles}|${wantUpscale}|${wantText}` : null
  useEffect(() => {
    const source = base
    if (!source || !prepKey) {
      prepClient.stop()
      setPrepStatus(null)
      setPrepError(null)
      return
    }
    if (prepRawRef.current?.key === prepKey) {
      // Back to a copy already made: stop anything still running for another one.
      prepClient.stop()
      setPrepStatus(null)
      setPrepError(null)
      return
    }
    let live = true
    setPrepError(null)
    stageRef.current = null
    setPrepStatus({ stage: settings.removeBackground ? 'background' : wantUpscale ? 'upscale' : 'textData', done: 0, total: 0 })
    const native = pixelsOf(source, Infinity, false)
    void prepClient
      .prepare(native.rgba, native.width, native.height, { background: settings.removeBackground, ignoreHoles: settings.ignoreHoles, upscale: wantUpscale, text: wantText }, (stage, done, total) => {
        stageRef.current = stage
        if (live) setPrepStatus({ stage, done, total })
      })
      .then(async (r) => {
        if (!live || !r) return
        if (r instanceof Error) {
          setPrepStatus(null)
          setPrepError(prepMessage(r.message, stageRef.current))
          return
        }
        prepRawRef.current = { key: prepKey, source, rgba: r.rgba, width: r.width, height: r.height, text: r.text }
        // Background removal, upscaling or text recognition finished: once per image.
        track('ai_cleanup', source.name)
        setPrepRaw(prepRawRef.current)
        setPrepStatus(null)
      })
    return () => {
      live = false
    }
    // Settings other than the steps don't change what's prepared.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, prepKey, prepClient, attempt])
  // The Keep and Remove strokes over the mask (#204): the traced list's, so they apply on leaving Clean up, like its other changes.
  // Written out once per list, not per render: strokes make it long.
  const maskKey = useMemo(() => (settings.removeBackground && ops.some((o) => o.kind === 'mask') ? JSON.stringify(ops) : ''), [settings.removeBackground, ops])
  useEffect(() => {
    const raw = prepRaw
    if (!raw || !source) return
    let live = true
    void (async () => {
      const rgba = maskKey ? (await import('../../lib/cleanupRun')).withMaskStrokes(raw.rgba, raw.width, raw.height, source, ops) : raw.rgba
      const img = new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, raw.width, raw.height)
      const canvas = new OffscreenCanvas(raw.width, raw.height)
      canvas.getContext('2d')!.putImageData(img, 0, 0)
      const [bitmap, blob] = await Promise.all([createImageBitmap(img), canvas.convertToBlob({ type: 'image/png' })])
      if (!live) return void bitmap.close()
      setPrepared((prev) => {
        if (prev) URL.revokeObjectURL(prev.source.url)
        return { key: raw.key, mask: maskKey, source: { ...raw.source, url: URL.createObjectURL(blob), bitmap }, text: raw.text }
      })
    })()
    return () => {
      live = false
    }
    // maskKey names the strokes (and the list they're carried through).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prepRaw, maskKey])
  const preparedNow = prepared?.key === prepKey && prepared.mask === maskKey ? prepared : null
  /** What gets traced: the prepared image when a step is on (none until it's ready), else the (cleaned) original. */
  const traceSource = prepKey ? (preparedNow?.source ?? null) : base
  const foundText = wantText && preparedNow ? preparedNow.text : NO_TEXT
  /** Background removal's mask for Clean up to show and paint over, while the image it was made from is the one on screen. */
  const cleanMask = settings.removeBackground && prepRaw?.key === prepKey && showsTraced ? prepRaw : null
  // Tracing to your own colours: text set as type takes the nearest of them too.
  const ownKey = ownPaletteOf(settings)?.join() ?? ''
  const traceText = useMemo(() => {
    const own = ownKey ? ownKey.split(',') : null
    return own && foundText.length ? foundText.map((r) => ({ ...r, fill: nearestColor(r.fill, own) })) : foundText
  }, [foundText, ownKey])
  return {
    traceSource,
    traceText,
    /** The lines set as type, once text has been looked for. */
    text: wantText && preparedNow ? preparedNow.text : null,
    mask: cleanMask,
    status: prepStatus,
    error: prepError,
    /** Run the steps again after an error. */
    retry: () => setAttempt((n) => n + 1),
  }
}
