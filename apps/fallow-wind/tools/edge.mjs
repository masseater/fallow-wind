import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css' }
const rules = (dir) => {
  const out = []
  for (const l of existsSync(dir + '/_headers') ? readFileSync(dir + '/_headers', 'utf8').split('\n') : []) {
    if (!l.trim()) continue
    if (!/^\s/.test(l)) out.push({ at: l.trim(), ops: [] })
    else out.at(-1).ops.push(l.trim())
  }
  return out
}
const headers = (rs, path) => {
  const h = new Headers()
  for (const r of rs) {
    if (!(r.at.endsWith('*') ? path.startsWith(r.at.slice(0, -1)) : path === r.at)) continue
    for (const o of r.ops) if (o.startsWith('!')) h.delete(o.slice(1).trim())
    for (const o of r.ops) if (!o.startsWith('!')) h.append(o.slice(0, o.indexOf(':')).trim(), o.slice(o.indexOf(':') + 1).trim())
  }
  return h
}
export const edge = (dir) => new Promise((res) => {
  const rs = rules(dir)
  const s = createServer((q, r) => {
    const path = decodeURIComponent(q.url.split('?')[0]), f = dir + (path.endsWith('/') ? path + 'index.html' : path)
    if (!existsSync(f)) return void r.writeHead(404).end()
    const h = headers(rs, path)
    h.set('content-type', TYPES[f.split('.').pop()] ?? 'application/octet-stream')
    r.writeHead(200, Object.fromEntries(h)).end(readFileSync(f))
  }).listen(0, () => res({ s, url: `http://localhost:${s.address().port}/` }))
})
