import { writeFileSync } from 'node:fs'
import { open } from './shot.mjs'
const names = process.argv[2]?.split(',') ?? []
const [w, h] = (process.env.SIZE ?? '960x540').split('x').map(Number)
const frames = Number(process.env.FRAMES ?? 8)
const { VIEWS } = await import('./views.mjs')
const t0 = Date.now()
const { p, logs, close } = await open({ w, h, query: 'lab.html?seed=7' })
try {
  await p.waitForFunction('window.ready', null, { timeout: 240000 })
  console.log('ready', ((Date.now() - t0) / 1000) | 0, 's')
  for (const n of names) {
    const v = VIEWS[n]
    const t = Date.now()
    await p.evaluate(([v, frames]) => window.shot({ frames, ...v }), [v, frames])
    await p.screenshot({ path: `shots/${n}.png` })
    console.log(n, ((Date.now() - t) / 1000).toFixed(1), 's')
  }
} catch (e) { console.log(String(e).slice(0, 500)); await p.screenshot({ path: 'shots/fail.png' }).catch(() => {}) }
console.log([...new Set(logs)].slice(0, 12).join('\n'))
await close()
