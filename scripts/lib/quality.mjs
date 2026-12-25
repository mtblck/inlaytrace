/** What `scripts/quality-check.mjs` makes of two runs' scores: the table, and whether the new tracer draws worse. */

/** The held-out images' match, on average, may fall by this many points… */
export const MATCH_ALL = 0.03
/** …and any one image's by this many. */
export const MATCH_ONE = 0.5
/** Fine details lost, of the 2,016 on the cards and the 8,280 on the face sheets: all inputs and looks together. */
export const DETAILS = 10
/** Anchor points over all the held-out images may grow by this share. */
export const NODES = 0.03

const signed = (n, digits = 0) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
const total = (list, of) => list.reduce((n, x) => n + of(x), 0)

/**
 * `base` and `head`: `{ heldout, card, faces }`, the JSON of `score:heldout` and of `score:detail`'s two parts.
 * `worse` lists what fell past its limit.
 */
export function report(base, head, accept = false) {
  const was = new Map(base.heldout.map((r) => [r.id, r]))
  // An image added or taken away has nothing to be compared with.
  const rows = head.heldout.filter((r) => was.has(r.id)).map((r) => ({ id: r.id, match: r.match, from: was.get(r.id).match, nodes: r.nodes, nodesFrom: was.get(r.id).nodes }))
  if (!rows.length) throw new Error('The two runs have no held-out image in common.')
  const match = [total(rows, (r) => r.from) / rows.length, total(rows, (r) => r.match) / rows.length]
  const nodes = [total(rows, (r) => r.nodesFrom), total(rows, (r) => r.nodes)]
  const card = [base, head].map((s) => total(s.card.card.runs, (r) => r.keptTotal))
  const faces = [base, head].map((s) => total(s.faces.faces.runs, (r) => r.kept))
  const colors = [base, head].map((s) => total(s.faces.faces.runs, (r) => r.right))
  const details = card[1] + faces[1] - card[0] - faces[0]

  const worse = []
  if (match[0] - match[1] > MATCH_ALL) worse.push(`the held-out images match ${(match[0] - match[1]).toFixed(2)} points less on average (limit ${MATCH_ALL})`)
  for (const r of rows) if (r.from - r.match > MATCH_ONE) worse.push(`\`${r.id}\` matches ${(r.from - r.match).toFixed(2)} points less (limit ${MATCH_ONE})`)
  if (-details > DETAILS) worse.push(`${-details} fine details are lost (limit ${DETAILS})`)
  if (colors[0] - colors[1] > DETAILS) worse.push(`${colors[0] - colors[1]} face details lose their right color (limit ${DETAILS})`)
  if (nodes[1] / nodes[0] - 1 > NODES) worse.push(`there are ${((nodes[1] / nodes[0] - 1) * 100).toFixed(1)}% more nodes (limit ${NODES * 100}%)`)

  const count = (n) => n.toLocaleString('en-US')
  const line = (name, [a, b], show, change) => `| ${name} | ${show(a)} | ${show(b)} | ${change} |`
  const percent = (n) => `${n.toFixed(2)}%`
  const moved = rows.filter((r) => Math.abs(r.match - r.from) >= 0.005).sort((a, b) => Math.abs(b.match - b.from) - Math.abs(a.match - a.from))
  const text = [
    '## Trace quality',
    '',
    !worse.length
      ? 'No score fell past its limit.'
      : `Worse than the limits allow: ${worse.join('; ')}${accept ? '. Accepted with the `quality-ok` label.' : '. If the result is worth it, say why in the pull request and add the `quality-ok` label.'}`,
    '',
    '| Score | Base | This change | Change |',
    '| --- | --- | --- | --- |',
    line(`Match, ${rows.length} held-out images`, match, percent, signed(match[1] - match[0], 2)),
    line('Nodes, the same images', nodes, count, `${signed((nodes[1] / nodes[0] - 1) * 100, 1)}%`),
    line('Fine details kept, cards', card, count, signed(card[1] - card[0])),
    line('Fine details kept, faces', faces, count, signed(faces[1] - faces[0])),
    line('…in the right color', colors, count, signed(colors[1] - colors[0])),
    '',
    moved.length
      ? `Images that moved most: ${moved.slice(0, 8).map((r) => `\`${r.id}\` ${signed(r.match - r.from, 2)}`).join(', ')}.`
      : 'No held-out image’s match moved.',
  ].join('\n')
  return { text, worse }
}
