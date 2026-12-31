/** Which files open, by type or by their name's ending: checked before an image is read (image.ts), or anything is discarded for it. */

/** What opens. AVIF and HEIC only where the browser itself reads them (HEIC: Safari); TIFF through tiff.ts. */
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp', 'image/svg+xml', 'image/avif', 'image/heic', 'image/heif', 'image/tiff']
/** The endings of the kinds many systems have no type for: they give the file none. */
const ENDINGS: Record<string, string> = { svg: 'image/svg+xml', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif', hif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff' }
/** For a file input's `accept`: the types, and the newer kinds' endings, for a file dialog that doesn't know their types. */
export const ACCEPTED = [...TYPES, '.avif', '.heic', '.heif', '.tif', '.tiff']

/** The file with its type, from its name's ending where the system gave none: a saved session keeps its name without one. */
export function typed(file: Blob, name: string): Blob {
  const type = file.type || ENDINGS[/\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? '']
  return !type || type === file.type ? file : file.slice(0, file.size, type)
}

/** An SVG, by its type or its name's ending: already a vector, so a set of images leaves it out. */
export const isSvgFile = (file: Blob, name: string) => typed(file, name).type === 'image/svg+xml'

/** A file's kind in plain words, for an error: "a text file", not "text/plain"; else its name's ending. */
function kindOf(type: string, name: string) {
  if (type === 'application/pdf') return 'a PDF'
  if (type === 'application/zip' || type === 'application/x-zip-compressed') return 'a zip file'
  const top = type.split('/')[0]
  if (top === 'text') return 'a text file'
  if (top === 'video') return 'a video'
  if (top === 'audio') return 'a sound file'
  const ending = /\.([^./]+)$/.exec(name)?.[1].toLowerCase()
  if (ending) return `${/^[aefhilmnorsx]/.test(ending) ? 'an' : 'a'} .${ending} file`
  return top === 'image' ? 'an image kind Inlay can’t open' : 'a file of an unknown kind'
}

/** Why this file can't be opened, or null when it may be: checked before anything is discarded for it. */
export function cannotOpen(given: Blob, name = 'image'): string | null {
  const { type } = typed(given, name)
  return type === 'image/svg+xml' || TYPES.includes(type) ? null : `That’s ${kindOf(type, name)}. Open a PNG, JPG, WebP, AVIF, HEIC, TIFF, GIF, BMP or SVG.`
}
