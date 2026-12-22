import { writeFileSync } from 'node:fs'
import { play, start } from './hunt.ts'
const seed = Number(process.argv[2] ?? 7)
const out: Record<string, unknown>[] = []
for (let trial = 0; trial < 6; trial++) for (const from of ['downwind', 'upwind'] as const) {
  const s = start(seed)
  const L = s.animals.herds[0]!.leader
  s.env.forceWind = { dir: 0.7 + trial, speed: 3 }
  s.env.forceWeather = 'clear'
  s.env.update(0)
  const w = s.env.wind, l = Math.hypot(w.x, w.z), sg = from === 'downwind' ? 1 : -1
  s.player.place(L.x + (w.x / l) * 150 * sg, L.z + (w.z / l) * 150 * sg, 0)
  let min = 1e9
  const b = play(s, { from, tracks: 0, shoot: false, range: 25 }, 240, (q) => {
    const herd = L.herd.members
    const d = Math.min(...herd.map((m) => Math.hypot(m.x - s.player.x, m.z - s.player.z)))
    const top = Math.max(...herd.map((m) => m.level))
    if (top >= 2) {
      const a = herd.find((m) => m.level >= 2)!
      q.say(`警戒${top} ${a.why} ${d.toFixed(0)}m`)
      min = Math.min(min, d)
      return true
    }
    min = Math.min(min, d)
    return d < 25
  })
  const end = b.log.at(-1)!
  out.push({ seed, trial, windDir: 0.7 + trial, from, alertedBy: end.what.startsWith('警戒') ? end.what.split(' ')[1] : null, closest: Math.round(min), seconds: Math.round(b.t) })
}
console.table(out)
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(out, null, 1))
