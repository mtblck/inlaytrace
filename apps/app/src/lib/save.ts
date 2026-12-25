/** Handing files to the browser, and the optimizer when it has to run on this thread. */
import { SVGO } from '../engine/svgo'
import { track } from './track'

/** Safari's canvas limit, the smallest of the browsers': anything larger fails to draw. */
export const MAX_PNG_PIXELS = 16_777_216

/** Download a file, and count it. */
export function save(blob: Blob, name: string) {
  track('downloaded')
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

let svgoHere: Promise<typeof import('svgo/browser')> | undefined
/** The optimizer on this thread, for an SVG wanted before the worker has finished with it. */
export async function optimizeHere(svg: string) {
  svgoHere ??= import('svgo/browser')
  const { optimize } = await svgoHere
  return optimize(svg, SVGO).data
}
