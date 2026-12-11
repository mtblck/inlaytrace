/**
 * A batch's inputs: files, folders and globs, to the images they name and
 * where each one's SVG goes. No dependencies: folders are walked with
 * readdir, and globs (`*`, `**`, `?`, `[abc]`, `{png,jpg}`) are matched by a
 * regular expression made from the pattern, for shells that don't expand
 * them (Windows) or patterns quoted to keep `**`.
 */
import { existsSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { basename, extname, join, sep } from 'node:path'

/** What a folder or a glob picks up: images, and SVGs (which are skipped, and said so). */
export const IMAGE_EXT = /\.(png|jpe?g|webp|gif|tiff?|avif|svg)$/i

export const isGlob = (s) => /[*?[{]/.test(s)

/** A glob pattern (forward slashes) as a regular expression over forward-slash paths. */
export function globRegex(pattern) {
  let re = ''
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]
    if (c === '*') {
      if (pattern[i + 1] === '*') {
        // `**/` is any number of folders, none included; a bare `**` anything at all.
        const slash = pattern[i + 2] === '/'
        re += slash ? '(?:[^/]*/)*' : '.*'
        i += slash ? 2 : 1
      } else re += '[^/]*'
    } else if (c === '?') re += '[^/]'
    else if (c === '[') {
      const end = pattern.indexOf(']', i + 1)
      if (end < 0) re += '\\['
      else {
        re += `[${pattern.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`
        i = end
      }
    } else if (c === '{') {
      const end = pattern.indexOf('}', i + 1)
      if (end < 0) re += '\\{'
      else {
        re += `(?:${pattern
          .slice(i + 1, end)
          .split(',')
          .map((s) => s.replace(/[.+^$()|\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]'))
          .join('|')})`
        i = end
      }
    } else re += c.replace(/[.+^$()|\\\]]/g, '\\$&')
  }
  return new RegExp(`^${re}$`)
}

/** Every file under `dir` (forward-slash paths relative to it), into subfolders when `deep`. Hidden files and folders are left out. */
async function walk(dir, deep, prefix = '') {
  const out = []
  let entries
  try {
    entries = await readdir(join(dir, prefix), { withFileTypes: true })
  } catch {
    return out
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  for (const e of entries) {
    if (e.name.startsWith('.')) continue
    const rel = prefix ? `${prefix}/${e.name}` : e.name
    if (e.isDirectory()) {
      if (deep) out.push(...(await walk(dir, deep, rel)))
    } else if (e.isFile() || e.isSymbolicLink()) out.push(rel)
  }
  return out
}

/**
 * The images `args` name, each `{ input, rel }`: `rel` is its path under the
 * folder or the glob's fixed start (its own name for a file), which `--recursive`
 * keeps under `-o`. Folders give their images, and with `recursive` those in
 * subfolders too. An input that names nothing comes back as `{ input, error }`.
 */
export async function expandInputs(args, recursive) {
  const out = []
  for (const arg of args) {
    if (isGlob(arg) && !existsSync(arg)) {
      const pattern = arg.split(sep).join('/')
      const parts = pattern.split('/')
      const fixed = parts.findIndex((p) => isGlob(p))
      const base = parts.slice(0, fixed).join('/') || '.'
      const rest = parts.slice(fixed).join('/')
      const match = globRegex(rest)
      const deep = rest.includes('**') || rest.includes('/')
      const found = (await walk(base, deep)).filter((f) => match.test(f) && IMAGE_EXT.test(f))
      if (!found.length) out.push({ input: arg, error: 'no images match' })
      for (const f of found) out.push({ input: join(base, ...f.split('/')), rel: f })
      continue
    }
    let info
    try {
      info = await stat(arg)
    } catch (e) {
      out.push({ input: arg, error: `can't read ${arg}: ${e.code ?? e.message}` })
      continue
    }
    if (info.isDirectory()) {
      const found = (await walk(arg, recursive)).filter((f) => IMAGE_EXT.test(f))
      if (!found.length) out.push({ input: arg, error: `no images in ${arg}${recursive ? '' : ' (--recursive looks in its subfolders too)'}` })
      for (const f of found) out.push({ input: join(arg, ...f.split('/')), rel: f })
    } else out.push({ input: arg, rel: basename(arg) })
  }
  return out
}

/** Where an image's SVG goes: beside it without `outDir`; in `outDir` by name, or with `recursive` at its path under its folder. */
export function outputFor({ input, rel }, outDir, recursive) {
  const svgName = (p) => p.slice(0, p.length - extname(p).length) + '.svg'
  if (!outDir) return svgName(input)
  return join(outDir, svgName(recursive ? rel.split('/').join(sep) : basename(input)))
}
