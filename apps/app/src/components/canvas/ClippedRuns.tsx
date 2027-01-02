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
  // Nothing cropped: the shapes straight, each by its own key, so one changing places doesn't draw the rest again.
  if (!ids.size) return paths.map(children)
  const kept = new Map<string, number>()
  /** A run keeps its elements (and a drag's hold on one) while shapes come and go in it, and while copies are dragged out of it. */
  const keyOf = (r: (typeof runs)[number]) => {
    const kind = r.clip ? `${r.paths[0].id.endsWith('-was') ? 'was-' : ''}${r.clip.group}` : 'plain'
    kept.set(kind, (kept.get(kind) ?? -1) + 1)
    return `${kind}-${kept.get(kind)}`
  }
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
        <Fragment key={keyOf(r)}>{inside(r.clip, r.paths.map(children))}</Fragment>
      ))}
    </>
  )
}
