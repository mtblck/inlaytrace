/** The second step, when a setting asks for it: background removal, upscaling and finding text, in the AI worker. */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PrepStage } from '../../engine/prep'
import type { PrepClient } from '../../engine/prepClient'
import { canSetText, ownPaletteOf, type Settings } from '../../engine/presets'
import type { TextRun } from '../../engine/text/match'
import { isDetailTool, type CleanupOp } from '../../lib/cleanup'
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
export function prepMessage(message: string, stage: PrepStage) {
  if (/fetch|network|load failed/i.test(message))
    return `Couldn’t download ${DOWNLOAD[stage]}. Check your connection, then try again.`
  return message
}
/** The pass with upscaling failed, so the trace on screen, of the image without it, stays: the message says so. */
export function upscaleFailed(message: string, stage: PrepStage) {
  const download = 'Couldn’t download the upscaling model.'
  if (message.startsWith(download)) return `Couldn’t download the upscaling model, so this is traced without upscaling.${message.slice(download.length)}`
  return stage === 'upscale' ? `Upscaling failed, so this is traced without it. ${message}` : `${message} This is traced without upscaling.`
}

type PrepRaw = { key: string; source: Source; rgba: Uint8ClampedArray; width: number; height: number; text: TextRun[] }
type PrepStatus = { key: string; stage: PrepStage; done: number; total: number }

/**
 * A small image's 4× upscale is slow (half a minute or more), so it runs
 * behind a trace of the image as it is: that trace shows at once, and the
 * upscaled image's takes its place when it's ready. If upscaling fails, the
 * first trace stays. When anything has been edited (`hold`), the first trace
 * stays too, and `sharper` swaps it in when asked.
 *
 * `showsTraced`: the image on screen is the one that was prepared, not one Clean up has changed since.
 */
export function usePrepared(prepClient: PrepClient, source: Source | null, base: Source | null, ops: CleanupOp[], settings: Settings, showsTraced: boolean, hold = false) {
  // `text`: lines found in the image, drawn as type (recognise text), in the prepared image's pixels.
  // The worker's results as they came back (`raws`, by the steps they ran), then the one traced with the mask strokes laid over it (`prepared`, keyed by both).
  const raws = useRef(new Map<string, PrepRaw>())
  const [, setRawCount] = useState(0)
  const [prepared, setPrepared] = useState<{ key: string; mask: string; source: Source; text: TextRun[] } | null>(null)
  const [prepStatus, setPrepStatus] = useState<PrepStatus | null>(null)
  const [prepError, setPrepError] = useState<{ key: string; message: string; stage: PrepStage } | null>(null)
  /** Upscaled copies whose trace has been taken in place of the first one: the copies, so one made again is asked about again. */
  const [taken, setTaken] = useState<PrepRaw[]>([])
  /** Bumped by Try again: the same steps run once more. */
  const [attempt, setAttempt] = useState(0)
  const stageRef = useRef<PrepStage>('background')
  // Background removal and 4× upscaling run before tracing, in a worker of
  // their own, and give a prepared copy of the image that's traced (and
  // compared against) instead. Upscaling only applies to small images.
  // Recognising text finds lines to draw as type; the tracer gets the image
  // with them painted out.
  const wantUpscale = settings.aiUpscale && !!base && Math.max(base.bitmap.width, base.bitmap.height) < UPSCALE_BELOW
  const wantText = settings.recogniseText && canSetText(settings.preset) && !!base && !base.svg
  const keyOf = (upscale: boolean) => `${base!.url}|${settings.removeBackground}|${settings.removeBackground && settings.ignoreHoles}|${upscale}|${wantText}`
  const prepKey = base && (settings.removeBackground || wantUpscale || wantText) ? keyOf(wantUpscale) : null
  /** The same steps without upscaling, traced while it runs; null when there are none (the image as it is is traced). */
  const quickKey = wantUpscale && (settings.removeBackground || wantText) ? keyOf(false) : null
  useEffect(() => {
    const source = base
    const todo = [quickKey, prepKey].filter((k): k is string => !!k && !raws.current.has(k))
    if (!source || !todo.length) {
      // No steps, or back to copies already made: stop anything still running for another one.
      prepClient.stop()
      setPrepStatus(null)
      setPrepError(null)
      return
    }
    let live = true
    setPrepError(null)
    const native = pixelsOf(source, Infinity, false)
    void (async () => {
      for (const key of todo) {
        const upscale = wantUpscale && key === prepKey
        const first: PrepStage = settings.removeBackground ? 'background' : upscale ? 'upscale' : 'textData'
        stageRef.current = first
        setPrepStatus({ key, stage: first, done: 0, total: 0 })
        const r = await prepClient.prepare(native.rgba, native.width, native.height, { background: settings.removeBackground, ignoreHoles: settings.ignoreHoles, upscale, text: wantText }, (stage, done, total) => {
          stageRef.current = stage
          if (live) setPrepStatus({ key, stage, done, total })
        })
        if (!live || !r) return
        if (r instanceof Error) {
          setPrepStatus(null)
          setPrepError({ key, message: prepMessage(r.message, stageRef.current), stage: stageRef.current })
          return
        }
        // Keeps the last few of this image's, so switching a step back and forth doesn't run it again,
        // and never the other copy this image's trace needs.
        for (const k of raws.current.keys()) if (!k.startsWith(`${source.url}|`)) raws.current.delete(k)
        const spare = [...raws.current.keys()].find((k) => k !== quickKey && k !== prepKey)
        if (raws.current.size >= 4 && spare) raws.current.delete(spare)
        raws.current.set(key, { key, source, rgba: r.rgba, width: r.width, height: r.height, text: r.text })
        // Background removal, upscaling or text recognition finished: once per image.
        if (key === prepKey) track('ai_cleanup', source.name)
        setRawCount((n) => n + 1)
      }
      setPrepStatus(null)
    })()
    return () => {
      live = false
    }
    // Settings other than the steps don't change what's prepared.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, prepKey, quickKey, prepClient, attempt])
  const fullRaw = prepKey ? raws.current.get(prepKey) : undefined
  // The upscaled image's trace takes the first one's place as it arrives, unless the shapes are edited by then.
  const held = wantUpscale && !!fullRaw && !taken.includes(fullRaw)
  const take = () => fullRaw && setTaken((t) => [...t.slice(-3), fullRaw])
  useEffect(() => {
    if (held && !hold) take()
    // `take` only reads fullRaw, which `held` follows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held, hold])
  /** The trace is of the image without upscaling: it runs behind, failed, or is held. */
  const interim = wantUpscale && (!fullRaw || held)
  /** What's traced from the AI steps: their result, or while a small image is upscaled (or if that fails), the same steps without it. */
  const raw = interim ? (quickKey ? raws.current.get(quickKey) : undefined) : fullRaw
  // The Keep and Remove strokes over the mask (#204): the traced list's, so they apply on leaving Clean up, like its other changes.
  // Written out once per list, not per render: strokes make it long.
  // Detail strokes aren't background removal's: painting one doesn't make a new image to trace.
  const maskKey = useMemo(() => (settings.removeBackground && ops.some((o) => o.kind === 'mask' && !isDetailTool(o.tool)) ? JSON.stringify(ops.filter((o) => o.kind !== 'mask' || !isDetailTool(o.tool))) : ''), [settings.removeBackground, ops])
  useEffect(() => {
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
  }, [raw, maskKey])
  const preparedNow = raw && prepared?.key === raw.key && prepared.mask === maskKey ? prepared : null
  /**
   * What gets traced: the prepared image when a step is on (none until it's ready), else the (cleaned) original.
   * While a small image is upscaled, the original, or its copy from the other steps.
   */
  const traceSource = !prepKey || (interim && !quickKey) ? base : (preparedNow?.source ?? null)
  const foundText = wantText && preparedNow ? preparedNow.text : NO_TEXT
  /** Background removal's mask for Clean up to show and paint over, while the image it was made from is the one on screen. */
  const cleanMask = settings.removeBackground && raw && showsTraced ? raw : null
  // Tracing to your own colours: text set as type takes the nearest of them too.
  const ownKey = ownPaletteOf(settings)?.join() ?? ''
  const traceText = useMemo(() => {
    const own = ownKey ? ownKey.split(',') : null
    return own && foundText.length ? foundText.map((r) => ({ ...r, fill: nearestColor(r.fill, own) })) : foundText
  }, [foundText, ownKey])
  const status = prepStatus && (prepStatus.key === prepKey || prepStatus.key === quickKey) ? prepStatus : null
  const error = prepError && (prepError.key === prepKey || prepError.key === quickKey) ? prepError : null
  /** The pass with upscaling failed, and the trace without it stays. */
  const upscaleError = !!error && interim && error.key === prepKey
  return {
    traceSource,
    traceText,
    /** The lines set as type, once text has been looked for. */
    text: wantText && preparedNow ? preparedNow.text : null,
    mask: cleanMask,
    /** The step running, and whether it runs behind a trace already on screen (upscaling). */
    status: status && { stage: status.stage, done: status.done, total: status.total, behind: wantUpscale && status.key === prepKey && (!quickKey || raws.current.has(quickKey)) },
    error: error && (upscaleError ? upscaleFailed(error.message, error.stage) : error.message),
    /** Whether no trace comes until the error is dealt with: not when upscaling failed, since the trace without it stays. */
    errorBlocks: !!error && !upscaleError,
    /** The upscaled image is ready but its trace is held, as there are edits: this takes it. */
    sharper: held && hold ? take : null,
    /** Run the steps again after an error. */
    retry: () => setAttempt((n) => n + 1),
  }
}
