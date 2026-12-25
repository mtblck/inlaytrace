/** What `scripts/speed-check.mjs` makes of its timings: the table, and whether the new build is too slow. */

/** Slower than this over all the images fails… */
export const MOST_ALL = 1.1
/** …and so does any one of them slower than this (a single image's time wavers more). */
export const MOST_ONE = 1.25

/** `rows`: each image's name, its time on base and on head (ms), and whether both wrote the same SVG. */
export function report(rows, accept = false) {
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0)
  const all = sum('head') / sum('base')
  const over = rows.filter((row) => row.head / row.base > MOST_ONE)
  const slower = all > MOST_ALL || over.length > 0
  const change = (ratio) => `${ratio >= 1 ? '+' : '−'}${Math.abs((ratio - 1) * 100).toFixed(0)}%`
  const line = (name, base, head, same) => `| ${name} | ${Math.round(base)} ms | ${Math.round(head)} ms | ${change(head / base)} | ${same ? 'same' : 'changed'} |`
  const changed = rows.filter((row) => !row.same).length
  const verdict = !slower
    ? 'Tracing is no slower than the limits allow.'
    : `Tracing is slower than the limits allow (+${Math.round((MOST_ALL - 1) * 100)}% over all, +${Math.round((MOST_ONE - 1) * 100)}% on one image)${accept ? ', accepted with the `slower-ok` label.' : '. If the result is worth it, say why in the pull request and add the `slower-ok` label.'}`
  const text = [
    '## Tracing speed',
    '',
    verdict,
    '',
    '| Image | Base | This change | Time | SVG |',
    '| --- | --- | --- | --- | --- |',
    ...rows.map((row) => line(row.name, row.base, row.head, row.same)),
    line('**All**', sum('base'), sum('head'), !changed),
    '',
    changed ? `The SVG changed for ${changed} of ${rows.length} images.` : 'Every SVG is byte for byte the same.',
  ].join('\n')
  return { text, slower }
}
