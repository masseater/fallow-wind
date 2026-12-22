import type { Env } from '../core/env.ts'
import { clamp, hash2 } from '../core/math.ts'
import type { World } from '../world/world.ts'
import type { SpeciesId } from './species.ts'

export const TRACE = ['track', 'scat', 'browse', 'bed', 'blood'] as const
export type TraceKind = (typeof TRACE)[number]
export interface Trace {
  id: number
  kind: TraceKind
  x: number
  z: number
  yaw: number
  species: SpeciesId
  owner: number
  size: number
  born: number
  strength: number
  seen: boolean
  fresh: number
}
const CELL = 32
const LIFE: Record<TraceKind, number> = { track: 14, scat: 40, browse: 40, bed: 30, blood: 14 }

export class Traces {
  list = new Map<number, Trace>()
  grid = new Map<number, Set<number>>()
  next = 1
  order: number[] = []
  max = 24000
  version = 0
  world: World
  env: Env
  sweep = 0
  constructor(w: World, e: Env) {
    this.world = w
    this.env = e
  }
  key(x: number, z: number) {
    return Math.floor((x + 2048) / CELL) * 1000 + Math.floor((z + 2048) / CELL)
  }
  add(kind: TraceKind, x: number, z: number, yaw: number, species: SpeciesId, owner: number, size: number, fresh = 1, born = this.env.hours) {
    let s = 1
    if (kind === 'track') {
      const g = this.world.groundAt(x, z)
      s = g === 'mud' ? 1 : g === 'moss' ? 0.62 : g === 'gravel' ? 0.4 : g === 'needle' ? 0.5 : g === 'grass' ? 0.42 : 0
      s = clamp(s + 0.25 * this.env.wet)
      if (s <= 0.25 || (g === 'grass' && hash2(this.next, 3) < 0.45)) return
    } else if (this.world.waterDepth(x, z) > 0.02) return
    const t: Trace = { id: this.next++, kind, x, z, yaw, species, owner, size, born, strength: s, seen: false, fresh }
    this.list.set(t.id, t)
    this.order.push(t.id)
    const k = this.key(x, z)
    let c = this.grid.get(k)
    if (!c) this.grid.set(k, (c = new Set()))
    c.add(t.id)
    this.version++
    if (this.order.length > this.max) for (const id of this.order.splice(0, 400)) this.drop(id)
  }
  drop(id: number) {
    const t = this.list.get(id)
    if (!t) return
    this.list.delete(id)
    const k = this.key(t.x, t.z), c = this.grid.get(k)
    c?.delete(id)
    if (c && !c.size) this.grid.delete(k)
  }
  age(t: Trace) {
    return this.env.hours - t.born
  }
  visible(t: Trace) {
    return t.strength * clamp(1 - this.age(t) / LIFE[t.kind])
  }
  near(x: number, z: number, r: number, f: (t: Trace, d: number) => void) {
    const n = Math.ceil(r / CELL)
    const cx = Math.floor((x + 2048) / CELL), cz = Math.floor((z + 2048) / CELL)
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const c = this.grid.get((cx + i) * 1000 + cz + j)
      if (c) for (const id of c) {
        const t = this.list.get(id)!
        const d = Math.hypot(t.x - x, t.z - z)
        if (d <= r) f(t, d)
      }
    }
  }
  update(dt: number) {
    this.sweep += dt
    if (this.sweep < 5) return
    const wash = this.env.weather.rain * (this.sweep / 150)
    this.sweep = 0
    let n = 0
    for (const id of this.order) {
      const t = this.list.get(id)
      if (!t) continue
      if (t.kind === 'track' || t.kind === 'blood') t.strength -= wash * 0.4
      if (this.visible(t) < 0.03) {
        this.drop(id)
        this.version++
      } else this.order[n++] = id
    }
    this.order.length = n
  }
}
export const ageWord = (h: number) => {
  const m = h * 60
  return m < 12 ? 'ついさっき' : m < 40 ? '三十分ほど前' : m < 90 ? '一時間ほど前' : h < 3.5 ? '二、三時間前' : h < 7 ? '半日たたない' : h < 14 ? '半日ほど前' : '一日以上前'
}
export const compass = (yaw: number) => ['北', '北東', '東', '南東', '南', '南西', '西', '北西'][((Math.round(yaw / (Math.PI / 4)) % 8) + 8) % 8]!
