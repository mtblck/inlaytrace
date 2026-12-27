#!/usr/bin/env node
/**
 * Serve dist/ the way Vercel will, from vercel.json: redirects, then files
 * (with directory index.html), then rewrites, then 404.html; and every header
 * block whose source matches, in order, later ones winning. So `npm run verify`
 * sees the landing page, the docs and the app under their real CSPs. /api/* goes
 * to the same handler as the Vercel Function (server/api.ts, loaded through Vite
 * so its TypeScript runs as is), with settings from the environment. Text files go
 * out compressed (Brotli, else gzip) as Vercel sends them, so Lighthouse measures what visitors download.
 *
 *   npm run preview [-- --port 4173]
 */
import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { brotliCompressSync, gzipSync, constants } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { dirname, join, extname, resolve, sep } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const inside = dist + sep
const config = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'))
const port = Number(process.argv[process.argv.indexOf('--port') + 1]) || 4173
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm', '.json': 'application/json', '.xml': 'application/xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.txt': 'text/plain', '.pf_meta': 'application/octet-stream', '.pf_index': 'application/octet-stream', '.pf_fragment': 'application/octet-stream' }

/** Types Vercel compresses; fonts, images and Pagefind's files (gzip already) are left as they are. */
const SQUEEZE = new Set(['.html', '.js', '.css', '.svg', '.json', '.xml', '.txt', '.wasm'])
/** Whether the browser takes `encoding`: listed, and not with q=0. */
const takes = (accepts, encoding) => accepts.split(',').some((part) => { const [name, ...params] = part.trim().split(';'); return name.trim() === encoding && !params.some((p) => /^\s*q=0(\.0*)?\s*$/.test(p)) })
const squeezed = new Map()
/** `body` as `encoding`, made once per file and change. */
const squeeze = (found, body, encoding) => {
  const key = `${encoding} ${found} ${statSync(found).mtimeMs}`
  if (!squeezed.has(key)) squeezed.set(key, encoding === 'br' ? brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }) : gzipSync(body))
  return squeezed.get(key)
}

/** Vercel's sources are path-to-regexp; the ones here are plain regex groups, so anchor them. */
const matches = (source, path) => new RegExp(`^${source}$`).exec(path)
const file = (path) => {
  let decoded
  try {
    decoded = decodeURIComponent(path)
  } catch {
    return null // a malformed % escape: a 404, as on Vercel, not a crash
  }
  const p = resolve(dist, `.${sep}${decoded}`)
  const index = resolve(p, 'index.html')
  // Only files inside dist/, not dist-old/ beside it.
  for (const f of [p, index]) if (f.startsWith(inside) && existsSync(f) && statSync(f).isFile()) return f
  return null
}

/** server/node.ts, loaded on the first /api request. */
let api
const loadApi = async () => {
  if (!api) {
    const { createServer: vite } = await import('vite')
    const server = await vite({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', resolve: { alias: [{ find: /^inlaytrace\/experimental$/, replacement: join(root, 'packages/inlay/src/experimental.ts') }, { find: /^inlaytrace$/, replacement: join(root, 'packages/inlay/src/index.ts') }] } })
    api = await server.ssrLoadModule('/server/node.ts')
  }
  return api
}

createServer((req, res) => {
  const path = (req.url ?? '/').split('?')[0]
  if (path.startsWith('/api/')) {
    loadApi()
      .then((m) => m.serveApi(req, res))
      .catch((e) => {
        console.error(e)
        res.writeHead(500).end()
      })
    return
  }
  for (const r of config.redirects ?? []) {
    const m = matches(r.source, path)
    if (m) {
      res.writeHead(r.permanent ? 308 : 307, { Location: r.destination.replace(/\$(\d)/g, (_, i) => m[Number(i)] ?? '') })
      return res.end()
    }
  }
  let found = file(path)
  if (!found)
    for (const r of config.rewrites ?? []) {
      const m = matches(r.source, path)
      if (m) {
        found = file(r.destination.replace(/\$(\d)/g, (_, i) => m[Number(i)] ?? ''))
        break
      }
    }
  let status = 200
  if (!found) {
    found = join(dist, '404.html')
    status = 404
  }
  const headers = { 'Content-Type': TYPES[extname(found)] ?? 'application/octet-stream' }
  for (const block of config.headers ?? []) if (matches(block.source, path)) for (const h of block.headers) headers[h.key] = h.value
  let body = readFileSync(found)
  const accepts = String(req.headers['accept-encoding'] ?? '')
  const encoding = !SQUEEZE.has(extname(found)) ? null : takes(accepts, 'br') ? 'br' : takes(accepts, 'gzip') ? 'gzip' : null
  if (encoding) {
    body = squeeze(found, body, encoding)
    headers['Content-Encoding'] = encoding
    headers['Vary'] = 'Accept-Encoding'
  }
  res.writeHead(status, headers)
  res.end(body)
}).listen(port, () => console.log(`  dist/ on http://localhost:${port}/ with vercel.json's headers, redirects and rewrites`))
