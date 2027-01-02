/** Whether a freehand stroke ends where it began. Apart from lib/pencil.ts, which brings the curve fitting, as the canvas asks on every move. */
import type { Pt } from './pathdata'

/** Ends this near on screen (pixels) close the path, as Illustrator's do. */
export const CLOSE_PX = 15

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
export const trackLength = (pts: Pt[]) => pts.reduce((n, p, i) => n + (i ? dist(pts[i - 1], p) : 0), 0)

/** Its ends meet, and it went far enough round to be a shape (`unit` SVG units to a screen pixel). */
export const closes = (track: Pt[], unit: number) => track.length > 2 && dist(track[0], track[track.length - 1]) <= CLOSE_PX * unit && trackLength(track) > 4 * CLOSE_PX * unit
