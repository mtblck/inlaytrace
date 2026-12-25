/** Whether files are being dragged over the page, for the drop outline. */
import { useEffect, useState } from 'react'

export function useDragOver() {
  const [dragOver, setDragOver] = useState(false)
  // The drop outline goes on Escape, a click or a plain mouse move (the drag ended somewhere we never heard about,
  // such as a file dragged in and back out of the window, or dropped on another app).
  useEffect(() => {
    if (!dragOver) return
    const clear = () => setDragOver(false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && clear()
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', clear)
    window.addEventListener('pointermove', clear)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('pointerdown', clear)
      window.removeEventListener('pointermove', clear)
      window.removeEventListener('blur', clear)
    }
  }, [dragOver])

  return [dragOver, setDragOver] as const
}
