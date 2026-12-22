import { createRequire } from 'node:module'
import { edge } from './edge.mjs'
const find = () => {
  for (const at of [import.meta.url, '/opt/node22/lib/node_modules/']) try { return createRequire(at)('playwright') } catch {}
  throw new Error('playwright が見つからない')
}
const s = await edge(process.env.DIR)
const b = await find().chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--disable-gpu-watchdog'] })
const p = await b.newPage({ viewport: { width: 640, height: 360 } })
const logs = new Set(), asked = new Set()
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.text().includes('code is unreachable') && logs.add(m.type() + ' ' + m.text()))
p.on('pageerror', (e) => logs.add('PAGEERR ' + e.message))
p.on('request', (r) => asked.add(new URL(r.url()).pathname))
p.on('requestfailed', (r) => logs.add('FAILED ' + r.url() + ' ' + r.failure()?.errorText))
if (process.env.BREAK) await p.route("**/gen.worker*", (r) => r.abort())
await p.goto(s.url + 'fallow-wind/?manual')
const state = () => p.evaluate(() => (document.querySelector('#msg')?.textContent ?? (window.ready ? 'ready' : '')))
let st = ''
for (let i = 0; i < 200 && !(st = await state()); i++) await p.waitForTimeout(1500)
if (st === 'ready') await p.evaluate(async () => { document.querySelector('#load')?.remove(); fw.game.fade = 1; fw.game.draw(1 / 60, true); fw.game.ui.tick(0.4); await fw.device.queue.onSubmittedWorkDone() })
await p.waitForTimeout(400)
if (process.env.OUT) await p.screenshot({ path: process.env.OUT, timeout: 120000 })
console.log(st, [...logs], [...asked])
await b.close()
s.s.close()
process.exit(st === 'ready' && !logs.size ? 0 : 1)
