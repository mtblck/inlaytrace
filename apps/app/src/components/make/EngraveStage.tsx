/** The Engrave card on a wide screen: the canvas shows the engraving on its material, in place of the trace, which it doesn't use. */
import { MATERIALS } from 'inlaytrace/experimental'
import { EngravePreview } from './EngravePreview'
import { clampNum } from '../../make/engrave'
import type { Workspace } from '../../state/useWorkspace'

export function EngraveStage({ source, jobs }: Workspace) {
  const o = jobs.engrave
  if (!source || source.svg) return null
  const wide = clampNum(o.width, 5, 2000)
  const tall = Math.round((wide * source.bitmap.height) / source.bitmap.width)
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[var(--c-mat)] p-[calc(var(--ruler)+1.4rem)_2rem_2rem]" data-engrave-stage="">
      <p className="num shrink-0 text-[12px] text-[var(--c-on-mat)]">
        {MATERIALS[o.material].label}, {Math.round(wide)} × {tall} mm
      </p>
      <EngravePreview bitmap={source.bitmap} o={o} most={1600} className="block min-h-0 w-full flex-1 object-contain" />
    </div>
  )
}
