/**
 * `--optimize`: SVGO with the settings the app's download uses
 * (apps/app/src/engine/svgo.ts; a test there keeps the two the same).
 * svgo is optional, like sharp: it's used when it's installed next to
 * inlaytrace.
 */

/**
 * Groups' ids are kept (SVGO would drop them, then the groups), paths aren't merged across the drawing, and
 * attributes at their default value stay (stroke-width="1": some cutting software draws a stroke without one as an outline).
 */
export const SVGO = {
  multipass: true,
  floatPrecision: 2,
  plugins: [{ name: 'preset-default', params: { overrides: { cleanupIds: false, mergePaths: false, removeUnknownsAndDefaults: { defaultAttrs: false } } } }],
}

export const SVGO_MISSING = '--optimize needs svgo installed next to inlaytrace: npm install svgo'

/** An `optimize(svg) → svg` function, or null when svgo can't be imported. */
export async function loadOptimizer() {
  try {
    const { optimize } = await import('svgo')
    return (svg) => optimize(svg, SVGO).data
  } catch {
    return null
  }
}
