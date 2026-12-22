import { Env } from '../src/core/env.ts'
import type { Input } from '../src/player/input.ts'
import { Bot, type BotOptions } from '../src/bot.ts'
import { Session } from '../src/sim/session.ts'
import { World } from '../src/world/world.ts'
import { generateWorld } from '../src/world/worldgen.ts'
import type { Action } from '../src/player/input.ts'
export class FakeInput {
  down = new Set<Action>()
  hit = new Set<Action>()
  move: [number, number] = [0, 0]
  look: [number, number] = [0, 0]
  test: { move?: [number, number]; look?: [number, number]; down?: Action[] } | null = null
  poll() {
    const n = new Set(this.test?.down ?? [])
    this.move = this.test?.move ?? [0, 0]
    this.look = this.test?.look ?? [0, 0]
    this.hit = new Set([...n].filter((a) => !this.down.has(a)))
    this.down = n
  }
  rumble() {}
}
const worlds = new Map<number, World>()
export const start = (seed: number) => {
  let w = worlds.get(seed)
  if (!w) worlds.set(seed, (w = new World(generateWorld(seed, () => {}))))
  const input = new FakeInput()
  return new Session(w, new Env(seed), input as unknown as Input).begin()
}
export const play = (s: Session, o: BotOptions, max: number, each?: (b: Bot) => boolean | void) => {
  const b = new Bot(s, o)
  while (b.t < max && b.phase !== 'done') {
    b.update(1 / 60)
    ;(s.input as unknown as FakeInput).poll()
    s.step(1 / 60)
    if (each?.(b)) break
  }
  return b
}
if (process.argv[1]?.endsWith('hunt.ts')) {
  const seed = Number(process.argv[2] ?? 7)
  for (const weapon of ['rifle', 'bow'] as const) {
    let t = performance.now()
    const s = start(seed)
    console.log('begin', (performance.now() - t) | 0, 'ms; traces', s.traces.list.size)
    let n = 0
    s.traces.near(s.player.x, s.player.z, 8, () => { n++ })
    const L = s.animals.herds[0]!.leader
    console.log('tracks within 8 m', n, 'herd at', Math.hypot(L.x - s.player.x, L.z - s.player.z).toFixed(0), 'm', L.herd.moving, L.act)
    s.onFound = (f) => console.log('   ', f.title, f.line, f.rel.toFixed(2))
    t = performance.now()
    const b = play(s, { weapon, range: weapon === 'bow' ? 27 : 85 }, 2400)
    console.log(b.log.map((l) => `${l.t}s ${l.what}`).join('\n'))
    console.log(weapon, 'sim', b.t.toFixed(0), 's in', (performance.now() - t) | 0, 'ms', s.records[0], s.goals)
    const j = JSON.stringify(s.save())
    const r = start(seed).load(JSON.parse(j))
    console.log('save', (j.length / 1024) | 0, 'KB; reload equal', JSON.stringify({ ...r.save(), when: 0, next: 0 }) === JSON.stringify({ ...s.save(), when: 0, next: 0 }))
  }
}
