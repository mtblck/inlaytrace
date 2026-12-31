/** "Too thin to cut" (thinParts.ts) off the page: a big drawing's check takes a few hundred milliseconds, which would hold up the editing. */
import { thinParts } from './thinParts'
import type { Drawable } from '../lib/vectorExport'

self.onmessage = (e: MessageEvent<{ id: number; drawing: Drawable; least: number }>) => {
  const { id, drawing, least } = e.data
  try {
    ;(self as unknown as Worker).postMessage({ id, found: thinParts(drawing, least) })
  } catch {
    ;(self as unknown as Worker).postMessage({ id, failed: true })
  }
}
