/**
 * Image files to pixels for the command line. PNGs and JPEGs are decoded here
 * (png.mjs, jpeg.mjs), so the package keeps no dependencies; WebP and anything
 * else go through sharp when it's installed next to inlaytrace, and the error
 * says so when it isn't.
 */
import { decodeJpeg, isJpeg } from './jpeg.mjs'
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
    if (isJpeg(bytes)) return decodeJpeg(bytes)
  } catch (e) {
    // The rare kinds the decoders here leave out.
    if (!e.interlaced && !e.unsupported && !e.tooLong) throw e
    return decodeWithSharp(bytes, `${name} is ${e.interlaced ? 'an interlaced PNG' : e.tooLong ? 'a PNG with more data than its size says' : `a JPEG of a rare kind (${e.unsupported})`}`)
  }
  return decodeWithSharp(bytes, `${name} isn't a PNG or a JPEG`)
}

/** `what`: why sharp is needed, to open the message with when it isn't there. */
async function decodeWithSharp(bytes, what) {
  const sharp = await loadSharp()
  if (!sharp) throw new Error(`${what}. Install sharp next to inlaytrace to read it (npm install sharp), or convert it to PNG.`)
  // rotate() with no angle turns a phone photo upright by its EXIF orientation.
  const { data, info } = await sharp(bytes).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}
