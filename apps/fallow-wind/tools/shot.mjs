import { createRequire } from 'node:module'
const find = () => {
  for (const at of [import.meta.url, '/opt/node22/lib/node_modules/']) try { return createRequire(at)('playwright') } catch {}
  throw new Error('playwright が見つからない。pnpm add -D playwright && pnpm exec playwright install chromium')
}
const { chromium } = find()
import { createServer } from 'node:http'
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json' }
export const serve = (dir) => new Promise((res) => {
  const s = createServer((q, r) => {
    const u = decodeURIComponent(q.url.split('?')[0])
    const f = dir + (u.endsWith('/') ? u + 'index.html' : u)
    if (!existsSync(f)) return void r.writeHead(404).end()
    r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] ?? 'application/octet-stream' }).end(readFileSync(f))
  }).listen(0, () => res({ s, url: `http://localhost:${s.address().port}/` }))
})
export const open = async ({ w = 960, h = 540, query = '', dir = process.env.DIR, dpr = 1 } = {}) => {
  const tmp = dir ? null : mkdtempSync('/tmp/fw-')
  if (tmp) execFileSync('npx', ['vite', 'build', '--outDir', tmp, '--logLevel', 'error', '--minify', 'false'], { env: { ...process.env, LAB: '1' }, stdio: 'inherit' })
  const srv = await serve(dir ?? tmp)
  const b = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--disable-gpu-watchdog', '--autoplay-policy=no-user-gesture-required'] })
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr })
  const logs = []
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('code is unreachable')) logs.push(m.type() + ': ' + m.text().slice(0, 900)) })
  p.on('pageerror', (e) => logs.push('PAGEERR ' + (e.stack ?? e).toString().slice(0, 900)))
  await p.goto(srv.url + query)
  return { p, b, logs, url: srv.url, close: async () => { await b.close(); srv.s.close(); if (tmp) rmSync(tmp, { recursive: true }) } }
}
