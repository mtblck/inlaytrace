/**
 * Image files to pixels for the command line. PNGs are decoded here with
 * Node's own zlib (png.mjs), so the package keeps no dependencies; JPEG, WebP
 * and anything else go through sharp when it's installed next to inlaytrace,
 * and the error says so when it isn't.
 */
import { decodePng, isPng } from './png.mjs'

let sharpLoaded

async function loadSharp() {
  sharpLoaded ??= import('sharp').then(
    (m) => m.default,
    () => null,
  )
  return sharpLoaded
}

/** Whether a file's bytes are an SVG (or other XML): text starting with `<`, an `<svg` in its first few KB. */
export function isSvg(bytes) {
  const head = Buffer.from(bytes.subarray(0, 4096)).toString('utf8').replace(/^﻿/, '').trimStart()
  return head.startsWith('<') && /<svg[\s>]/i.test(head)
}

/** RGBA pixels from an image file's bytes. `name` is for messages. Throws with a message fit to print. */
export async function decodeImage(bytes, name) {
  try {
    if (isPng(bytes)) return decodePng(bytes)
  } catch (e) {
    if (!e.interlaced) throw e
    return decodeWithSharp(bytes, 'an interlaced PNG')
  }
  return decodeWithSharp(bytes, name)
}

async function decodeWithSharp(bytes, name) {
  const sharp = await loadSharp()
  if (!sharp) throw new Error(`${name} isn't a PNG. For JPEG, WebP and other formats, install sharp next to inlaytrace (npm install sharp), or convert it to PNG.`)
  // rotate() with no angle turns a phone photo upright by its EXIF orientation.
  const { data, info } = await sharp(bytes).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}
