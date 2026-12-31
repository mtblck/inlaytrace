/**
 * The 3D print card's keychain plate (make/print3d/model.ts): the art's
 * outline grown 2 mm, in one piece, with a ring to hang it by.
 *
 * Art in pieces (a logo and a wordmark apart) would grow into separate
 * plates, so the gaps are closed first: grown by a wider and wider margin
 * and shrunk back, until the plate is one piece. The ring goes on the
 * plate's top edge above the art's middle, low enough to meet the plate
 * there, and high enough that its hole clears the plate on either side; art
 * that dips in the middle (a heart) gets it on its highest point instead.
 */
import { distanceTo, signedDistance, type Field } from './contour'
import { pieces } from './masks'

export const KEYCHAIN = {
  /** How far the plate reaches past the art. */
  border: 2,
  /** The ring's outer radius and its hole's. */
  ring: 4.5,
  hole: 2.2,
  /** How far the ring reaches into the plate, and how far its hole stays above it. */
  overlap: 2,
  clear: 0.4,
}

/** The gaps closed in turn (mm) before a keychain gives up on one plate. */
const CLOSINGS = [KEYCHAIN.border, 4, 7, 12, 20]

export const APART = 'The art’s pieces are too far apart to share one keychain: open it in Edit shapes and move them closer, or remove the ones that stand apart.'

/** The plate as a field in mm, above zero inside: `clean` grown by the border, its gaps closed until it is one piece. Throws when it can't be. */
function plateField(clean: Uint8Array, w: number, h: number, cell: number): Float32Array {
  const near = distanceTo(clean, w, h)
  for (const r of CLOSINGS) {
    let v: Float32Array
    if (r === KEYCHAIN.border) {
      v = signedDistance(clean, w, h)
      for (let i = 0; i < v.length; i++) v[i] = KEYCHAIN.border - v[i] * cell
    } else {
      // Grown by r, then shrunk by r less the border: the gaps under 2r close, and the plate still reaches the border past the art.
      const grown = new Uint8Array(w * h)
      for (let i = 0; i < grown.length; i++) grown[i] = near[i] * cell <= r ? 1 : 0
      v = signedDistance(grown, w, h)
      for (let i = 0; i < v.length; i++) v[i] = -v[i] * cell - (r - KEYCHAIN.border)
    }
    const on = new Uint8Array(w * h)
    for (let i = 0; i < on.length; i++) on[i] = v[i] > 0 ? 1 : 0
    if (pieces(on, w, h) === 1) return v
  }
  throw new Error(APART)
}

/** The ring's center in mm: above the middle of `clean`, or above the plate's highest point when the middle dips. */
export function ringAt(v: Float32Array, clean: Uint8Array, w: number, h: number, cell: number) {
  // The plate's first row in each column, in mm from the top.
  const tops = new Float32Array(w).fill(Infinity)
  for (let i = 0; i < w; i++)
    for (let j = 0; j < h; j++)
      if (v[j * w + i] > 0) {
        tops[i] = (j + 0.5) * cell
        break
      }
  let x0 = w
  let x1 = -1
  for (let k = 0; k < clean.length; k++)
    if (clean[k]) {
      const x = k % w
      if (x < x0) x0 = x
      if (x > x1) x1 = x
    }
  const range = (mid: number, r: number, pick: (a: number, b: number) => number) => {
    let out = NaN
    for (let i = Math.max(0, mid - Math.ceil(r / cell)); i <= Math.min(w - 1, mid + Math.ceil(r / cell)); i++) if (tops[i] !== Infinity) out = Number.isNaN(out) ? tops[i] : pick(out, tops[i])
    return out
  }
  const place = (mid: number) => {
    // Where the ring meets the plate (its lowest point near the middle), and the highest the plate comes under the hole.
    const meet = range(mid, 1, Math.max)
    const under = range(mid, KEYCHAIN.hole + 0.5, Math.min)
    return { x: (mid + 0.5) * cell, y: Math.min(meet - KEYCHAIN.ring + KEYCHAIN.overlap, under - KEYCHAIN.hole - KEYCHAIN.clear), fits: meet - under <= KEYCHAIN.ring - KEYCHAIN.hole - KEYCHAIN.clear - 1 }
  }
  const middle = place(Math.round((x0 + x1) / 2))
  if (middle.fits) return middle
  // The highest point, the one nearest the middle where several tie.
  let best = -1
  for (let i = 0; i < w; i++) if (tops[i] !== Infinity && (best < 0 || tops[i] < tops[best] - 1e-6 || (Math.abs(tops[i] - tops[best]) < 1e-6 && Math.abs(i - (x0 + x1) / 2) < Math.abs(best - (x0 + x1) / 2)))) best = i
  return place(best)
}

/** The plate with its ring, as a field over the grid. Throws when the art's pieces are too far apart for one plate. */
export function keychainField(clean: Uint8Array, w: number, h: number, cell: number): Field {
  const v = plateField(clean, w, h, cell)
  const ring = ringAt(v, clean, w, h, cell)
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const d = Math.hypot((i + 0.5) * cell - ring.x, (j + 0.5) * cell - ring.y)
      v[j * w + i] = Math.min(Math.max(v[j * w + i], KEYCHAIN.ring - d), d - KEYCHAIN.hole)
    }
  return { w, h, v }
}
