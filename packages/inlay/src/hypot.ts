/**
 * `Math.hypot` for two and three numbers, computed as V8 computes it: each
 * scaled by the largest, the squares added with Kahan summation, the root
 * scaled back. The same bits as Chrome's and Node's `Math.hypot` (a test
 * checks), so traces don't change, at a fraction of the cost: the built-in
 * takes any number of arguments and optimised code calls it the slow,
 * generic way, millions of times a trace. A plain `Math.sqrt(x * x + y * y)`
 * was as fast but rounds differently, by a hair that tipped a tie or a
 * threshold here and there and changed a few curves.
 */
export function hypot2(x: number, y: number): number {
  const ax = Math.abs(x)
  const ay = Math.abs(y)
  const max = ax > ay ? ax : ay
  if (ax === Infinity || ay === Infinity) return Infinity
  if (x !== x || y !== y) return NaN
  if (max === 0) return 0
  // The larger over itself is 1, so only the smaller is scaled: the sum is the same either way round.
  const b = (ax > ay ? ay : ax) / max
  return Math.sqrt(1 + b * b) * max
}

export function hypot3(x: number, y: number, z: number): number {
  const ax = Math.abs(x)
  const ay = Math.abs(y)
  const az = Math.abs(z)
  // NaN is skipped here, as V8 skips it: an infinity wins over it.
  let max = 0
  if (ax > max) max = ax
  if (ay > max) max = ay
  if (az > max) max = az
  if (max === Infinity) return Infinity
  if (x !== x || y !== y || z !== z) return NaN
  if (max === 0) return 0
  const a = ax / max
  const b = ay / max
  const c = az / max
  // Kahan summation: the first two terms add exactly as plain sums, the third carries the second's error.
  const s1 = a * a
  const s2 = s1 + b * b
  const err = s2 - s1 - b * b
  return Math.sqrt(s2 + (c * c - err)) * max
}
