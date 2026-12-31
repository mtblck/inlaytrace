/**
 * The Stencil card's view on a wide screen or a phone: the sheet with its cut-outs and bridges, in place of the trace.
 * Worked out on the page (paper.js wants a canvas), a moment after the last change: a photo's many shapes take a second or two.
 */
import { useEffect, useId, useRef, useState } from 'react'
import { cutPreviewSize } from '../../make/cutPreview'
import { serializePath } from '../../lib/pathdata'
import { convert } from '../../lib/exportSize'
import { nothingToCut, type StencilShape } from '../../make/stencil'
import type { Workspace } from '../../state/useWorkspace'

/** A clear plastic stencil sheet's tint, on the mat. */
const SHEET = '#e8eef0'

export function StencilStage({ doc, edits, size, jobs, exportable }: Workspace) {
  const ref = useRef<HTMLCanvasElement>(null)
  const captionId = useId()
  const [shape, setShape] = useState<StencilShape | null>(null)
  const [failed, setFailed] = useState(false)
  const o = jobs.stencil
  const inks = edits.inks
  const { width: sw, height: sh, unit } = size
  const { tiled } = jobs
  useEffect(() => {
    // Not while a trace is on its way: the card's own settings re-trace the drawing first.
    if (!doc || !exportable) return
    let gone = false
    const t = setTimeout(async () => {
      try {
        const { stencilFor } = await import('../../make/stencilRun')
        const made = await stencilFor(doc, inks, { width: sw, height: sh, unit }, o, tiled)
        if (!gone) {
          setShape(made)
          setFailed(false)
        }
      } catch {
        if (!gone) {
          // No stale stencil beside the message.
          setShape(null)
          setFailed(true)
        }
      }
    }, 400)
    return () => {
      gone = true
      clearTimeout(t)
    }
  }, [doc, inks, sw, sh, unit, o, tiled, exportable])
  const { width: w, height: h } = cutPreviewSize(shape?.sheet ?? { x: 0, y: 0, width: 1, height: 1 }, 1600)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx || !shape) return
    const k = w / shape.sheet.width
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = SHEET
    ctx.fillRect(0, 0, w, h)
    ctx.setTransform(k, 0, 0, k, -shape.sheet.x * k, -shape.sheet.y * k)
    if (shape.cut.length) {
      // What is cut shows the mat through it.
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fill(new Path2D(serializePath(shape.cut)))
      ctx.globalCompositeOperation = 'source-over'
    }
  }, [shape, w, h])
  if (!doc) return null
  const mmW = shape ? convert(size.width, size.unit, 'mm') * (shape.sheet.width / doc.width) : 0
  const mmH = shape ? (mmW * shape.sheet.height) / shape.sheet.width : 0
  const counts = shape ? (shape.islands ? `${shape.islands} ${shape.islands === 1 ? 'middle' : 'middles'} held by ${shape.bridges} ${shape.bridges === 1 ? 'bridge' : 'bridges'}` : 'nothing to bridge') : ''
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[var(--c-mat)] p-[calc(var(--ruler)+1.4rem)_2rem_2rem]" data-stencil-stage="">
      <p id={captionId} className="num shrink-0 text-[12px] text-[var(--c-on-mat)]">
        {shape && exportable ? `Stencil, ${Math.round(mmW)} × ${Math.round(mmH)} mm, ${counts}` : 'Stencil'}
      </p>
      <div className="flex min-h-0 w-full flex-1 items-center justify-center">
        <canvas ref={ref} width={w} height={h} className="block max-h-full max-w-full object-contain" role="img" aria-label="Preview of the stencil: the sheet with the cut parts open" aria-describedby={captionId} data-stencil-preview="" />
      </div>
      <p role="status" className="shrink-0 text-[12px] text-[var(--c-on-mat)]">
        {failed ? 'The stencil couldn’t be worked out. If this keeps happening, check the connection and try again.' : !shape || !exportable ? 'Cutting the stencil…' : !shape.cut.length ? nothingToCut(shape, o.cut) : ''}
      </p>
    </div>
  )
}
