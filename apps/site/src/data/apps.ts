/**
 * The programs people open Inlay's files in, and which of Inlay's downloads
 * each takes, from each maker's own import docs (read Dec 30, 2026; the PR
 * that added this lists the pages). Names only, no logos: they're other
 * companies' marks. Keep a program here only while its docs say it imports
 * the files listed.
 */
export type App = { name: string; files: string; note?: string }

export const APPS: App[] = [
  { name: 'LightBurn', files: 'SVG, DXF, PDF' },
  { name: 'Cricut Design Space', files: 'SVG, DXF, PNG' },
  { name: 'Silhouette Studio', files: 'DXF', note: 'SVG and PDF in Designer Edition and up' },
  { name: 'Glowforge', files: 'SVG, PDF, PNG' },
  { name: 'xTool Creative Space', files: 'SVG, DXF, PNG' },
  { name: 'Inkscape', files: 'SVG, PDF, DXF' },
  { name: 'Adobe Illustrator', files: 'SVG, PDF, EPS, DXF' },
  { name: 'CorelDRAW', files: 'SVG, PDF, EPS, DXF' },
]
