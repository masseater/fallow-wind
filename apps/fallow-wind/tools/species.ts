import { SPECIES } from '../src/sim/species.ts'
import { play, start } from './hunt.ts'
const seed = Number(process.argv[2] ?? 7)
for (const species of process.argv[3]?.split(',').map(Number) ?? [0, 1, 2, 3, 4]) {
  const s = start(seed)
  const b = play(s, { species, tracks: 0, range: species === 4 ? 45 : 110 }, 3600)
  const r = s.records[0]
  console.log(SPECIES[species]!.jp, r ? `回収 ${b.t.toFixed(0)} 秒 ${r.distance.toFixed(0)} m ${r.organ} ${r.shots} 発 追跡 ${r.tracked.toFixed(0)} m ${r.score} 点` : '回収できず', b.log.filter((l) => !['spot', 'stalk', 'shoot'].includes(l.what)).map((l) => `${l.t}s ${l.what}`).join(' / '))
}
