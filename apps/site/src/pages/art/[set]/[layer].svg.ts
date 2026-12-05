/**
 * The layered examples as image files (src/data/layers.ts): /art/<set>/<layer>.svg
 * for each layer, and /art/<set>/all.svg for every layer stacked.
 */
import type { APIRoute } from 'astro'
import { layerSvg, SETS } from '../../../data/layers'

export function getStaticPaths() {
  return Object.values(SETS).flatMap((set) => ['all', ...set.layers.map((l) => l.name)].map((layer) => ({ params: { set: set.key, layer } })))
}

export const GET: APIRoute = ({ params }) => {
  const set = SETS[params.set!]
  return new Response(layerSvg(set, params.layer!), { headers: { 'Content-Type': 'image/svg+xml' } })
}
