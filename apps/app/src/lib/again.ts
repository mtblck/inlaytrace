/**
 * Transform Again: the last move, scale, turn, flip or copy, ready to do once
 * more, as Illustrator's ⌘D. On the same shapes it's the very same transform,
 * so turns go on round one point and copies land evenly spaced; on other
 * shapes it's taken about the same place in their box (its middle, a corner).
 */
import type { Command } from './commands'
import type { Pt } from './pathdata'
import { apply, type Affine, type Box } from './transform'

/** What was done last: a command as it is, or a transform with the shapes and the box it was done to. */
export type Last = { command: Command } | { by: Affine; ids: string[]; box: Box }

/** The middle first: a flat line's is also on its box's edge. */
const THIRDS = [0.5, 0, 1]
const placeIn = (b: Box, u: number, v: number): Pt => ({ x: b.x + u * b.w, y: b.y + v * b.h })

/** The command that does `last` again to the shapes `ids`, in `box`. */
export function againOn(last: Last, ids: string[], box: Box | null): Command {
  if ('command' in last) return last.command
  const { by } = last
  const same = ids.length === last.ids.length && ids.every((id) => last.ids.includes(id))
  const moves = by.a === 1 && by.b === 0 && by.c === 0 && by.d === 1
  if (same || moves || !box) return { kind: 'transform', by }
  // The place in its box the transform left where it was, and the same place in this one.
  for (const v of THIRDS)
    for (const u of THIRDS) {
      const was = placeIn(last.box, u, v)
      const now = apply(by, was)
      if (Math.hypot(now.x - was.x, now.y - was.y) > 1e-6 * (1 + last.box.w + last.box.h)) continue
      const at = placeIn(box, u, v)
      return { kind: 'transform', by: { ...by, e: at.x - by.a * at.x - by.c * at.y, f: at.y - by.b * at.x - by.d * at.y } }
    }
  return { kind: 'transform', by }
}
