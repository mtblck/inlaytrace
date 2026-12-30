/**
 * Materials for previewing an engraving or a cut before it's made: what the
 * surface looks like, what color a burn leaves, and whether the burn is the
 * dark or the light mark (slate and black anodized aluminum go lighter where
 * the laser hits). `materialTexture` draws a surface as RGBA pixels from a
 * seeded noise, so a preview looks the same every time and needs no image
 * files. These are previews, not color-accurate predictions: real results
 * depend on the material, the laser and its settings.
 */

export type MaterialName = 'birch' | 'walnut' | 'slate' | 'leather' | 'acrylic-black' | 'acrylic-clear' | 'anodized-black' | 'cork'

export type Material = {
  name: MaterialName
  /** For a menu. */
  label: string
  /** The surface's average color, #rrggbb. */
  base: string
  /** The color a full burn leaves, #rrggbb. */
  burn: string
  /** True when the burn is lighter than the surface: engrave a photo with `invert` on. */
  lightBurn: boolean
  /** How the texture varies: grain lines, speckle, or smooth. */
  pattern: 'grain' | 'speckle' | 'smooth'
}

export const MATERIALS: Record<MaterialName, Material> = {
  birch: { name: 'birch', label: 'Birch plywood', base: '#d9b98c', burn: '#4a2a12', lightBurn: false, pattern: 'grain' },
  walnut: { name: 'walnut', label: 'Walnut', base: '#7a5234', burn: '#2a170b', lightBurn: false, pattern: 'grain' },
  slate: { name: 'slate', label: 'Slate', base: '#3b3f42', burn: '#c9cdcf', lightBurn: true, pattern: 'speckle' },
  leather: { name: 'leather', label: 'Leather', base: '#9a5b32', burn: '#3a1d0d', lightBurn: false, pattern: 'speckle' },
  'acrylic-black': { name: 'acrylic-black', label: 'Black acrylic', base: '#141414', burn: '#e8e8e6', lightBurn: true, pattern: 'smooth' },
  'acrylic-clear': { name: 'acrylic-clear', label: 'Clear acrylic', base: '#dfe8ea', burn: '#ffffff', lightBurn: true, pattern: 'smooth' },
  'anodized-black': { name: 'anodized-black', label: 'Black anodized aluminum', base: '#1f2224', burn: '#d6d9db', lightBurn: true, pattern: 'smooth' },
  cork: { name: 'cork', label: 'Cork', base: '#b98d5c', burn: '#3d2410', lightBurn: false, pattern: 'speckle' },
}

/**
 * The material's surface, `width` × `height` RGBA pixels. `scale` is the
 * texture's size in pixels per millimeter (1 is a coarse preview); `seed`
 * picks one of many surfaces of the same material.
 */
export function materialTexture(name: MaterialName, width: number, height: number, o: { scale?: number; seed?: number } = {}): Uint8ClampedArray {
  const m = MATERIALS[name]
  const scale = Math.max(0.05, o.scale ?? 1)
  const noise = valueNoise(o.seed ?? 1)
  const [r, g, b] = rgb(m.base)
  const out = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const u = x / scale
      const v = y / scale
      let shade: number
      if (m.pattern === 'grain') {
        // Rings: a sine along y, bent by low noise, plus fine fibers along x.
        const bend = noise(u / 60, v / 12) * 6
        const ring = Math.sin(v / 2.2 + bend) * 0.5 + 0.5
        shade = (ring - 0.5) * 0.16 + (noise(u / 4, v / 0.6) - 0.5) * 0.08
      } else if (m.pattern === 'speckle') {
        shade = (noise(u / 3, v / 3) - 0.5) * 0.12 + (noise(u * 1.7, v * 1.7) - 0.5) * 0.1
      } else {
        shade = (noise(u / 40, v / 40) - 0.5) * 0.04
      }
      const f = 1 + shade
      const i = (y * width + x) * 4
      out[i] = r * f
      out[i + 1] = g * f
      out[i + 2] = b * f
      out[i + 3] = 255
    }
  return out
}

/** Smooth 2D value noise in [0, 1], the same for the same seed. */
function valueNoise(seed: number) {
  const hash = (x: number, y: number) => {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
  }
  const ease = (t: number) => t * t * (3 - 2 * t)
  return (x: number, y: number) => {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const tx = ease(x - x0)
    const ty = ease(y - y0)
    const a = hash(x0, y0) + (hash(x0 + 1, y0) - hash(x0, y0)) * tx
    const b = hash(x0, y0 + 1) + (hash(x0 + 1, y0 + 1) - hash(x0, y0 + 1)) * tx
    return a + (b - a) * ty
  }
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
