/**
 * What is in an SVG file, counted the way PerfectVector's public benchmark
 * counts it (https://perfectvector.com/vtracer-alternative, "How was this
 * measured?"), so `npm run score:bench` can be checked against their figures:
 *
 *  - anchors: anchor points as Illustrator and Figma show them: one per
 *    segment end, closing duplicates removed; a circle or an ellipse is 4, a
 *    rectangle 4, a rounded rectangle 8.
 *  - fillColors: distinct fill values written in the file (a gradient's
 *    `url(#id)` counts as one).
 *  - bytes: the file as saved.
 *  - segments: how many of each path command and shape element, which the
 *    benchmark doesn't publish but shows what a file is drawn with.
 *
 * Zero-dependency, and it only reads: the SVG is data, never run.
 */

/** Numbers each path command takes. */
const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }
const TOKEN = /[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g
/** Two points this close are the same anchor (a path closed onto its start). */
const SAME = 0.01

/**
 * One path's `d`: its anchor points, and how many of each command (H and V
 * count as L, S as C, T as Q).
 */
export function pathStats(d) {
  const tokens = d.match(TOKEN) ?? []
  const segments = {}
  let anchors = 0
  let i = 0
  let cmd = ''
  let x = 0
  let y = 0
  let startX = 0
  let startY = 0
  let open = false
  let drawn = 0
  // A subpath of n segments has n + 1 anchors, or n when its last segment ends on its start and it closes.
  const end = (closed) => {
    if (!open) return
    const onStart = closed && drawn > 0 && Math.abs(x - startX) < SAME && Math.abs(y - startY) < SAME
    anchors += onStart ? drawn : drawn + 1
    open = false
    drawn = 0
  }
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++]
    const upper = cmd.toUpperCase()
    const count = ARGS[upper]
    if (count === undefined) break
    if (upper === 'Z') {
      end(true)
      x = startX
      y = startY
      continue
    }
    const args = tokens.slice(i, i + count).map(Number)
    i += count
    if (args.length < count || args.some(Number.isNaN)) break
    const relative = cmd !== upper
    let nx = x
    let ny = y
    if (upper === 'H') nx = relative ? x + args[0] : args[0]
    else if (upper === 'V') ny = relative ? y + args[0] : args[0]
    else {
      nx = relative ? x + args[count - 2] : args[count - 2]
      ny = relative ? y + args[count - 1] : args[count - 1]
    }
    if (upper === 'M') {
      end(false)
      startX = nx
      startY = ny
      open = true
      // Further pairs after a moveto are linetos.
      cmd = relative ? 'l' : 'L'
    } else {
      if (!open) {
        open = true
        startX = x
        startY = y
      }
      drawn++
      const kind = upper === 'H' || upper === 'V' ? 'L' : upper === 'S' ? 'C' : upper === 'T' ? 'Q' : upper
      segments[kind] = (segments[kind] ?? 0) + 1
    }
    x = nx
    y = ny
  }
  end(false)
  return { anchors, segments }
}

/** A whole SVG file's counts. */
export function svgStats(svg) {
  let anchors = 0
  const segments = {}
  const add = (kind, n = 1) => (segments[kind] = (segments[kind] ?? 0) + n)
  for (const m of svg.matchAll(/<path\b[^>]*?\sd="([^"]*)"/g)) {
    const p = pathStats(m[1])
    anchors += p.anchors
    for (const [kind, n] of Object.entries(p.segments)) add(kind, n)
  }
  for (const m of svg.matchAll(/<(circle|ellipse)\b/g)) {
    anchors += 4
    add(m[1])
  }
  for (const m of svg.matchAll(/<rect\b[^>]*>/g)) {
    anchors += /\sr[xy]="(?!0(?:\.0*)?")/.test(m[0]) ? 8 : 4
    add('rect')
  }
  for (const m of svg.matchAll(/<(polygon|polyline)\b[^>]*?\spoints="([^"]*)"/g)) {
    anchors += (m[2].match(TOKEN) ?? []).length >> 1
    add(m[1])
  }
  const fills = new Set()
  for (const m of svg.matchAll(/\bfill\s*[=:]\s*"?\s*(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)|url\([^)]*\))/g)) fills.add(m[1].toLowerCase())
  // Their count is of fills written, so a shape with no fill (black, by default) isn't one. But a file that writes
  // none at all still draws in black: SVGO drops `fill="#000"` as the default, and one ink is one color.
  if (!fills.size && /<(?:path|circle|ellipse|rect|polygon)\b/.test(svg)) fills.add('#000000')
  return {
    anchors,
    fillColors: fills.size,
    gradients: (svg.match(/<(?:linear|radial)Gradient\b/g) ?? []).length,
    bytes: Buffer.byteLength(svg),
    segments,
  }
}
