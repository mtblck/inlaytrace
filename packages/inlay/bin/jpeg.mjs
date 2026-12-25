/**
 * A JPEG decoder for the command line, so the package needs no dependencies: 8-bit baseline and progressive files,
 * in gray or color, turned upright by their EXIF orientation. Its arithmetic is libjpeg's (the accurate integer
 * inverse DCT, the "fancy" chroma upsampling and the integer color conversion), so the pixels are the ones sharp and
 * the browsers give: a cheaper upsampling would put blocks of color along every edge, and the trace would follow them.
 *
 * CMYK, 12-bit, lossless and arithmetic-coded files are rare, and left to sharp (`error.unsupported`).
 * Embedded color profiles are not applied: colors are read as sRGB.
 */

export const isJpeg = (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff

const unsupported = (what) => Object.assign(new Error(`${what} JPEGs need sharp`), { unsupported: what })
const TRUNCATED = 'the JPEG is truncated'

/** Where each coefficient goes in its 8 × 8 block, in the order they are stored; the extra 16 catch a corrupt run past the end. */
const ZIGZAG = new Uint8Array([
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52,
  45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63, 63, 63, 63, 63, 63, 63, 63, 63, 63, 63, 63, 63, 63, 63, 63, 63,
])

/** A JPEG as RGBA, upright. */
export function decodeJpeg(b) {
  const quant = []
  const dc = []
  const ac = []
  let frame = null
  let restart = 0
  let orientation = 1
  let adobe = -1
  let jfif = false
  let scans = 0
  let pos = 2
  for (;;) {
    // The next marker: anything before it is padding or junk.
    while (pos < b.length && b[pos] !== 0xff) pos++
    while (pos < b.length && b[pos] === 0xff) pos++
    if (pos >= b.length) throw new Error(TRUNCATED)
    const marker = b[pos++]
    if (marker === 0xd9) break
    if (marker === 0 || marker === 1 || (marker >= 0xd0 && marker <= 0xd8)) continue
    if (pos + 2 > b.length) throw new Error(TRUNCATED)
    const length = b.readUInt16BE(pos)
    const body = b.subarray(pos + 2, pos + length)
    if (length < 2 || body.length < length - 2) throw new Error(TRUNCATED)
    pos += length
    if (marker === 0xdb) readQuant(body, quant)
    else if (marker === 0xc4) readHuffman(body, dc, ac)
    else if (marker === 0xdd) restart = body.readUInt16BE(0)
    else if (marker === 0xe0) jfif ||= body.toString('latin1', 0, 5) === 'JFIF\0'
    else if (marker === 0xe1) orientation = exifOrientation(body) ?? orientation
    else if (marker === 0xee && body.length >= 12 && body.toString('latin1', 0, 5) === 'Adobe') adobe = body[11]
    else if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (frame) throw new Error('the JPEG has two images in one')
      frame = readFrame(body, marker === 0xc2)
    } else if (marker === 0xcc || (marker > 0xc8 && marker <= 0xcf)) throw unsupported('arithmetic-coded')
    else if (marker >= 0xc3 && marker <= 0xc7) throw unsupported('lossless')
    else if (marker === 0xda) {
      if (!frame) throw new Error('the JPEG has no image header')
      pos = readScan(b, pos, body, frame, dc, ac, restart)
      scans++
    }
  }
  if (!frame || !scans) throw new Error('the JPEG has no image')
  const planes = frame.components.map((c) => upsample(samplesOf(c, quant), c, frame))
  const ids = String.fromCharCode(...frame.components.map((c) => c.id))
  const rgb = adobe === 0 || (adobe < 0 && !jfif && ids === 'RGB')
  return upright(toRgba(planes, frame.width, frame.height, rgb), orientation)
}

// ---- Headers ------------------------------------------------------------------

function readQuant(body, quant) {
  for (let p = 0; p < body.length; ) {
    const wide = body[p] >> 4
    const table = (quant[body[p++] & 15] = new Uint16Array(64))
    if (p + (wide ? 128 : 64) > body.length) throw new Error('the JPEG has a bad quantization table')
    for (let k = 0; k < 64; k++, p += wide ? 2 : 1) table[ZIGZAG[k]] = wide ? body.readUInt16BE(p) : body[p]
  }
}

/** Codes of up to this many bits are looked up in one step. */
const LOOK = 9

/**
 * Huffman tables: `fast[next LOOK bits]` is (code length << 8 | value) for a short code, 0 for a longer one, which is
 * found by comparing with the largest code of each length (`max`, left-aligned to 16 bits).
 */
function readHuffman(body, dc, ac) {
  for (let p = 0; p < body.length; ) {
    const head = body[p]
    const counts = body.subarray(p + 1, p + 17)
    const total = counts.reduce((a, n) => a + n, 0)
    const values = body.subarray(p + 17, p + 17 + total)
    if (counts.length < 16 || values.length < total || total > 256) throw new Error('the JPEG has a bad Huffman table')
    p += 17 + total
    const fast = new Uint16Array(1 << LOOK)
    const max = new Int32Array(18).fill(-1)
    const offset = new Int32Array(17)
    let code = 0
    let k = 0
    for (let len = 1; len <= 16; len++) {
      offset[len] = k - code
      if (code + counts[len - 1] > 1 << len) throw new Error('the JPEG has a bad Huffman table')
      for (let i = 0; i < counts[len - 1]; i++, code++, k++)
        if (len <= LOOK) fast.fill((len << 8) | values[k], code << (LOOK - len), (code + 1) << (LOOK - len))
      max[len] = counts[len - 1] ? (code << (16 - len)) - 1 : -1
      code <<= 1
    }
    ;(head >> 4 ? ac : dc)[head & 15] = { fast, max, offset, values }
  }
}

/** The most pixels read, as sharp caps them by default: a header can claim any size. */
const MOST_PIXELS = 0x3fff ** 2

function readFrame(body, progressive) {
  if (body[0] !== 8) throw unsupported(`${body[0]}-bit`)
  const height = body.readUInt16BE(1)
  const width = body.readUInt16BE(3)
  const n = body[5]
  if (!width || !height) throw new Error('the JPEG has no size in its header')
  if (width * height > MOST_PIXELS) throw new Error(`the JPEG is too large (${width} × ${height} pixels)`)
  if (n === 4) throw unsupported('CMYK')
  if ((n !== 1 && n !== 3) || body.length < 6 + 3 * n) throw new Error(`the JPEG has ${n} channels`)
  const components = Array.from({ length: n }, (_, i) => ({ id: body[6 + i * 3], h: body[7 + i * 3] >> 4, v: body[7 + i * 3] & 15, tq: body[8 + i * 3] }))
  if (components.some((c) => c.h < 1 || c.h > 4 || c.v < 1 || c.v > 4)) throw new Error('the JPEG has bad sampling factors')
  const hMax = Math.max(...components.map((c) => c.h))
  const vMax = Math.max(...components.map((c) => c.v))
  const mcusX = Math.ceil(width / (8 * hMax))
  const mcusY = Math.ceil(height / (8 * vMax))
  for (const c of components) {
    // Its own size, the blocks that cover it, and the blocks stored (whole MCUs).
    c.width = Math.ceil((width * c.h) / hMax)
    c.height = Math.ceil((height * c.v) / vMax)
    c.blocksX = Math.ceil(c.width / 8)
    c.blocksY = Math.ceil(c.height / 8)
    c.stride = mcusX * c.h
    c.rows = mcusY * c.v
  }
  return { width, height, progressive, components, hMax, vMax, mcusX, mcusY }
}

/** The EXIF orientation (1–8) in an APP1 segment, or null. */
function exifOrientation(body) {
  if (body.length < 14 || body.toString('latin1', 0, 6) !== 'Exif\0\0') return null
  const t = body.subarray(6)
  const little = t.toString('latin1', 0, 2) === 'II'
  const u16 = (p) => (p + 2 > t.length ? 0 : little ? t.readUInt16LE(p) : t.readUInt16BE(p))
  const ifd = little ? t.readUInt32LE(4) : t.readUInt32BE(4)
  const count = u16(ifd)
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12
    if (entry + 12 > t.length) return null
    if (u16(entry) !== 0x0112) continue
    const o = u16(entry + 8)
    return o >= 1 && o <= 8 ? o : null
  }
  return null
}

// ---- Entropy-coded data ---------------------------------------------------------

/** Reads bits from a scan, dropping the 0 stuffed after each 0xFF byte. At a marker it gives zeros, as libjpeg does. */
class Bits {
  constructor(data, pos) {
    this.data = data
    this.pos = pos
    this.hold = 0
    this.count = 0
  }
  fill() {
    while (this.count <= 16) {
      let byte = 0
      if (this.pos >= this.data.length) throw new Error(TRUNCATED)
      const v = this.data[this.pos]
      if (v !== 0xff) {
        byte = v
        this.pos++
      } else {
        // 0xFF 0 is a 0xFF in the data; 0xFF and anything else is the marker that ends it.
        if (this.pos + 1 >= this.data.length) throw new Error(TRUNCATED)
        if (this.data[this.pos + 1] === 0) {
          byte = v
          this.pos += 2
        }
      }
      this.hold = ((this.hold << 8) | byte) & 0xffffff
      this.count += 8
    }
  }
  /** The next `n` bits (0 to 16) as a number. */
  read(n) {
    if (n === 0) return 0
    if (this.count < n) this.fill()
    this.count -= n
    return (this.hold >> this.count) & ((1 << n) - 1)
  }
  /** A coefficient's value from its `n` magnitude bits. */
  signed(n) {
    const v = this.read(n)
    return n && v < 1 << (n - 1) ? v - (1 << n) + 1 : v
  }
  symbol(table) {
    if (this.count < 16) this.fill()
    const next = (this.hold >> (this.count - 16)) & 0xffff
    const quick = table.fast[next >> (16 - LOOK)]
    if (quick) {
      this.count -= quick >> 8
      return quick & 255
    }
    for (let len = LOOK + 1; len <= 16; len++) {
      if (next > table.max[len]) continue
      this.count -= len
      return table.values[(next >> (16 - len)) + table.offset[len]]
    }
    throw new Error('the JPEG has a bad Huffman code')
  }
  /** Drop what is left of the byte and pass the restart marker, if that is what comes next. */
  restart() {
    this.hold = this.count = 0
    const d = this.data
    let p = this.pos
    while (p + 1 < d.length && !(d[p] === 0xff && d[p + 1] !== 0 && d[p + 1] !== 0xff)) p++
    if (p + 1 >= d.length) throw new Error(TRUNCATED)
    if (d[p + 1] >= 0xd0 && d[p + 1] <= 0xd7) p += 2
    this.pos = p
  }
}

/** Reads one scan's coefficients into its components' `coefs`, and returns where the data after it starts. */
function readScan(b, pos, body, frame, dc, ac, restart) {
  const n = body[0]
  const parts = []
  for (let i = 0; i < n; i++) {
    const c = frame.components.find((x) => x.id === body[1 + i * 2])
    if (!c) throw new Error('the JPEG names a channel it doesn’t have')
    const tables = body[2 + i * 2]
    // Made at its first scan, so nothing is sized from the header of a file with no image in it.
    c.coefs ??= new Int16Array(c.stride * c.rows * 64)
    parts.push({ c, dc: dc[tables >> 4], ac: ac[tables & 15], pred: 0 })
  }
  if (!n) throw new Error('the JPEG has an empty scan')
  const from = body[1 + n * 2]
  const to = body[2 + n * 2]
  const high = body[3 + n * 2] >> 4
  const low = body[3 + n * 2] & 15
  if (frame.progressive && (from > to || to > 63 || (from && n > 1))) throw new Error('the JPEG has a bad scan')
  const bits = new Bits(b, pos)
  const state = { run: 0 }
  const decode = !frame.progressive
    ? baseline
    : from === 0
      ? high ? dcRefine : dcFirst
      : high ? acRefine : acFirst
  const needsDc = !frame.progressive || (from === 0 && !high)
  const needsAc = !frame.progressive || from > 0
  if (parts.some((p) => (needsDc && !p.dc) || (needsAc && !p.ac))) throw new Error('the JPEG is missing a Huffman table')
  // One channel alone is stored block by block; several, MCU by MCU, each with its own few blocks.
  const alone = n === 1 ? parts[0].c : null
  const across = alone ? alone.blocksX : frame.mcusX
  const total = across * (alone ? alone.blocksY : frame.mcusY)
  for (let i = 0; i < total; i++) {
    if (restart && i && i % restart === 0) {
      bits.restart()
      state.run = 0
      for (const p of parts) p.pred = 0
    }
    const x = i % across
    const y = (i / across) | 0
    if (alone) decode(bits, parts[0], alone.coefs, (y * alone.stride + x) * 64, from, to, low, state)
    else
      for (const p of parts)
        for (let v = 0; v < p.c.v; v++) for (let h = 0; h < p.c.h; h++) decode(bits, p, p.c.coefs, ((y * p.c.v + v) * p.c.stride + x * p.c.h + h) * 64, from, to, low, state)
  }
  return bits.pos
}

function baseline(bits, part, coefs, at) {
  part.pred += bits.signed(bits.symbol(part.dc) & 15)
  coefs[at] = part.pred
  for (let k = 1; k < 64; k++) {
    const rs = bits.symbol(part.ac)
    const s = rs & 15
    if (!s) {
      if (rs !== 0xf0) return
      k += 15
      continue
    }
    k += rs >> 4
    coefs[at + ZIGZAG[k]] = bits.signed(s)
  }
}

// A progressive file sends the DC, then bands of the AC, each first without its `low` lowest bits, then one bit more a scan.
function dcFirst(bits, part, coefs, at, from, to, low) {
  part.pred += bits.signed(bits.symbol(part.dc) & 15)
  coefs[at] = part.pred << low
}

function dcRefine(bits, part, coefs, at, from, to, low) {
  if (bits.read(1)) coefs[at] |= 1 << low
}

function acFirst(bits, part, coefs, at, from, to, low, state) {
  if (state.run) return void state.run--
  for (let k = from; k <= to; k++) {
    const rs = bits.symbol(part.ac)
    const r = rs >> 4
    const s = rs & 15
    if (s) {
      k += r
      coefs[at + ZIGZAG[k]] = bits.signed(s) << low
    } else if (r === 15) k += 15
    else {
      // This block and the next 2^r - 1 + (r more bits) are done.
      state.run = (1 << r) - 1 + bits.read(r)
      return
    }
  }
}

function acRefine(bits, part, coefs, at, from, to, low, state) {
  const bit = 1 << low
  /** One more bit of a coefficient already known not to be zero. */
  const refine = (i) => {
    if (bits.read(1) && !(coefs[i] & bit)) coefs[i] += coefs[i] >= 0 ? bit : -bit
  }
  let k = from
  if (!state.run)
    for (; k <= to; k++) {
      const rs = bits.symbol(part.ac)
      let r = rs >> 4
      let value = 0
      if (rs & 15) value = bits.read(1) ? bit : -bit
      else if (r < 15) {
        state.run = (1 << r) + bits.read(r)
        break
      }
      // Skips r coefficients still zero, refining the others on the way.
      for (; k <= to; k++) {
        const i = at + ZIGZAG[k]
        if (coefs[i]) refine(i)
        else if (--r < 0) break
      }
      if (value && k <= to) coefs[at + ZIGZAG[k]] = value
    }
  if (state.run) {
    for (; k <= to; k++) if (coefs[at + ZIGZAG[k]]) refine(at + ZIGZAG[k])
    state.run--
  }
}

// ---- Coefficients to pixels -------------------------------------------------------

/** A component's samples, `stride * 8` wide: its blocks dequantized and transformed. */
function samplesOf(c, quant) {
  const q = quant[c.tq]
  if (!q) throw new Error('the JPEG is missing a quantization table')
  if (!c.coefs) throw new Error(TRUNCATED)
  const wide = c.stride * 8
  const out = new Uint8ClampedArray(wide * c.rows * 8)
  const work = new Int32Array(64)
  for (let y = 0; y < c.blocksY; y++) for (let x = 0; x < c.blocksX; x++) idct(c.coefs, (y * c.stride + x) * 64, q, work, out, y * 8 * wide + x * 8, wide)
  c.coefs = null
  return out
}

/**
 * The inverse DCT of Loeffler, Ligtenberg and Moschytz in 13-bit fixed point, step for step as libjpeg's accurate
 * integer one (jidctint.c), so it rounds the same way. Columns first, kept with 2 extra bits, then rows.
 */
function idct(coefs, at, q, work, out, to, wide) {
  for (let pass = 0; pass < 2; pass++) {
    const cols = pass === 0
    const step = cols ? 8 : 1
    const shift = cols ? 11 : 18
    const half = 1 << (shift - 1)
    for (let i = 0; i < 8; i++) {
      const p = cols ? i : i * 8
      const s = (k) => (cols ? coefs[at + p + k * 8] * q[p + k * 8] : work[p + k])
      const s0 = s(0), s1 = s(1), s2 = s(2), s3 = s(3), s4 = s(4), s5 = s(5), s6 = s(6), s7 = s(7)
      const e = (s2 + s6) * 4433
      const e2 = e - s6 * 15137
      const e3 = e + s2 * 6270
      const e0 = (s0 + s4) * 8192
      const e1 = (s0 - s4) * 8192
      const a0 = e0 + e3, a3 = e0 - e3, a1 = e1 + e2, a2 = e1 - e2
      const z5 = (s7 + s3 + s5 + s1) * 9633
      const z1 = (s7 + s1) * -7373
      const z2 = (s5 + s3) * -20995
      const z3 = (s7 + s3) * -16069 + z5
      const z4 = (s5 + s1) * -3196 + z5
      const o0 = s7 * 2446 + z1 + z3
      const o1 = s5 * 16819 + z2 + z4
      const o2 = s3 * 25172 + z2 + z3
      const o3 = s1 * 12299 + z1 + z4
      const r = [a0 + o3, a1 + o2, a2 + o1, a3 + o0, a3 - o0, a2 - o1, a1 - o2, a0 - o3]
      if (cols) for (let k = 0; k < 8; k++) work[p + k * step] = (r[k] + half) >> shift
      else for (let k = 0; k < 8; k++) out[to + i * wide + k] = ((r[k] + half) >> shift) + 128
    }
  }
}

/**
 * A component at the image's full size. Halved chroma is interpolated as libjpeg does by default: each new sample is
 * 3 parts the nearest and 1 part the next nearest, each way it was halved. Any other ratio repeats samples.
 */
function upsample(samples, c, { width, height, hMax, vMax }) {
  const from = c.stride * 8
  const rx = hMax / c.h
  const ry = vMax / c.v
  if (rx === 1 && ry === 1 && from === width) return samples
  const out = new Uint8ClampedArray(width * height)
  const smooth = c.width > 2
  const last = c.width - 1
  for (let y = 0; y < height; y++) {
    const o = y * width
    const row = Math.min(c.height - 1, Math.floor(y / ry)) * from
    // The next nearest row: the one above for the upper of the two rows it makes, the one below for the lower.
    const other = ry === 2 ? Math.min(c.height - 1, Math.max(0, (y >> 1) + (y & 1 ? 1 : -1))) * from : row
    if (rx === 1 && ry === 2) {
      const bias = y & 1 ? 2 : 1
      for (let x = 0; x < width; x++) out[o + x] = (samples[row + x] * 3 + samples[other + x] + bias) >> 2
    } else if (rx === 2 && ry <= 2 && smooth) {
      // Both ways, the row's own mix first, at 4 times its size; one way, just the row.
      const at = ry === 2 ? (i) => samples[row + i] * 3 + samples[other + i] : (i) => samples[row + i]
      const [left, right, shift] = ry === 2 ? [8, 7, 4] : [1, 2, 2]
      for (let x = 0; x < width; x++) {
        const i = x >> 1
        const near = at(i)
        const next = i === 0 && !(x & 1) ? near : i === last && x & 1 ? near : at(x & 1 ? i + 1 : i - 1)
        out[o + x] = (near * 3 + next + (x & 1 ? right : left)) >> shift
      }
    } else for (let x = 0; x < width; x++) out[o + x] = samples[row + Math.floor(x / rx)]
  }
  return out
}

function toRgba(planes, width, height, rgb) {
  const n = width * height
  const data = new Uint8ClampedArray(n * 4)
  const [a, b, c] = planes
  for (let i = 0, o = 0; i < n; i++, o += 4) {
    data[o + 3] = 255
    if (!b || rgb) {
      data[o] = a[i]
      data[o + 1] = b ? b[i] : a[i]
      data[o + 2] = c ? c[i] : a[i]
      continue
    }
    // YCbCr, in 16-bit fixed point.
    const cb = b[i] - 128
    const cr = c[i] - 128
    data[o] = a[i] + ((91881 * cr + 32768) >> 16)
    data[o + 1] = a[i] + ((-22554 * cb - 46802 * cr + 32768) >> 16)
    data[o + 2] = a[i] + ((116130 * cb + 32768) >> 16)
  }
  return { data, width, height }
}

/** Turned and flipped as the EXIF orientation says the picture is to be shown. */
function upright(image, orientation) {
  if (orientation === 1) return image
  const { data, width: w, height: h } = image
  const turned = orientation > 4
  const width = turned ? h : w
  const height = turned ? w : h
  const from = new Uint32Array(data.buffer)
  const out = new Uint32Array(from.length)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      // Where this pixel is in the file.
      const [u, v] = turned ? [y, x] : [x, y]
      const sx = orientation === 2 || orientation === 3 || orientation === 7 || orientation === 8 ? w - 1 - u : u
      const sy = orientation === 3 || orientation === 4 || orientation === 6 || orientation === 7 ? h - 1 - v : v
      out[y * width + x] = from[sy * w + sx]
    }
  return { data: new Uint8ClampedArray(out.buffer), width, height }
}
