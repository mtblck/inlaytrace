/**
 * A WOFF (version 1) font as the plain TrueType/OpenType file inside it.
 *
 * resvg reads only ttf, otf and ttc, and the only fonts in this repo are the
 * WOFFs the app matches text against (apps/app/public/models/fonts/). Unwrapping
 * one is a table directory and a zlib stream per table, so `npm run score:detail`
 * can draw its test card's text with a font that is the same on every machine.
 */
import { inflateSync } from 'node:zlib'

export function woffToSfnt(woff) {
  if (woff.length < 44 || woff.toString('latin1', 0, 4) !== 'wOFF') throw new Error('Not a WOFF 1 font.')
  const flavor = woff.readUInt32BE(4)
  const count = woff.readUInt16BE(12)
  const tables = []
  for (let i = 0; i < count; i++) {
    const at = 44 + i * 20
    const offset = woff.readUInt32BE(at + 4)
    const packed = woff.readUInt32BE(at + 8)
    const length = woff.readUInt32BE(at + 12)
    const body = woff.subarray(offset, offset + packed)
    const data = packed < length ? inflateSync(body) : body
    if (data.length !== length) throw new Error(`WOFF table ${woff.toString('latin1', at, at + 4)} is ${data.length} bytes, not ${length}.`)
    tables.push({ tag: woff.subarray(at, at + 4), checksum: woff.readUInt32BE(at + 16), data })
  }
  const head = 12 + count * 16
  const sizes = tables.map((t) => (t.data.length + 3) & ~3)
  const out = Buffer.alloc(head + sizes.reduce((a, b) => a + b, 0))
  let entrySelector = 0
  while (2 ** (entrySelector + 1) <= count) entrySelector++
  const searchRange = 16 * 2 ** entrySelector
  out.writeUInt32BE(flavor, 0)
  out.writeUInt16BE(count, 4)
  out.writeUInt16BE(searchRange, 6)
  out.writeUInt16BE(entrySelector, 8)
  out.writeUInt16BE(count * 16 - searchRange, 10)
  let at = head
  tables.forEach((t, i) => {
    t.tag.copy(out, 12 + i * 16)
    out.writeUInt32BE(t.checksum, 12 + i * 16 + 4)
    out.writeUInt32BE(at, 12 + i * 16 + 8)
    out.writeUInt32BE(t.data.length, 12 + i * 16 + 12)
    t.data.copy(out, at)
    at += sizes[i]
  })
  return out
}
