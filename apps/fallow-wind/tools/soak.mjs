import { mkdirSync, writeFileSync } from 'node:fs'
import { open } from './shot.mjs'
const out = process.env.OUT ?? 'evidence/soak'
mkdirSync(out, { recursive: true })
const MIN = Number(process.env.MIN ?? 30)
const o = await open({ w: 256, h: 144, query: 'index.html?manual' })
const { p } = o
const cdp = await p.context().newCDPSession(p)
await cdp.send('HeapProfiler.enable')
await p.waitForFunction('window.ready || document.querySelector("#msg")', null, { timeout: 600000 })
await p.evaluate(() => { document.querySelector('#load')?.remove(); fw.game.set.auto = false; fw.game.set.quality = 'low'; fw.game.wake(); fw.game.fresh() })
const rows = []
const hunts = []
const T0 = Date.now()
let sim = 0, last = -1, k = 0, stuck = 0, drawn = 0, fail = null
const opts = () => ({ tracks: k % 3 ? 0 : 4, range: [85, 110, 60][k % 3], weapon: 'rifle' })
await p.evaluate((q) => fw.bot(q), opts())
const measure = async () => {
  await cdp.send('HeapProfiler.collectGarbage')
  const { usedSize } = await cdp.send('Runtime.getHeapUsage')
  const m = await p.evaluate(() => { const g = fw.game, S = g.s, i = g.view.r.info; return { buffers: performance.memory.totalJSHeapSize, geometries: i.memory.geometries, textures: i.memory.textures, attributes: i.memory.attributes, total: i.memory.total, dom: document.querySelectorAll('*').length, traces: S.traces.list.size, corpses: S.animals.corpses.length, records: S.records.length, save: (localStorage.getItem('fallow-wind/save') ?? '').length, day: S.env.day, time: +S.env.time.toFixed(2), alive: S.animals.list.filter((a) => !a.dead).length, finite: Number.isFinite(S.player.x + S.player.y + S.player.z) } })
  const r = { minute: +((Date.now() - T0) / 60000).toFixed(1), sim: Math.round(sim), heapMB: +(usedSize / 1048576).toFixed(1), drawn, ...m }
  rows.push(r)
  console.log(JSON.stringify(r))
  writeFileSync(`${out}/soak.json`, JSON.stringify({ rows, hunts, fail, logs: [...new Set(o.logs)] }, null, 1))
}
try {
  while (Date.now() - T0 < MIN * 60000) {
    const lag = (Date.now() - T0) / 1000 - sim
    const n = Math.min(120, Math.max(1, Math.floor(lag * 60)))
    const s = await p.evaluate(async (n) => {
      const g = fw.game
      g.sim(n)
      if (g.state === 'play') g.hud(n / 60)
      g.ui.tick(n / 60)
      const P = g.s.player
      g.sound?.update(n / 60, { x: P.x, y: P.eyeY, z: P.z, yaw: P.yaw, pitch: P.pitch }, { heart: P.heart, aim: P.aim, holding: P.holding, breath: P.breathT, speed: P.speed, winded: P.winded })
      return { state: g.state, phase: g.bot?.phase, t: g.bot?.t, since: g.bot?.since, x: P.x, z: P.z, rec: g.s.records.length }
    }, n)
    sim += n / 60
    if (s.state === 'harvest') { hunts.push({ sim: Math.round(sim), kind: '回収' }); await p.evaluate(() => fw.game.leave()); k++; await p.evaluate((q) => fw.bot(q), opts()) }
    else if (s.phase === 'done' || s.t > 420) { hunts.push({ sim: Math.round(sim), kind: s.phase === 'done' ? '回収' : '時間切れ' }); k++; await p.evaluate((q) => fw.bot(q), opts()) }
    else if (s.state !== 'play') throw new Error('止まった ' + JSON.stringify(s))
    if (lag < 1.5) { await p.evaluate(async () => { fw.game.draw(1 / 60); await fw.device.queue.onSubmittedWorkDone() }); drawn++ }
    const m = Math.floor((Date.now() - T0) / 60000)
    if (m !== last) { last = m; await measure() }
  }
} catch (e) { fail = String(e).slice(0, 500); console.log('失敗', fail) }
await measure()
console.log('回収など', JSON.stringify(hunts))
console.log('コンソール', [...new Set(o.logs)].slice(0, 5).join('\n') || 'なし')
await o.close()
