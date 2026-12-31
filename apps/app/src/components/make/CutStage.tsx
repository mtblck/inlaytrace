/** The Laser cut card's material preview on a wide screen or a phone: the cut lines burned into a sheet of the material, in place of the trace. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { MATERIALS } from 'inlaytrace/experimental'
import { cutPreviewSize, drawCut, pageOfDrawing, sheetMm } from '../../make/cutPreview'
import { drawableOf } from '../../lib/exportSvg'
import { pageSize } from '../../lib/sticker'
import { convert } from '../../lib/exportSize'
import type { Workspace } from '../../state/useWorkspace'

export function CutStage({ doc, edits, sticker, size, jobs }: Workspace) {
  const material = jobs.cutOn
  const ref = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  const drawing = useMemo(() => (doc ? drawableOf({ doc, edits, sticker }) : null), [doc, edits, sticker])
  const sheet = doc ? pageSize(size, doc, sticker?.box) : null
  const { width: w, height: h } = cutPreviewSize(drawing ? pageOfDrawing(drawing) : { x: 0, y: 0, width: 1, height: 1 }, 1600)
  const sheetW = sheet?.width
  const sheetH = sheet?.height
  const unit = sheet?.unit
  useEffect(() => {
    if (!drawing || material === 'off' || sheetW == null || sheetH == null || !unit) return
    const t = setTimeout(() => {
      const ctx = ref.current?.getContext('2d')
      if (!ctx) return
      try {
        drawCut(ctx, drawing, { width: sheetW, height: sheetH, unit }, material, w, h)
        setFailed(false)
      } catch {
        setFailed(true)
      }
    }, 150)
    return () => clearTimeout(t)
  }, [drawing, material, sheetW, sheetH, unit, w, h])
  if (!drawing || !sheet || material === 'off') return null
  const label = MATERIALS[material].label
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[var(--c-mat)] p-[calc(var(--ruler)+1.4rem)_2rem_2rem]" data-cut-stage="">
      <p className="num shrink-0 text-[12px] text-[var(--c-on-mat)]">
        {label}, {Math.round(sheetMm(sheet))} × {Math.round(convert(sheet.height, sheet.unit, 'mm'))} mm
      </p>
      <canvas ref={ref} width={w} height={h} className="block min-h-0 w-full flex-1 object-contain" role="img" aria-label={`Preview of the cut on ${label.toLowerCase()}`} data-cut-preview="" />
      <p role="status" className="shrink-0 text-[12px] text-[var(--c-on-mat)]">
        {failed ? 'The preview couldn’t be drawn; the download still works.' : ''}
      </p>
    </div>
  )
}
