import { play, start } from './hunt.ts'
const s = start(Number(process.argv[2] ?? 7))
const b = play(s, { weapon: 'bow', range: Number(process.argv[3] ?? 32), tracks: 1 }, 2400)
console.log(b.log.map((l) => `${l.t}s ${l.what}`).join('\n'), s.records[0])
