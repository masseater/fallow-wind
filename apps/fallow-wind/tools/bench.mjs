import { mkdirSync, writeFileSync } from 'node:fs'
import { open } from './shot.mjs'
mkdirSync('evidence', { recursive: true })
const [w, h] = (process.env.SIZE ?? '320x180').split('x').map(Number)
const o = await open({ w, h, query: 'index.html' })
const { p } = o
await p.waitForFunction('window.ready || document.querySelector("#msg")', null, { timeout: 400000 })
await p.waitForTimeout(2500)
await p.evaluate(() => { fw.game.set.quality = 'low' })
await p.locator('button:visible', { hasText: '設定' }).first().dispatchEvent('click')
await p.locator('#bench').dispatchEvent('click')
await p.waitForFunction('fw.game.result', null, { timeout: 1500000 })
const r = await p.evaluate(() => fw.game.result)
console.log(r)
writeFileSync('evidence/bench.json', JSON.stringify({ note: 'ソフトウェア描画での動作確認。GPU の性能ではない', ...r }, null, 1))
await p.waitForTimeout(500)
await p.screenshot({ path: 'evidence/bench.png', timeout: 240000 })
console.log([...new Set(o.logs)].join('\n') || 'コンソールのエラーなし')
await o.close()
