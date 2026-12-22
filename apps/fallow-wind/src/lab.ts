import './ui/style.css'
import { Env, type WeatherName } from './core/env.ts'
import { World } from './world/world.ts'
import type { WorldData } from './world/worldgen.ts'
import { View } from './view.ts'
import { Herd, type Seen } from './render/animals.ts'
import { Rig, type Act } from './sim/pose.ts'
import { SPECIES, makeIndiv, type SpeciesId } from './sim/species.ts'
import { DRY } from './world/worldgen.ts'
import { Rng } from './core/math.ts'
import { Air } from './render/marks.ts'

const q = new URLSearchParams(location.search)
const seed = Number(q.get('seed') ?? 7)
const worker = new Worker(new URL('./world/gen.worker.ts', import.meta.url), { type: 'module' })
const data = await new Promise<{ world: WorldData; tex: Float32Array[] }>((res) => {
  worker.onmessage = (e) => e.data.world && res(e.data)
  worker.postMessage({ seed })
})
const world = new World(data.world)
const env = new Env(seed)
const view = new View(world, env, 'high')
view.bare = q.has('bare')
const flesh = Herd.load(() => {})
await view.init(data.tex, () => {})
const herd = new Herd(view.tex)
herd.setup(await flesh)
herd.onAdd = () => view.sky.csm.updateFrustums()
view.scene.add(herd.group)
const air = new Air(view.tex)
view.scene.add(air.group)
const w = window as unknown as Record<string, unknown>
w.view = view
w.world = world
interface Pose { sid: SpeciesId; seed?: number; male?: boolean; act?: Act; speed?: number; t?: number; x: number; z: number; yaw: number; turn?: number; wound?: [number, number, number, number]; look?: number; tail?: number }
let seen: Seen[] = []
let uid = 1
const ground = { h: (x: number, z: number) => world.heightAt(x, z), water: (x: number, z: number) => (world.waterLevel(x, z) === DRY ? -1e9 : world.waterLevel(x, z)) }
const animate = (dt: number) => {
  for (const s of seen) {
    const g = s.rig as Rig & { turn: number }
    g.yaw += (g.turn ?? 0) * dt
    if (g.speed > 0) {
      g.x += Math.sin(g.yaw) * g.speed * dt
      g.z -= Math.cos(g.yaw) * g.speed * dt
    }
    g.step(dt)
    g.solve()
  }
}
w.pose = (list: Pose[]) => {
  seen = list.map((p) => {
    let i = makeIndiv(p.sid, new Rng(p.seed ?? 5), true)
    for (let k = 1; p.male !== undefined && i.male !== p.male; k++) i = makeIndiv(p.sid, new Rng((p.seed ?? 5) + k), true)
    const r = new Rig(SPECIES[p.sid]!, i.scale, i.bulk, ground) as Rig & { turn: number }
    r.place(p.x, p.z, p.yaw)
    r.speed = p.speed ?? 0
    r.turn = p.turn ?? 0
    r.setAct(p.act ?? (p.speed ? 'move' : 'stand'))
    r.look.wy = p.look ?? 0
    r.tailWant = p.tail ?? 0
    return { id: uid++, rig: r, indiv: i, lid: p.act === 'sleep' || p.act === 'dead' ? 1 : 0, wound: p.wound ?? [0, 0, 0, 0] }
  })
  list.forEach((p, i) => {
    const r = seen[i]!.rig
    const T = p.t ?? 3
    if (r.speed) {
      r.x -= Math.sin(p.yaw) * r.speed * T
      r.z += Math.cos(p.yaw) * r.speed * T
      r.place(r.x, r.z, p.yaw)
    }
    for (let k = 0; k < T * 60; k++) {
      const s = seen
      seen = [s[i]!]
      animate(1 / 60)
      seen = s
    }
  })
}
w.shot = async (o: { x: number; z: number; h?: number; yaw: number; pitch?: number; time: number; weather: WeatherName; fov?: number; frames?: number; wind?: { dir: number; speed: number }; step?: number }) => {
  env.forceWeather = o.weather
  env.time = o.time
  env.frozen = true
  env.forceWind = o.wind ?? null
  env.snap()
  env.update(0)
  view.cam.position.set(o.x, world.heightAt(o.x, o.z) + (o.h ?? 1.65), o.z)
  view.cam.rotation.set(o.pitch ?? 0, -o.yaw, 0, 'YXZ')
  view.setFov(o.fov ?? 62)
  const n = o.frames ?? 10
  for (let i = 0; i < n; i++) {
    env.update(1 / 30)
    if (o.step) animate(o.step)
    herd.update(seen, view.cam, view.cam.position)
    air.update(1 / 30, (x, z, o) => env.windAt(x, z, o))
    view.update(1 / 30, i === 0)
    view.render()
    await (view.r.backend as unknown as { device: GPUDevice }).device.queue.onSubmittedWorkDone()
  }
}
w.ready = true
