import { open } from './shot.mjs'
const which = process.argv[2] ?? 'stand'
const [w, h] = (process.env.SIZE ?? '960x540').split('x').map(Number)
const X = Number(process.env.X ?? 50), Z = Number(process.env.Z ?? -40)
const { p, logs, close } = await open({ w, h, query: 'lab.html?seed=7' + (process.env.BARE ? '&bare' : '') })
const cam = (d, yaw, o = {}) => ({ x: X - Math.sin(yaw) * d, z: Z + Math.cos(yaw) * d, yaw, time: 9.5, weather: 'clear', frames: 5, h: 1.1, pitch: -0.05, fov: 40, ...o })
const D = [4.2, 7.5, 3.8, 3.6, 1.6]
const row = (list, gap, yaw, o) => list.map((q, i) => { const k = (i - (list.length - 1) / 2) * gap; return { x: X + Math.cos(yaw) * k, z: Z + Math.sin(yaw) * k, yaw: yaw + Math.PI / 2, ...q } })
const V = 0.6
const G = [[1.15, 3.6, 12.5], [1.35, 5.2, 9.5], [0.95, 2.9, 9.5], [1.3, 3.1, 13], [0.55, 2.2, 13]]
const ST = [[1.28, 2.35, 5.2], [2.25, 3.9, 6.2], [0.95, 1.75, 3.3], [1.2, 1.95, 4.6], [0.42, 1, 2.4]]
const LEN = [2.3, 4, 2.2, 2, 0.85]
const strip = (sid, g) => {
  const v = G[sid][g], T = ST[sid][g] / v
  const rows = []
  for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) { const k = (c - 1.5) * LEN[sid], b = r ? 0 : LEN[sid] * 1.35; rows.push({ sid, male: sid < 2, speed: v, t: 3 + ((r * 4 + c) / 8) * T, x: X + Math.cos(V) * k + Math.sin(V) * b, z: Z + Math.sin(V) * k - Math.cos(V) * b, yaw: V + Math.PI / 2 }) }
  return [`gait${sid}-${g}`, rows, cam(LEN[sid] * 3.9, V, { h: LEN[sid] * 1.1, pitch: -0.16, fov: 34, time: 10, frames: 3 })]
}
const SZ = [1, 1.75, 0.9, 0.85, 0.36]
const closeup = (sid) => [`close${sid}`, [{ sid, male: true, t: 1, x: X - Math.cos(V) * 0.95 * SZ[sid], z: Z - Math.sin(V) * 0.95 * SZ[sid], yaw: V + Math.PI / 2 }, { sid, male: true, t: 1, act: 'alert', x: X + Math.cos(V) * 1.0 * SZ[sid], z: Z + Math.sin(V) * 1.0 * SZ[sid], yaw: V + Math.PI - 0.6 }], cam(4.6 * SZ[sid], V, { h: 0.95 * SZ[sid], pitch: -0.05, fov: 40, time: 13.5, frames: 4 })]
const S = {
  close: [0, 1, 2, 3, 4].map(closeup),
  line: [['line', [0, 1, 2, 3, 4].map((sid) => ({ sid, male: true, t: 1, x: X + Math.cos(V) * [-3.2, 0.2, 3.4, 5.6, 7][sid], z: Z + Math.sin(V) * [-3.2, 0.2, 3.4, 5.6, 7][sid], yaw: V + Math.PI / 2 })), cam(12.5, V, { x: X + Math.cos(V) * 1.4 - Math.sin(V) * 12.5, z: Z + Math.sin(V) * 1.4 + Math.cos(V) * 12.5, h: 1.3, pitch: -0.02, fov: 36, frames: 4 })]],
  front: [['front', [0, 1, 2, 3, 4].map((sid) => ({ sid, male: true, t: 1, x: X + Math.cos(V) * [-2, 0.2, 2.2, 3.6, 4.6][sid], z: Z + Math.sin(V) * [-2, 0.2, 2.2, 3.6, 4.6][sid], yaw: V + Math.PI - 0.5 })), cam(9.5, V, { x: X + Math.cos(V) * 1.2 - Math.sin(V) * 9.5, z: Z + Math.sin(V) * 1.2 + Math.cos(V) * 9.5, h: 1.2, pitch: -0.02, fov: 36, frames: 4 })]],
  walk: [0, 1, 2, 3, 4].map((s) => strip(s, 0)), trot: [0, 1, 2, 3, 4].map((s) => strip(s, 1)), run: [0, 1, 2, 3, 4].map((s) => strip(s, 2)),
  posture: [['posture', ['graze', 'drink', 'lie', 'sleep', 'dead', 'alert'].map((act, i) => ({ sid: 0, male: true, act, t: 4, x: X + Math.cos(V) * (i % 3 - 1) * 2.6 + Math.sin(V) * (i < 3 ? 2.6 : 0), z: Z + Math.sin(V) * (i % 3 - 1) * 2.6 - Math.cos(V) * (i < 3 ? 2.6 : 0), yaw: V + Math.PI / 2, wound: act === 'dead' ? [0.12, 0.7, -0.15, 0.05] : undefined })), cam(9, V, { h: 2.6, pitch: -0.2, fov: 42, frames: 4 })]],
  stand: [0, 1, 2, 3, 4].map((sid) => [`stand${sid}`, [{ sid, male: true, x: X, z: Z, yaw: 0.6 + 1.35, t: 1 }], cam(D[sid], 0.6, { h: D[sid] * 0.25 })]),
  head: [0, 1, 2, 3, 4].map((sid) => [`head${sid}`, [{ sid, male: true, x: X, z: Z, yaw: 0.6 + 2.2, t: 1, act: 'alert' }], cam(D[sid] * 0.62, 0.6, { h: [1.2, 1.9, 0.7, 0.8, 0.35][sid], pitch: 0, fov: 38 })]),
  acts: ['graze', 'lie', 'dead', 'alert', 'sleep', 'drink'].map((act) => [`act-${act}`, [{ sid: 0, male: act !== 'graze', x: X, z: Z, yaw: 0.6 + 1.35, t: 4, act, wound: act === 'dead' ? [0.12, 0.7, -0.15, 0.05] : undefined }], cam(4.6, 0.6, { h: 1.3, pitch: -0.1 })]),
}
const t0 = Date.now()
try {
  await p.waitForFunction('window.ready', null, { timeout: 240000 })
  console.log('ready', (Date.now() - t0) / 1000)
  for (const n of which.split(',')) {
    const [g, i] = n.split(':')
    for (const [name, pose, c] of i ? [S[g][+i]] : S[g]) {
      const t = Date.now()
      await p.evaluate(([a, b]) => { window.pose(a); return window.shot(b) }, [pose, c])
      await p.screenshot({ path: `shots/${name}.png` })
      console.log(name, (Date.now() - t) / 1000)
    }
  }
} catch (e) { console.log(String(e).slice(0, 600)) }
console.log([...new Set(logs)].slice(0, 10).join('\n'))
await close()
