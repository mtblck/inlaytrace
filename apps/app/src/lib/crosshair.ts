/**
 * The keyboard crosshair that stands in for the pointer (#223): an arrow key moves it
 * a fixed distance on screen at every zoom, 8 px, or 40 with Shift.
 */
export function arrowStep(e: { key: string; shiftKey: boolean }): { dx: number; dy: number } | null {
  const d = e.shiftKey ? 40 : 8
  const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0
  const dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0
  return dx || dy ? { dx, dy } : null
}

/** `v` kept between 0 and `max`. */
export const clampTo = (v: number, max: number) => Math.min(max, Math.max(0, v))
