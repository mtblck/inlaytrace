/** The canvas's shapes in paint order, those a clip mask crops drawn inside its clip (lib/mask.ts). */
import { Fragment, useMemo, type ReactNode } from 'react'
import { clipChain, clipRuns, type Clip } from '../../lib/mask'
import type { ShownPath } from './types'

/** `of` starts the clips' ids: the picture and the layer over it are separate SVGs on one page. */
export function ClippedRuns({ paths, of, children }: { paths: ShownPath[]; of: string; children: (p: ShownPath) => ReactNode }) {
  const runs = useMemo(() => clipRuns(paths), [paths])
  // Numbered rather than named by group: while a copy is dragged out, a group has two clips.
  const ids = useMemo(() => new Map([...new Set(runs.flatMap((r) => clipChain(r.clip)))].map((c, i) => [c, `clip-${of}-${i}`])), [runs, of])
  const inside = (clip: Clip | undefined, body: ReactNode): ReactNode => clipChain(clip).reduce((b, c) => <g clipPath={`url(#${ids.get(c)})`}>{b}</g>, body)
  return (
    <>
      {ids.size > 0 && (
        <defs>
          {[...ids].map(([c, id]) => (
            <clipPath key={id} id={id}>
              {c.masks.map((m) => (
                <path key={m.id} d={m.d} />
              ))}
            </clipPath>
          ))}
        </defs>
      )}
      {runs.map((r) => (
        <Fragment key={r.clip ? `${r.clip.group}-${r.paths[0].id}` : `plain-${r.paths[0].id}`}>{inside(r.clip, r.paths.map(children))}</Fragment>
      ))}
    </>
  )
}
