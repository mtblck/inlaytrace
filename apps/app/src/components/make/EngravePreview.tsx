/** The Engrave card's preview on the canvas (EngraveStage): the burn on the material, redrawn a moment after the options stop changing. */
import { useEffect, useRef, useState } from 'react'
import { MATERIALS } from 'inlaytrace/experimental'
import { drawEngraving, forgetEngravePreview, previewSize } from '../../make/engravePreview'
import type { EngraveOptions } from '../../make/options'

export function EngravePreview({ bitmap, o, most, className }: { bitmap: ImageBitmap; o: EngraveOptions; most: number; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  const { width: w, height: h } = previewSize(o, bitmap.width, bitmap.height, most)
  useEffect(() => forgetEngravePreview, [bitmap])
  useEffect(() => {
    const t = setTimeout(() => {
      const ctx = ref.current?.getContext('2d')
      if (!ctx) return
      try {
        drawEngraving(ctx, bitmap, o, w, h)
        setFailed(false)
      } catch {
        setFailed(true)
      }
    }, 150)
    return () => clearTimeout(t)
  }, [bitmap, o, w, h])
  return (
    <>
      <canvas ref={ref} width={w} height={h} className={className} role="img" aria-label={`Preview of the engraving on ${MATERIALS[o.material].label.toLowerCase()}`} data-engrave-preview="" />
      <p role="status" className="shrink-0 text-[12px] text-[var(--c-on-mat)]">
        {failed ? 'The preview couldn’t be drawn; the download still works.' : ''}
      </p>
    </>
  )
}
