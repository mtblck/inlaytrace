/**
 * Masks over the 3D print card's grid (make/print3d/model.ts): its pieces,
 * specks and pinholes taken away, and how many pieces there are.
 */

/**
 * Calls `found` with the cells of each 4-connected region of cells equal to `want`, and whether it
 * touches the grid's edge. The cells array is reused: copy it to keep it.
 */
export function eachRegion(on: Uint8Array, w: number, h: number, want: number, found: (cells: Int32Array, count: number, edge: boolean) => void) {
  const seen = new Uint8Array(w * h)
  const stack = new Int32Array(w * h)
  const cells = new Int32Array(w * h)
  let top = 0
  const visit = (n: number) => {
    if (seen[n] || on[n] !== want) return
    seen[n] = 1
    stack[top++] = n
  }
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || on[s] !== want) continue
    top = 0
    let count = 0
    stack[top++] = s
    seen[s] = 1
    let edge = false
    while (top) {
      const c = stack[--top]
      cells[count++] = c
      const x = c % w
      const y = (c - x) / w
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true
      if (x > 0) visit(c - 1)
      if (x < w - 1) visit(c + 1)
      if (y > 0) visit(c - w)
      if (y < h - 1) visit(c + w)
    }
    found(cells, count, edge)
  }
}

/** How many separate pieces `on` has. */
export function pieces(on: Uint8Array, w: number, h: number): number {
  let n = 0
  eachRegion(on, w, h, 1, () => n++)
  return n
}

/** The cells of `on` with islands and holes under `min` cells taken away: a speck would print as a stray pin, a pinhole as nothing. */
export function cleanMask(on: Uint8Array, w: number, h: number, min: number): Uint8Array {
  const out = on.slice()
  // Islands go; holes fill, but not the space around the art.
  eachRegion(on, w, h, 1, (cells, count) => {
    if (count < min) for (let k = 0; k < count; k++) out[cells[k]] = 0
  })
  const after = out.slice()
  eachRegion(after, w, h, 0, (cells, count, edge) => {
    if (count < min && !edge) for (let k = 0; k < count; k++) out[cells[k]] = 1
  })
  return out
}
