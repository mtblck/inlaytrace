import { describe, expect, it } from 'vitest'
import { change, cover } from './coverage'
import { trace } from './index'
import type { Pt } from './path'

const INK = [27, 27, 40]
const PAPER = [244, 236, 216]
const SIZE = 48

const ring = (n: number, r: (i: number) => number, turn: number, x: number, y: number): Pt[] =>
  Array.from({ length: n }, (_, i) => ({ x: x + r(i) * Math.cos(turn + (i * 2 * Math.PI) / n), y: y + r(i) * Math.sin(turn + (i * 2 * Math.PI) / n) }))
const star = (r: number, turn = 0.3) => ring(10, (i) => (i % 2 ? 0.45 * r : r), turn, 24.3, 23.6)
const plus = (o: number, x = 24.3, y = 23.6): Pt[] => {
  const i = o / 3
  return [[-i, -o], [i, -o], [i, -i], [o, -i], [o, i], [i, i], [i, o], [-i, o], [-i, i], [-o, i], [-o, -i], [-i, -i]].map(([u, v]) => ({ x: x + u, y: y + v }))
}
const area = (pts: Pt[]) => Math.abs(pts.reduce((s, p, k) => s + p.x * pts[(k + 1) % pts.length].y - pts[(k + 1) % pts.length].x * p.y, 0)) / 2
const covered = (pts: Pt[]) => cover(pts, 0, 0, SIZE, SIZE).map(Math.abs)

/** A shape drawn anti-aliased in ink on paper; `noise` levels of it, as a lossy file leaves. */
function drawn(pts: Pt[], noise = 0) {
  const share = covered(pts)
  const data = new Uint8ClampedArray(SIZE * SIZE * 4)
  let seed = 5
  for (let i = 0; i < SIZE * SIZE; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    const off = noise * ((seed / 0x7fffffff) * 2 - 1)
    for (let c = 0; c < 3; c++) data[i * 4 + c] = PAPER[c] + share[i] * (INK[c] - PAPER[c]) + off
    data[i * 4 + 3] = 255
  }
  return { data, width: SIZE, height: SIZE }
}
/** How far (px) the ink's traced edge lies off the shape's, on average: the area where they differ, along its outline. */
function edgeError(pts: Pt[], noise = 0, options = {}) {
  const result = trace(drawn(pts, noise), { preset: 'logo', ...options })
  const mark = result.paths.filter((p) => p.d && !/^#[c-f]/i.test(p.fill)).map((p) => p.d)
  expect(mark).toHaveLength(1)
  const loop = polygonOf(mark[0])
  const a = covered(loop)
  const b = covered(pts)
  const round = pts.reduce((s, p, k) => s + Math.hypot(p.x - pts[(k + 1) % pts.length].x, p.y - pts[(k + 1) % pts.length].y), 0)
  return { error: a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / round, corners: loop.length }
}
/** A path of straight lines as its points. */
function polygonOf(d: string): Pt[] {
  expect(d).toMatch(/^M[^CcSsQqTtAa]*$/)
  const out: Pt[] = []
  let x = 0
  let y = 0
  for (const [, cmd, rest] of d.matchAll(/([MLHVZmlhvz])([^MLHVZmlhvz]*)/g)) {
    const n = (rest.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number)
    const by = cmd === cmd.toLowerCase()
    const C = cmd.toUpperCase()
    if (C === 'Z') continue
    for (let i = 0; i < n.length; i += C === 'H' || C === 'V' ? 1 : 2) {
      if (C === 'H') x = by ? x + n[i] : n[i]
      else if (C === 'V') y = by ? y + n[i] : n[i]
      else [x, y] = by ? [x + n[i], y + n[i + 1]] : [n[i], n[i + 1]]
      out.push({ x, y })
    }
  }
  const last = out[out.length - 1]
  if (out.length > 1 && last.x === out[0].x && last.y === out[0].y) out.pop()
  return out
}

describe('coverage', () => {
  it('adds up to the area of the shape', () => {
    for (const pts of [star(9), star(4.4, 1.1), plus(7.7)]) {
      const share = covered(pts)
      expect(share.reduce((a, b) => a + b, 0)).toBeCloseTo(area(pts), 6)
      for (const x of share) expect(x).toBeLessThan(1 + 1e-9)
    }
  })

  it('changes by what a moved corner changes', () => {
    const from = star(8)
    const to = from.map((p, k) => (k === 3 ? { x: p.x + 0.7, y: p.y - 1.3 } : p))
    const into = new Float64Array(SIZE * SIZE)
    const s = { x0: 0, y0: 0, w: SIZE, h: SIZE, want: into, weight: into, known: 0, block: 1 }
    const [r0, r1] = change(from, to, s, 1, into)
    const a = cover(from, 0, 0, SIZE, SIZE)
    const b = cover(to, 0, 0, SIZE, SIZE)
    for (let i = 0; i < into.length; i++) expect(i >= r0 * SIZE && i < r1 * SIZE ? into[i] : 0).toBeCloseTo(b[i] - a[i], 9)
  })
})

describe('small marks (#147)', () => {
  it('draws a small star as a star', () => {
    for (const r of [5, 6, 8, 10]) {
      const { error, corners } = edgeError(star(r))
      expect(corners).toBe(10)
      expect(error).toBeLessThan(0.06)
    }
  })

  it('draws a small plus sign with square corners', () => {
    for (const o of [5, 6, 8, 10]) {
      const { error, corners } = edgeError(plus(o))
      expect(corners).toBe(12)
      expect(error).toBeLessThan(0.08)
    }
  })

  it('still finds them under a lossy file’s noise', () => {
    expect(edgeError(star(8), 12)).toMatchObject({ corners: 10 })
    expect(edgeError(plus(8), 12)).toMatchObject({ corners: 12 })
    expect(edgeError(star(8), 12).error).toBeLessThan(0.1)
  })

  it('leaves small shapes as fitted when corners are turned off', () => {
    const d = trace(drawn(star(8)), { preset: 'logo', cornerAngle: 180 }).paths.map((p) => p.d).join('')
    expect(d).toMatch(/[CcSsQqAa]/)
  })
})
