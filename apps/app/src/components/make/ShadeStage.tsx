/**
 * The Plotter shading card: the canvas shows the photo drawn in the file's
 * strokes, on paper, in place of the trace, which it doesn't use. Drawn at the
 * preview's own pixels (the same strokes, scaled), a moment after the options
 * stop changing.
 */
import { useEffect, useRef, useState } from 'react'
import { pixelsAt } from '../../make/engrave'
import { scaledGrid, shadeGrid, shadeStrokes, SHADE_STYLES } from '../../make/shade'
import type { Workspace } from '../../state/useWorkspace'

/** The preview's most pixels across. */
const MOST = 1600

// The photo at the grid's pixels, kept while only the style or tone changes.
let kept: { bitmap: ImageBitmap; key: string; data: ImageData } | null = null

export function ShadeStage({ source, jobs }: Workspace) {
  const o = jobs.shade
  const ref = useRef<HTMLCanvasElement>(null)
  const [note, setNote] = useState('')
  const bitmap = source && !source.svg ? source.bitmap : null
  const g = bitmap ? shadeGrid(o, bitmap.width, bitmap.height) : null
  const shown = g ? scaledGrid(g, Math.min(1, MOST / Math.max(g.pw, g.ph))) : null
  const w = shown?.pw ?? 1
  const h = shown?.ph ?? 1
  useEffect(
    () => () => {
      kept = null
    },
    [bitmap],
  )
  useEffect(() => {
    if (!bitmap) return
    const t = setTimeout(() => {
      const ctx = ref.current?.getContext('2d')
      if (!ctx) return
      try {
        const full = shadeGrid(o, bitmap.width, bitmap.height)
        const grid = scaledGrid(full, Math.min(1, MOST / Math.max(full.pw, full.ph)))
        const key = `${grid.pw} ${grid.ph}`
        if (kept?.bitmap !== bitmap || kept.key !== key) kept = { bitmap, key, data: pixelsAt(bitmap, grid.pw, grid.ph) }
        const path = shadeStrokes(kept.data, o, grid)
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, w, h)
        if (path) {
          ctx.strokeStyle = '#1b1b1b'
          ctx.lineWidth = grid.pen
          ctx.lineCap = 'round'
          ctx.lineJoin = 'round'
          ctx.stroke(new Path2D(path.d))
        }
        setNote(path ? '' : 'Nothing to draw: the photo is all white at these settings. Lower the brightness or raise the contrast.')
      } catch {
        setNote('The preview couldn’t be drawn.')
      }
    }, 200)
    return () => clearTimeout(t)
  }, [bitmap, o, w, h])
  if (!bitmap || !g) return null
  const style = SHADE_STYLES.find((s) => s.id === o.style) ?? SHADE_STYLES[0]
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[var(--c-mat)] p-[calc(var(--ruler)+1.4rem)_2rem_2rem]" data-shade-stage="">
      <p className="num shrink-0 text-[12px] text-[var(--c-on-mat)]">
        {style.label}, {Math.round(g.mmW)} × {Math.round(g.mmH)} mm
      </p>
      <canvas ref={ref} width={w} height={h} className="block min-h-0 w-full flex-1 object-contain" role="img" aria-label={`Preview: the photo drawn in pen strokes, ${style.label.toLowerCase()}, ${Math.round(g.mmW)} by ${Math.round(g.mmH)} mm`} data-shade-preview="" />
      <p role="status" className="shrink-0 text-[12px] text-[var(--c-on-mat)]">
        {note}
      </p>
    </div>
  )
}
