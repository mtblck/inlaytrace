/** The Laser cut card's material preview on a wide screen or a phone: the cut lines burned into a sheet of the material, in place of the trace. */
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { MATERIALS } from 'inlaytrace/experimental'
import { cutPreviewSize, drawCut, forgetCutPreview, pageOfDrawing, sheetMm } from '../../make/cutPreview'
import { drawableOf } from '../../lib/exportSvg'
import { useFlatDoc } from '../../lib/flat'
import { pageSize } from '../../lib/sticker'
import { convert } from '../../lib/exportSize'
import type { Workspace } from '../../state/useWorkspace'

export function CutStage({ doc: whole, edits, sticker, size, jobs }: Workspace) {
  const { flat: doc } = useFlatDoc(whole, true)
  const material = jobs.cutOn
  const kerf = jobs.cut.kerf
  const ref = useRef<HTMLCanvasElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const captionId = useId()
  const [failed, setFailed] = useState(false)
  /** The room the canvas has, in device pixels: it draws only what shows. */
  const [box, setBox] = useState<{ width: number; height: number } | null>(null)
  useEffect(() => {
    const el = boxRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => {
      const dpr = window.devicePixelRatio || 1
      setBox({ width: Math.round(e.contentRect.width * dpr), height: Math.round(e.contentRect.height * dpr) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => forgetCutPreview, [])
  const drawing = useMemo(() => (doc ? drawableOf({ doc, edits, sticker }) : null), [doc, edits, sticker])
  const sheet = doc ? pageSize(size, doc, sticker?.box) : null
  const { width: w, height: h } = cutPreviewSize(drawing ? pageOfDrawing(drawing) : { x: 0, y: 0, width: 1, height: 1 }, 1600, box ?? undefined)
  const sheetW = sheet?.width
  const sheetH = sheet?.height
  const unit = sheet?.unit
  useEffect(() => {
    if (!drawing || material === 'off' || sheetW == null || sheetH == null || !unit) return
    const t = setTimeout(() => {
      const ctx = ref.current?.getContext('2d')
      if (!ctx) return
      try {
        drawCut(ctx, drawing, { width: sheetW, height: sheetH, unit }, material, w, h, kerf)
        setFailed(false)
      } catch {
        setFailed(true)
      }
    }, 150)
    return () => clearTimeout(t)
  }, [drawing, material, sheetW, sheetH, unit, w, h, kerf])
  if (!drawing || !sheet || material === 'off') return null
  const label = MATERIALS[material].label
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[var(--c-mat)] p-[calc(var(--ruler)+1.4rem)_2rem_2rem]" data-cut-stage="">
      <p id={captionId} className="num shrink-0 text-[12px] text-[var(--c-on-mat)]">
        {label}, {Math.round(sheetMm(sheet))} × {Math.round(convert(sheet.height, sheet.unit, 'mm'))} mm
      </p>
      <div ref={boxRef} className="flex min-h-0 w-full flex-1 items-center justify-center">
        <canvas ref={ref} width={w} height={h} className="block max-h-full max-w-full object-contain" role="img" aria-label={`Preview of the cut on ${label.toLowerCase()}`} aria-describedby={captionId} data-cut-preview="" />
      </div>
      <p role="status" className="shrink-0 text-[12px] text-[var(--c-on-mat)]">
        {failed ? 'The preview couldn’t be drawn; the download still works.' : ''}
      </p>
    </div>
  )
}
