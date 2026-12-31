/**
 * What the Engrave and Tumbler wrap cards (make/cards.ts) keep: their options,
 * their downloads, and a download that failed, said in their panels. Engrave
 * works from the opened photo, the wrap from the drawing as it is now.
 */
import { useState } from 'react'
import { ENGRAVE_DEFAULTS, WRAP_DEFAULTS, type EngraveOptions, type WrapOptions } from '../make/options'
import type { Doc, InkEdits } from '../lib/doc'
import type { Source } from '../lib/image'
import { save } from '../lib/save'

export type MakeFiles = { engraving: () => Promise<void>; wrap: () => Promise<void> }

export function useMakeJobs(source: Source | null, drawing: { doc: Doc; inks: InkEdits; name: string } | null) {
  const [engrave, setEngrave] = useState<EngraveOptions>(ENGRAVE_DEFAULTS)
  const [wrap, setWrap] = useState<WrapOptions>(WRAP_DEFAULTS)
  const [jobError, setJobError] = useState<string | null>(null)
  const name = drawing?.name ?? source?.name ?? 'inlay'

  const attempt = async (make: () => Promise<{ blob: Blob; name: string }>) => {
    setJobError(null)
    try {
      const { blob, name } = await make()
      save(blob, name)
    } catch (error) {
      setJobError(error instanceof Error ? error.message : String(error))
    }
  }

  const files: MakeFiles = {
    engraving: () =>
      attempt(async () => {
        if (!source || source.svg) throw new Error('Engraving works from a photo or picture: open one, not an SVG.')
        // Fetched at the click, like the other formats, so the engraving code stays out of the first load.
        return (await import('../make/engrave')).engraveFile(source.bitmap, engrave, name)
      }),
    wrap: () =>
      attempt(async () => {
        if (!drawing) throw new Error('There’s no drawing to wrap yet.')
        const { wrapSvg } = await import('../make/tumbler')
        return { blob: new Blob([wrapSvg(drawing.doc, drawing.inks, wrap)], { type: 'image/svg+xml' }), name: `${name}-wrap.svg` }
      }),
  }

  return { engrave, setEngrave, wrap, setWrap, jobError, setJobError, files }
}
