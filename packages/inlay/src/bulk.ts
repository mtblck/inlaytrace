// Loops in place of spreads: `a.push(...b)` and `Math.max(...b)` pass every element as an argument,
// and past about 125k of them the engine throws a RangeError.

/** Append every item of `from` to `to`. */
export function pushAll<T>(to: T[], from: readonly T[]): void {
  for (let i = 0; i < from.length; i++) to.push(from[i])
}

/** The largest of `f(item)` over `items` (-Infinity when empty, like Math.max()). */
export function maxBy<T>(items: readonly T[], f: (item: T) => number): number {
  let best = -Infinity
  for (let i = 0; i < items.length; i++) {
    const v = f(items[i])
    if (v > best) best = v
  }
  return best
}

/** The smallest of `f(item)` over `items` (Infinity when empty, like Math.min()). */
export function minBy<T>(items: readonly T[], f: (item: T) => number): number {
  let best = Infinity
  for (let i = 0; i < items.length; i++) {
    const v = f(items[i])
    if (v < best) best = v
  }
  return best
}

/** The root of `i` in a union-find forest (`parent[r] === r` at a root), flattening the path walked. Iterative: no depth limit. */
export function findRoot(parent: ArrayLike<number> & { [i: number]: number }, i: number): number {
  let r = i
  while (parent[r] !== r) r = parent[r]
  while (parent[i] !== r) {
    const next = parent[i]
    parent[i] = r
    i = next
  }
  return r
}
