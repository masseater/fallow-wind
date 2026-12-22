import type { Bus } from '../core/bus.ts'
import type { Env } from '../core/env.ts'
import { Rng, clamp, lerp } from '../core/math.ts'
import type { World } from '../world/world.ts'
import type { Animal, Animals, Wound } from './animals.ts'
import { slabDist, slabs, type Slab } from './body.ts'
import { prims, type Prim } from './flesh.ts'
import { BONE, SPECIES, organs, type Organ } from './species.ts'

export type Weapon = 'rifle' | 'bow'
export const ARMS = {
  rifle: { v: 860, drag: 0.00078, mass: 0.0117, zero: 100, sight: 0.045 },
  bow: { v: 88, drag: 0.0017, mass: 0.029, zero: 20, sight: 0.06 },
} as const
export interface Shot {
  id: number
  weapon: Weapon
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  ox: number
  oy: number
  oz: number
  t: number
  alive: boolean
  stuck: { animal: Animal | null; bone: number; at: [number, number, number] } | null
  path: [number, number, number][]
}
export interface Hit {
  weapon: Weapon
  distance: number
  energy: number
  organs: string[]
  bones: string[]
  entry: [number, number, number]
  exit: [number, number, number]
  through: boolean
  instant: boolean
  t: number
}
const G = 9.81
export const fall = (w: Weapon, d: number, zero: number = ARMS[w].zero) => {
  const a = ARMS[w]
  const t = (q: number) => (Math.exp(a.drag * q) - 1) / (a.drag * a.v)
  const drop = (q: number) => 0.5 * G * t(q) ** 2 * (1 - 0.33 * a.drag * q)
  return drop(d) - ((drop(zero) + a.sight) * d) / zero + a.sight
}
export const zeroAngle = (w: Weapon, zero: number = ARMS[w].zero) => {
  const a = ARMS[w]
  const t = (Math.exp(a.drag * zero) - 1) / (a.drag * a.v)
  return Math.atan((0.5 * G * t * t * (1 - 0.33 * a.drag * zero) + a.sight) / zero)
}

type Part = Prim | Slab
const cache = new Map<number, { p: Part[]; o: Organ[] }>()
const model = (sid: number, male: boolean) => {
  const k = sid * 2 + (male ? 1 : 0)
  let m = cache.get(k)
  if (!m) {
    const s = SPECIES[sid]!
    m = { p: [...slabs(s, male, 2), ...prims(s, male).filter((q) => !q.cut)], o: organs(s) }
    cache.set(k, m)
  }
  return m
}
const inPrim = (p: Part, x: number, y: number, z: number) => {
  if ('u' in p) return slabDist(p, x, y, z) < 0
  const cx = (p.a[0] + p.b[0]) / 2
  const px = (x - cx) / p.sx + cx - p.a[0], py = y - p.a[1], pz = z - p.a[2]
  const bx = p.b[0] - p.a[0], by = p.b[1] - p.a[1], bz = p.b[2] - p.a[2]
  const l2 = bx * bx + by * by + bz * bz
  const t = l2 > 1e-9 ? clamp((px * bx + py * by + pz * bz) / l2) : 0
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) < lerp(p.ra, p.rb, t) * 1.04
}
const seg = (p: readonly number[], a: readonly number[], b: readonly number[]) => {
  const d = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!]
  const l = d[0]! ** 2 + d[1]! ** 2 + d[2]! ** 2
  const t = clamp(((p[0]! - a[0]!) * d[0]! + (p[1]! - a[1]!) * d[1]! + (p[2]! - a[2]!) * d[2]!) / l)
  return Math.hypot(p[0]! - a[0]! - d[0]! * t, p[1]! - a[1]! - d[1]! * t, p[2]! - a[2]! - d[2]! * t)
}

export class Ballistics {
  shots: Shot[] = []
  hits = new Map<number, Hit[]>()
  world: World
  env: Env
  bus: Bus
  animals: Animals
  id = 1
  rng: Rng
  last: { hit: Hit | null; animal: Animal | null; what: string } | null = null
  private w = { x: 0, z: 0 }
  constructor(w: World, e: Env, b: Bus, a: Animals) {
    this.world = w
    this.env = e
    this.bus = b
    this.animals = a
    this.rng = new Rng(w.seed + 3)
  }
  fire(weapon: Weapon, o: [number, number, number], d: [number, number, number], power = 1) {
    const v = ARMS[weapon].v * power
    const s: Shot = { id: this.id++, weapon, x: o[0], y: o[1], z: o[2], vx: d[0] * v, vy: d[1] * v, vz: d[2] * v, ox: o[0], oy: o[1], oz: o[2], t: 0, alive: true, stuck: null, path: [[...o]] }
    this.shots.push(s)
    if (this.shots.length > 24) this.shots.shift()
    this.bus.emit('shot', { x: o[0], y: o[1], z: o[2], weapon })
    return s
  }
  update(dt: number) {
    for (const s of this.shots) {
      if (!s.alive) continue
      const n = s.weapon === 'rifle' ? 12 : 6
      const h = dt / n
      for (let i = 0; i < n && s.alive; i++) this.step(s, h)
    }
  }
  private step(s: Shot, h: number) {
    const a = ARMS[s.weapon]
    this.env.windAt(s.x, s.z, this.w)
    const rx = s.vx - this.w.x, ry = s.vy, rz = s.vz - this.w.z
    const v = Math.hypot(rx, ry, rz)
    s.vx -= a.drag * v * rx * h
    s.vy -= (a.drag * v * ry + G) * h
    s.vz -= a.drag * v * rz * h
    const nx = s.x + s.vx * h, ny = s.y + s.vy * h, nz = s.z + s.vz * h
    s.t += h
    const p0: [number, number, number] = [s.x, s.y, s.z], p1: [number, number, number] = [nx, ny, nz]
    let end = 1, what: 'ground' | 'tree' | 'water' | '' = ''
    const L = Math.hypot(nx - s.x, ny - s.y, nz - s.z)
    const m = Math.max(1, Math.ceil(L / 1.5))
    for (let i = 1; i <= m; i++) {
      const t = i / m, x = lerp(s.x, nx, t), y = lerp(s.y, ny, t), z = lerp(s.z, nz, t)
      const g = this.world.heightAt(x, z), w = this.world.waterLevel(x, z)
      if (y < g || (w > g && y < w)) {
        end = t
        what = w > g ? 'water' : 'ground'
        break
      }
    }
    const tr = this.world.trunkHit(s.x, s.y, s.z, nx, ny, nz)
    if (tr >= 0 && tr < end) {
      end = tr
      what = 'tree'
    }
    let best: { a: Animal; t: number } | null = null
    for (const an of this.animals.list) {
      if (an.collected) continue
      const R = an.s.j.head[1] * an.i.scale * 1.25
      const cx = an.x - s.x, cy = this.world.heightAt(an.x, an.z) + R * 0.45 - s.y, cz = an.z - s.z
      const ux = (nx - s.x) / L, uy = (ny - s.y) / L, uz = (nz - s.z) / L
      const q = clamp(cx * ux + cy * uy + cz * uz, 0, L)
      if (Math.hypot(cx - ux * q, cy - uy * q, cz - uz * q) > R) continue
      const hit = this.pierce(an, [s.x + ux * (q - R * 1.2), s.y + uy * (q - R * 1.2), s.z + uz * (q - R * 1.2)], [ux, uy, uz], R * 2.4, s, false)
      if (hit === null) continue
      const t = (q - R * 1.2 + hit) / L
      if (t <= end + 0.02 && t > -0.3 && (!best || t < best.t)) best = { a: an, t }
    }
    if (best) {
      const an = best.a
      const R = an.s.j.head[1] * an.i.scale * 1.25
      const u: [number, number, number] = [(nx - s.x) / L, (ny - s.y) / L, (nz - s.z) / L]
      const q = best.t * L - 0.1
      this.pierce(an, [s.x + u[0] * q, s.y + u[1] * q, s.z + u[2] * q], u, R * 2.4, s, true)
      return
    }
    s.x = lerp(p0[0], p1[0], end)
    s.y = lerp(p0[1], p1[1], end)
    s.z = lerp(p0[2], p1[2], end)
    if (s.path.length < 400) s.path.push([s.x, s.y, s.z])
    if (what) {
      s.alive = false
      this.last = { hit: null, animal: null, what }
      if (s.weapon === 'bow' && what !== 'water') s.stuck = { animal: null, bone: 0, at: [s.x, s.y, s.z] }
      this.bus.emit('impact', { x: s.x, y: s.y, z: s.z, what })
    } else if (s.t > 6 || Math.abs(s.x) > 2300 || Math.abs(s.z) > 2300) s.alive = false
  }
  private pierce(a: Animal, o: [number, number, number], u: [number, number, number], len: number, s: Shot, apply: boolean): number | null {
    const m = model(a.i.species, a.i.male)
    const r = a.rig
    if (!a.near) {
      r.place(a.x, a.z, a.yaw)
      r.setAct(a.dead ? 'dead' : a.act)
    }
    r.solve()
    const byBone = new Map<number, Part[]>()
    for (const p of m.p) byBone.set(p.bone, [...(byBone.get(p.bone) ?? []), p])
    const e = [o[0] + u[0] * len, o[1] + u[1] * len, o[2] + u[2] * len] as const
    const rays = [...byBone.keys()].map((b) => ({ b, a: r.boneLocal(b, o), e: r.boneLocal(b, e), p: byBone.get(b)! }))
    const step = apply ? 0.008 : 0.02
    const N = Math.ceil(len / step)
    let first = -1, last = -1, bone = 0
    const inside: { t: number; b: number }[] = []
    for (let i = 0; i <= N; i++) {
      const t = i / N
      for (const q of rays) {
        const x = lerp(q.a[0], q.e[0], t) / a.i.bulk, y = lerp(q.a[1], q.e[1], t), z = lerp(q.a[2], q.e[2], t)
        if (q.p.some((p) => inPrim(p, x, y, z))) {
          if (first < 0) {
            first = t
            bone = q.b
            if (!apply) return t * len
          }
          last = t
          inside.push({ t, b: q.b })
          break
        }
      }
    }
    if (first < 0) return null
    const v = Math.hypot(s.vx, s.vy, s.vz)
    const energy = 0.5 * ARMS[s.weapon].mass * v * v
    let left = s.weapon === 'rifle' ? energy : energy * 9
    const flesh = s.weapon === 'rifle' ? 2300 : 1450
    const found = new Map<string, number>(), bones = new Set<string>()
    const k = a.i.scale
    const wide = s.weapon === 'rifle' ? 0.03 : 0.018
    let stop = last
    const j = a.s.j
    const side = (p: readonly [number, number, number], q: number) => [p[0] * q, p[1], p[2]]
    const th = rays.find((q) => q.b === BONE.thorax)!
    for (const q of inside) {
      left -= flesh * step * (len / (N * step))
      const at = (b: number) => {
        const ray = rays.find((z) => z.b === b)
        if (!ray) return null
        return [lerp(ray.a[0], ray.e[0], q.t) / a.i.bulk, lerp(ray.a[1], ray.e[1], q.t), lerp(ray.a[2], ray.e[2], q.t)] as const
      }
      const hitBone = (name: string, cost: number) => {
        if (!bones.has(name)) {
          bones.add(name)
          left -= cost
        }
      }
      for (const g of m.o) {
        const p = at(g.bone)
        if (!p) continue
        const d = Math.hypot((p[0] - g.c[0]) / (g.r[0] + wide / k), (p[1] - g.c[1]) / (g.r[1] + wide / k), (p[2] - g.c[2]) / (g.r[2] + wide / k))
        if (d < 1) {
          const key = g.name === 'lung' ? (g.c[0] > 0 ? 'lungL' : 'lungR') : g.name
          found.set(key, Math.max(found.get(key) ?? 0, 1.05 - d * 0.6))
        }
      }
      const sp = 0.026 * (j.thorax[1] / 0.89)
      const pb = q.b <= 3 ? at(q.b) : null
      if (pb) {
        const c = [j.pelvis, j.loin, j.thorax, j.chest]
        const y = (z: number) => {
          for (let i = 0; i < 3; i++) if (z <= c[i]![2] && z >= c[i + 1]![2]) return lerp(c[i]![1], c[i + 1]![1], (z - c[i]![2]) / (c[i + 1]![2] - c[i]![2]))
          return z > c[0]![2] ? c[0]![1] : c[3]![1]
        }
        if (Math.hypot(pb[0], pb[1] - (y(pb[2]) - sp * 1.2)) < sp + wide * 0.5) {
          hitBone('背骨', 900)
          found.set('spine', 1)
        }
      }
      if (q.b === BONE.neck1 || q.b === BONE.neck2) {
        const p = at(q.b)!
        const A = q.b === BONE.neck1 ? j.neck1 : j.neck2, C = q.b === BONE.neck1 ? j.neck2 : j.head
        if (seg(p, A, C) < sp * 0.9 + wide * 0.5) {
          hitBone('首の骨', 700)
          found.set('spine', 1)
        } else found.set('neck', 1)
      }
      if (q.b === BONE.head) {
        const p = at(q.b)!
        const c = [0, j.head[1] + (j.ear[1] - j.head[1]) * 0.15, lerp(j.head[2], j.muzzle[2], 0.13)]
        const rr = 0.045 * (j.head[1] - j.neck2[1] > 0.1 ? 1 : 0.8) * (a.i.species === 1 ? 1.75 : a.i.species === 4 ? 0.35 : 1)
        if (Math.hypot(p[0] - c[0]!, p[1] - c[1]!, p[2] - c[2]!) < rr + wide * 0.6) {
          hitBone('頭骨', 500)
          found.set('brain', 1)
        } else found.set('jaw', 1)
      }
      for (const [b0, names] of [[BONE.scapL, '肩甲骨'], [BONE.scapR, '肩甲骨'], [BONE.humL, '上腕骨'], [BONE.humR, '上腕骨'], [BONE.radL, '前脚の骨'], [BONE.radR, '前脚の骨'], [BONE.canL, '前脚の骨'], [BONE.canR, '前脚の骨'], [BONE.femL, '大腿骨'], [BONE.femR, '大腿骨'], [BONE.tibL, '後ろ脚の骨'], [BONE.tibR, '後ろ脚の骨'], [BONE.metL, '後ろ脚の骨'], [BONE.metR, '後ろ脚の骨']] as const) {
        const p = at(b0)
        if (!p) continue
        const sd = p[0] > 0 ? 1 : -1
        const map: Record<string, [readonly [number, number, number], readonly [number, number, number], number]> = {
          肩甲骨: [j.scap, j.hum, 1.5], 上腕骨: [j.hum, j.rad, 1], 前脚の骨: b0 === BONE.radL || b0 === BONE.radR ? [j.rad, j.can, 0.8] : [j.can, j.fet, 0.7], 大腿骨: [j.fem, j.tib, 1], 後ろ脚の骨: b0 === BONE.tibL || b0 === BONE.tibR ? [j.tib, j.met, 0.8] : [j.met, j.fetH, 0.7],
        }
        const right = b0 >= BONE.scapR && b0 <= BONE.hoofR ? -1 : b0 >= BONE.femR ? -1 : 1
        if (sd !== right) continue
        const [A, C, w] = map[names]!
        if (seg(p, side(A, right), side(C, right)) < 0.016 * (j.thorax[1] / 0.89) * w + wide * 0.35) hitBone(names, names === '肩甲骨' ? 260 : 650)
      }
      if (q.b >= BONE.radL && q.b !== BONE.scapR && q.b !== BONE.humR && q.b !== BONE.femL && q.b !== BONE.femR) found.set('leg', 1)
      else if (q.b === BONE.femL || q.b === BONE.femR) found.set('haunch', 1)
      else if (q.b === BONE.scapL || q.b === BONE.scapR || q.b === BONE.humL || q.b === BONE.humR) found.set('shoulder', 1)
      if (left <= 0) {
        stop = q.t
        break
      }
    }
    const through = left > 0
    const P = (t: number) => [o[0] + u[0] * len * t, o[1] + u[1] * len * t, o[2] + u[2] * len * t] as [number, number, number]
    const inP = P(first), outP = P(through ? last : stop)
    const T = (t: number): [number, number, number] => [lerp(th.a[0], th.e[0], t), lerp(th.a[1], th.e[1], t), lerp(th.a[2], th.e[2], t)]
    const names = [...found.keys()]
    const arrow = s.weapon === 'bow'
    const wounds: Wound[] = []
    const at = r.boneLocal(bone, inP)
    const sizeK = 90 / Math.max(3, a.i.mass)
    const add = (organ: string, bleed: number) => wounds.push({ organ, bleed: bleed * clamp(Math.pow(sizeK, 0.22), 0.65, 1.7), at })
    let instant = false
    if (found.has('brain')) instant = true
    if (found.has('spine')) instant = true
    if (found.has('heart')) add('heart', 0.085 * found.get('heart')!)
    const lungs = (found.has('lungL') ? 1 : 0) + (found.has('lungR') ? 1 : 0)
    if (lungs) add('lung', (lungs === 2 ? 0.045 : 0.017) * (arrow ? 1 : 1.1))
    if (found.has('artery')) add('artery', 0.06)
    if (found.has('liver')) add('liver', 0.0085)
    if (found.has('gut')) add('gut', 0.0026)
    if (!wounds.length) {
      if (found.has('neck')) add('neck', 0.006)
      else if (found.has('haunch')) add('haunch', 0.0042)
      else if (found.has('shoulder')) add('shoulder', 0.0034)
      else if (found.has('jaw')) add('jaw', 0.002)
      else if (found.has('leg')) add('leg', 0.0024)
      else add('flesh', 0.0024)
    }
    if (a.i.species === 4 && !arrow) instant = instant || !found.has('leg')
    const dist = Math.hypot(inP[0] - s.ox, inP[1] - s.oy, inP[2] - s.oz)
    const hit: Hit = { weapon: s.weapon, distance: dist, energy, organs: names, bones: [...bones], entry: T(first), exit: T(through ? last : stop), through, instant, t: this.animals.t }
    const was = a.dead
    if (!was) {
      this.hits.set(a.id, [...(this.hits.get(a.id) ?? []), hit])
      this.last = { hit, animal: a, what: 'flesh' }
      a.rig.deathSide = u[0] * Math.cos(a.yaw) + u[2] * Math.sin(a.yaw) > 0 ? 1 : -1
      this.animals.hurt(a, wounds, instant, { x: s.ox, z: s.oz })
      if (!instant) for (let i = 0; i < (through ? 5 : 2); i++) this.animals.traces.add('blood', outP[0] + u[0] * (0.4 + i * 0.35) + this.rng.gauss() * 0.2, outP[2] + u[2] * (0.4 + i * 0.35) + this.rng.gauss() * 0.2, a.yaw, a.i.species, a.id, this.rng.range(0.3, 0.8))
      this.bus.emit('hit', { id: a.id, organs: names, x: inP[0], y: inP[1], z: inP[2] })
    }
    this.bus.emit('impact', { x: inP[0], y: inP[1], z: inP[2], what: 'flesh' })
    if (arrow && !through) {
      s.alive = false
      s.stuck = { animal: a, bone, at: r.boneLocal(bone, P(Math.min(stop, first + 0.25 / len))) }
      s.x = inP[0]
      s.y = inP[1]
      s.z = inP[2]
    } else {
      const f = through ? Math.sqrt(clamp(left / (arrow ? energy * 9 : energy), 0.02, 1)) : 0
      s.x = outP[0] + u[0] * 0.05
      s.y = outP[1] + u[1] * 0.05
      s.z = outP[2] + u[2] * 0.05
      s.vx *= f * 0.8
      s.vy *= f * 0.8
      s.vz *= f * 0.8
      if (f < 0.1) s.alive = false
    }
    return first * len
  }
}
