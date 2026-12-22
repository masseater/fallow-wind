import { mkdirSync, writeFileSync } from 'node:fs'
import { open } from './shot.mjs'
const out = 'evidence/sound'
mkdirSync(out, { recursive: true })
const o = await open({ w: 320, h: 180, query: 'index.html?manual' })
const { p } = o
await p.waitForFunction('window.ready || document.querySelector("#msg")', null, { timeout: 400000 })
const r = await p.evaluate(async () => {
  const g = fw.game
  g.wake()
  const Sound = g.sound.constructor, Bus = g.s.bus.constructor
  const P = g.s.player, X = P.x, Z = P.z, Y = P.y + 1.6
  const run = async (sec, f, quiet = true) => {
    const c = new OfflineAudioContext(2, Math.ceil(44100 * sec), 44100), b = new Bus()
    const s = new Sound(c, g.world, g.env, b)
    s.update(0.016, { x: X, y: Y, z: Z, yaw: 0, pitch: 0 }, { heart: 60, aim: 0, holding: false, breath: 0.6, speed: 0, winded: 0 })
    if (quiet) s.amb.gain.value = 0
    c.suspend(0.2).then(() => { f(b, s); c.resume() })
    const u = await c.startRendering()
    const L = u.getChannelData(0), R = u.getChannelData(1)
    const rms = (d, a, z) => { let q = 0; for (let i = a | 0; i < z; i++) q += d[i] * d[i]; return Math.sqrt(q / Math.max(1, z - a)) }
    const db = (v) => +(20 * Math.log10(v + 1e-7)).toFixed(1)
    let zc = 0, e = 0
    for (let i = 1; i < L.length; i++) { const d = L[i] - L[i - 1] + R[i] - R[i - 1], m = L[i] + R[i]; zc += d * d; e += m * m }
    let peak = 0
    for (const d of [L, R]) for (const v of d) peak = Math.max(peak, Math.abs(v))
    const all = rms(L, 0, L.length) + rms(R, 0, R.length)
    let last = 0
    for (let i = L.length - 1; i > 0; i--) if (Math.abs(L[i]) + Math.abs(R[i]) > peak * 0.003) { last = i / 44100 - 0.2; break }
    return { L: db(rms(L, 0, L.length)), R: db(rms(R, 0, R.length)), peak: db(peak), brightHz: Math.round((44100 / Math.PI) * Math.asin(Math.min(1, Math.sqrt(zc / (e + 1e-12)) / 2))), tail: +last.toFixed(2), all: db(all) }
  }
  const step = (ground, dx, dz, loud = 1) => (b) => b.emit('step', { x: X + dx, y: Y - 1.5, z: Z + dz, ground, loud, who: 'animal', heavy: 1 })
  const T = {}
  for (const k of ['needle', 'grass', 'moss', 'mud', 'rock', 'gravel', 'water']) T[`足音 ${k} 3 m`] = await run(1, step(k, 0, -3))
  T['足音 左 6 m'] = await run(1, step('gravel', -6, 0))
  T['足音 右 6 m'] = await run(1, step('gravel', 6, 0))
  T['足音 前 6 m'] = await run(1, step('gravel', 0, -6))
  T['足音 前 25 m'] = await run(1, step('gravel', 0, -25))
  for (const k of ['snort', 'grunt', 'woof', 'bark', 'howl', 'squeal']) T[`声 ${k} 40 m`] = await run(k === 'howl' ? 7 : 2, (b) => b.emit('call', { x: X + 20, y: Y, z: Z - 34, kind: k, loud: 1, size: 1, who: 'animal' }))
  T['銃声 自分'] = await run(6, (b) => b.emit('shot', { x: X, y: Y, z: Z, weapon: 'rifle' }))
  T['弓 自分'] = await run(1.5, (b) => b.emit('shot', { x: X, y: Y, z: Z, weapon: 'bow' }))
  T['環境音 晴'] = await run(6, () => {}, false)
  g.env.forceWeather = 'rain'; g.env.snap()
  T['環境音 雨'] = await run(6, () => {}, false)
  g.env.forceWeather = null
  return T
})
console.table(r)
writeFileSync(`${out}/sound.json`, JSON.stringify(r, null, 1))
console.log([...new Set(o.logs)].join('\n') || 'コンソールのエラーなし')
await o.close()
