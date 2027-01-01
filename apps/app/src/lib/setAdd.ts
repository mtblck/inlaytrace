/** What adding files to a set (ADR 0019) takes and says: loads when files are first added to one (state/useImageSet.ts). */
import { cannotOpen, isSvgFile } from './fileKind'

/** The most images a set holds: each is its file and an SVG, and a zip of a hundred is already a lot to check. */
export const SET_LIMIT = 100

/**
 * Of `files`, the images a set can take, given `held` already in it (the
 * image on screen counts, when it would join), and a line saying what was
 * left out and why, or null when nothing was.
 */
export function planAdd(files: File[], held: number): { taken: File[]; note: string | null } {
  const svgs = files.filter((f) => isSvgFile(f, f.name)).length
  const images = files.filter((f) => !isSvgFile(f, f.name) && !cannotOpen(f, f.name))
  const room = Math.max(0, SET_LIMIT - held)
  const taken = images.slice(0, room)
  const why = [
    images.length > room && `a set holds up to ${SET_LIMIT} images`,
    svgs > 0 && `SVGs are already vectors: open one on its own to edit it`,
    files.length - svgs - images.length > 0 && `only images can be traced`,
  ].filter(Boolean)
  const left = files.length - taken.length
  return { taken, note: left ? `${left} ${left === 1 ? 'file was' : 'files were'} left out: ${why.join('; ')}.` : null }
}
