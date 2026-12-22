import { Bus } from '../src/core/bus.ts'
import { Env } from '../src/core/env.ts'
import { Animals } from '../src/sim/animals.ts'
import { Ballistics, zeroAngle, type Weapon } from '../src/sim/ballistics.ts'
import { Scent } from '../src/sim/scent.ts'
import { SPECIES } from '../src/sim/species.ts'
import { Traces } from '../src/sim/traces.ts'
import { World } from '../src/world/world.ts'
import { generateWorld } from '../src/world/worldgen.ts'
export const make = (seed: number, warm = 2.5, data = generateWorld(seed, () => {})) => {
  const world = new World(data)
  const env = new Env(seed), bus = new Bus(), scent = new Scent(seed), traces = new Traces(world, env)
  const animals = new Animals(world, env, bus, scent, traces)
  const guns = new Ballistics(world, env, bus, animals)
  env.time = 6.6
  const t = performance.now()
  if (warm) animals.warm(warm)
  return { world, env, bus, scent, traces, animals, guns, warmMs: performance.now() - t, data }
}
if (process.argv[1]?.endsWith('sim.ts')) {
  const g = make(7)
  console.log('warm', g.warmMs | 0, 'ms; animals', g.animals.list.length, 'herds', g.animals.herds.length, 'traces', g.traces.list.size)
  const kinds: Record<string, number> = {}
  for (const t of g.traces.list.values()) kinds[t.kind] = (kinds[t.kind] ?? 0) + 1
  console.log(kinds)
  const stat = () => g.animals.herds.map((h) => `${SPECIES[h.species]!.name}:${h.doing}${h.moving ? '>' : ''}(${h.members.map((m) => m.act[0]).join('')})`).join(' ')
  for (const hr of [7, 10, 13, 17, 19, 23]) {
    while (g.env.time < hr) { g.env.update(0.1); g.animals.update(0.1); g.traces.update(0.1) }
    console.log(hr, stat().slice(0, 420))
  }
  const res: Record<string, string[]> = {}
  for (const w of ['rifle', 'bow'] as Weapon[]) for (let k = 0; k < 14; k++) {
    const a = g.animals.list.filter((q) => !q.dead && q.i.species === 0 && !q.wounds.length)[0]
    if (!a) break
    a.near = false
    const D = 7
    g.guns.hits.clear()
    a.yaw = 0
    a.act = 'stand'
    const y = g.world.heightAt(a.x, a.z) + (0.66 + (k % 4) * 0.05) * a.i.scale
    const o: [number, number, number] = [a.x + D, y + 0.0, a.z - 0.35 + (k % 7) * 0.14]
    const up = zeroAngle(w) * 0 + 0.5 * 9.81 * (D / (w === 'rifle' ? 850 : 86)) ** 2 / D * 0
    g.guns.fire(w, o, [-Math.cos(up), Math.sin(up), 0])
    for (let i = 0; i < 60; i++) g.guns.update(1 / 60)
    const h = g.guns.hits.get(a.id)?.[0]
    const x0 = a.x, z0 = a.z, t0 = g.animals.t
    while (!a.dead && g.animals.t - t0 < 700) { g.env.update(0.05); g.animals.update(0.05) }
    ;(res[w] ??= []).push(`${h ? h.organs.join('/') + (h.bones.length ? '+' + h.bones.join('/') : '') + (h.through ? ' 貫通' : '') : 'miss'} -> ${a.dead ? 'dead' : 'alive'} ${(g.animals.t - t0).toFixed(0)}s ${Math.hypot(a.x - x0, a.z - z0).toFixed(0)}m`)
  }
  console.log(res)
}
