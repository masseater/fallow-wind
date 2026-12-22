import type { Bus } from '../core/bus.ts'
import type { Env } from '../core/env.ts'
import { Rng, clamp, damp, hash2, lerp, smooth, wrapAngle } from '../core/math.ts'
import type { World } from '../world/world.ts'
import { DRY, HALF, type Zone } from '../world/worldgen.ts'
import { Nav } from './nav.ts'
import { Rig, type Act } from './pose.ts'
import type { Scent } from './scent.ts'
import { SPECIES, makeIndiv, type Indiv, type Species, type SpeciesId } from './species.ts'
import type { Traces } from './traces.ts'

export interface Hunter {
  x: number
  y: number
  z: number
  eye: number
  size: number
  speed: number
  light: number
}
export interface Wound {
  organ: string
  bleed: number
  at: [number, number, number]
}
export type Level = 0 | 1 | 2 | 3
type Doing = 'feed' | 'water' | 'rest'
export type Sense = 'sight' | 'sound' | 'smell' | 'herd' | 'wolf' | 'hit' | ''

export class Animal {
  id: number
  i: Indiv
  s: Species
  rig: Rig
  herd!: Herd
  x: number
  z: number
  yaw: number
  speed = 0
  want = 0
  level: Level = 0
  susp = 0
  why: Sense = ''
  threat = { x: 0, z: 0, t: -1e9 }
  act: Act = 'stand'
  timer = 0
  spot: [number, number] | null = null
  lookT = 0
  fleeT = 0
  fleeYaw = 0
  resolve = 0
  sentinel = false
  calls = 0
  curious: { x: number; z: number; t: number } | null = null
  blood = 1
  wounds: Wound[] = []
  dead = false
  drop = 0
  diedAt = 0
  firstHit = 0
  collected = false
  hitX = 0
  hitZ = 0
  bedT = 0
  near = false
  acc = 0
  trackD = 0
  bloodD = 0
  senseT: number
  react = -1
  reactLevel: Level = 0
  tired = 0
  sense = { sight: 0, sound: 0, smell: 0 }
  off: [number, number] = [0, 0]
  rng: Rng
  dug = 0
  constructor(id: number, i: Indiv, x: number, z: number, g: ConstructorParameters<typeof Rig>[3], rng: Rng) {
    this.id = id
    this.i = i
    this.s = SPECIES[i.species]!
    this.rig = new Rig(this.s, i.scale, i.bulk, g)
    this.x = x
    this.z = z
    this.yaw = rng.next() * 6.28
    this.rng = rng
    this.senseT = rng.next()
    this.rig.place(x, z, this.yaw)
  }
  get eyeH() {
    return this.s.j.head[1] * this.i.scale * (this.act === 'graze' || this.act === 'drink' || this.act === 'lie' ? 0.5 : 1)
  }
}
export interface Herd {
  id: number
  species: SpeciesId
  members: Animal[]
  leader: Animal
  doing: Doing
  zone: Zone
  zones: Record<Doing, Zone[]>
  path: [number, number][]
  goalT: number
  moving: boolean
  scare: number
  hunt: Animal | null
  held?: boolean
}
interface Noise { x: number; z: number; loud: number; t: number; kind: 'step' | 'shot' | 'call' | 'alarm'; by: SpeciesId | -1 }

export class Animals {
  list: Animal[] = []
  herds: Herd[] = []
  world: World
  env: Env
  bus: Bus
  nav: Nav
  scent: Scent
  traces: Traces
  noises: Noise[] = []
  hunter: Hunter | null = null
  rng: Rng
  t = 0
  detail = 420
  corpses: Animal[] = []
  alerted = { total: 0, spotted: 0 }
  ground: { h: (x: number, z: number) => number; water: (x: number, z: number) => number }
  constructor(w: World, e: Env, bus: Bus, scent: Scent, traces: Traces) {
    this.world = w
    this.env = e
    this.bus = bus
    this.scent = scent
    this.traces = traces
    this.nav = new Nav(w)
    this.rng = new Rng(w.seed * 7 + 5)
    this.ground = { h: (x, z) => w.heightAt(x, z), water: (x, z) => (w.waterLevel(x, z) === DRY ? -1e9 : w.waterLevel(x, z)) }
    this.populate()
    bus.on('step', (s) => s.who === 'player' && this.noises.push({ x: s.x, z: s.z, loud: s.loud, t: this.t, kind: 'step', by: -1 }))
    bus.on('shot', (s) => this.noises.push({ x: s.x, z: s.z, loud: s.weapon === 'rifle' ? 60 : 1.6, t: this.t, kind: 'shot', by: -1 }))
    bus.on('call', (c) => c.who === 'player' && this.lure(c.x, c.z, c.kind))
    bus.on('impact', (s) => this.noises.push({ x: s.x, z: s.z, loud: 1.4, t: this.t, kind: 'step', by: -1 }))
  }
  private populate() {
    const z = this.world.d.zones, r = this.rng
    const by = (k: Doing) => z.filter((q) => q.kind === k)
    const feeds = by('feed')
    const sp = this.world.d.spawn
    let id = 1
    for (const s of SPECIES) {
      let n = 0, h = 0
      while (n < s.count) {
        const size = Math.min(s.count - n + 1, r.int(s.herd[0], s.herd[1]))
        let home = feeds[Math.floor(r.next() * feeds.length)]!
        if (s.id === 0 && h === 0) home = [...feeds].sort((a, b) => Math.abs(Math.hypot(a.x - sp.x, a.z - sp.z) - 260) - Math.abs(Math.hypot(b.x - sp.x, b.z - sp.z) - 260))[0]!
        if (s.id === 3) for (let k = 0; k < 30 && Math.hypot(home.x - sp.x, home.z - sp.z) < 1100; k++) home = feeds[Math.floor(r.next() * feeds.length)]!
        const local = (k: 'feed' | 'rest', m: number): Zone[] => {
          const o: Zone[] = []
          for (let q = 0; q < 160 && o.length < m; q++) {
            const g = r.next() * 6.28, R = r.range(80, s.id === 4 ? 170 : 290)
            const x = home.x + Math.cos(g) * R, y = home.z + Math.sin(g) * R
            const c = this.world.canopy(x, y)
            if (this.nav.bad(x, y) || this.world.slopeAt(x, y) > 0.4 || this.world.waterDepth(x, y) > 0) continue
            if (k === 'feed' ? c > 0.3 || this.world.splat(x, y, 2) > 0.4 : c < 0.45) continue
            if (o.some((e) => Math.hypot(e.x - x, e.z - y) < 90)) continue
            o.push({ kind: k, x, z: y, cover: c })
          }
          return o.length ? o : near(k, 1)
        }
        const near = (k: Doing, m: number) => by(k).sort((a, b) => Math.hypot(a.x - home.x, a.z - home.z) - Math.hypot(b.x - home.x, b.z - home.z)).slice(0, m)
        const zones = { feed: s.id === 3 ? near('feed', 6) : [home, ...local('feed', 2)], water: near('water', s.id === 3 ? 2 : 1), rest: local('rest', 2) }
        const members: Animal[] = []
        for (let k = 0; k < size; k++) {
          const x = home.x + r.gauss() * 9, y = home.z + r.gauss() * 9
          members.push(new Animal(id++, makeIndiv(s.id, r, k === 0 && r.next() < 0.7), x, y, this.ground, new Rng(id * 77 + this.world.seed)))
        }
        const herd: Herd = { id: this.herds.length, species: s.id, members, leader: members[0]!, doing: 'feed', zone: home, zones, path: [], goalT: 0, moving: false, scare: 0, hunt: null }
        members.forEach((a, k) => {
          a.herd = herd
          a.off = k ? [r.gauss() * 3.2, 3 + k * 2.6 + r.range(0, 2)] : [0, 0]
          a.i.scale > 0.4 && this.list.push(a)
        })
        this.herds.push(herd)
        n += size
        h++
      }
    }
  }
  plan(h: Herd): Doing {
    const t = this.env.time, d = SPECIES[h.species]!.diurnal
    const o = (hash2(h.id, this.env.day, this.world.seed) - 0.5) * 1.2
    const q = t + o
    if (q >= d[0]! && q < d[1]!) return 'feed'
    if (q >= d[1]! && q < d[2]!) return 'water'
    if (q >= d[2]! && q < d[3]!) return 'rest'
    if (q >= d[3]! && q < d[4]! - 1.1) return 'feed'
    if (q >= d[4]! - 1.1 && q < d[4]!) return 'water'
    return Math.floor(q / 2.5) % 3 === 0 ? 'feed' : 'rest'
  }
  private lure(x: number, z: number, kind: string) {
    for (const a of this.list) {
      if (a.dead || a.i.species !== 0 || a.level >= 2 || kind !== 'grunt') continue
      const d = Math.hypot(a.x - x, a.z - z)
      if (d > 280 * (1 - 0.4 * this.env.weather.rain)) continue
      a.calls++
      const k = (a.i.male && a.i.age > 1.5 ? 0.85 : 0.22) * Math.exp(-0.28 * (a.calls - 1)) * (d < 45 ? 0.4 : 1)
      if (a.calls > 5) {
        a.susp = Math.max(a.susp, 0.4)
        a.threat = { x, z, t: this.t }
        a.why = 'sound'
      } else if (a.rng.next() < k) {
        const w = this.env.wind, l = Math.hypot(w.x, w.z) || 1
        const side = a.i.age > 4.5 ? 28 : 8
        a.curious = { x: x + (w.x / l) * side + a.rng.gauss() * 6, z: z + (w.z / l) * side + a.rng.gauss() * 6, t: this.t }
      } else {
        a.lookT = 3
        a.threat = { x, z, t: this.t }
      }
    }
  }
  light() {
    const t = this.env.time
    const day = smooth(4.8, 7, t) * smooth(20.2, 18, t)
    return lerp(0.12, 1, day) * (1 - 0.25 * this.env.weather.cloud)
  }
  private raise(a: Animal, amount: number, why: Sense, x: number, z: number) {
    if (a.dead) return
    a.susp = Math.min(1.6, a.susp + amount)
    if (amount > 0.004) {
      a.threat = { x, z, t: this.t }
      a.why = why
    }
  }
  private perceive(a: Animal, dt: number) {
    const H = this.hunter
    a.sense.sight = a.sense.sound = a.sense.smell = 0
    if (H) {
      const dx = H.x - a.x, dz = H.z - a.z, d = Math.hypot(dx, dz)
      const s = a.s
      if (d < 420) {
        const gy = this.world.heightAt(a.x, a.z)
        const face = a.yaw + a.rig.look.yaw
        const ang = Math.abs(wrapAngle(Math.atan2(dx, -dz) - face))
        const head = a.act === 'graze' || a.act === 'drink'
        const fov = s.fov * (head ? 0.72 : 1)
        if (ang < fov && a.act !== 'sleep') {
          const vis = this.world.sight(a.x, gy + a.eyeH, a.z, H.x, H.y + H.eye * 0.75, H.z)
          const fog = Math.exp((-3.0 * d) / this.env.visibility())
          const motion = 0.16 + 0.55 * smooth(0, 1.6, H.speed) + 0.6 * smooth(1.5, 5, H.speed)
          const reach = s.sight * H.size * Math.sqrt(motion) * lerp(0.35, 1, H.light) * (head ? 0.55 : 1) * (a.act === 'lie' ? 0.75 : 1) * (1 + 0.45 * a.level)
          const q = (reach * vis * fog) / Math.max(3, d)
          a.sense.sight = smooth(0.42, 1.7, q) * (ang < 0.5 ? 1.15 : 1)
          if (a.sense.sight > 0) this.raise(a, a.sense.sight * dt * 0.75 * (1 - 0.45 * s.bold), 'sight', H.x, H.z)
        }
        const c = this.scent.at(a.x, a.z) * s.smell * (1 - 0.3 * this.env.weather.rain)
        a.sense.smell = c
        if (c > 0.045) this.raise(a, smooth(0.045, 0.42, c) * dt * 1.15 * (1 - 0.3 * s.bold), 'smell', H.x, H.z)
        if (d < 7) this.raise(a, dt * 2.5, 'sight', H.x, H.z)
      }
    }
    if (a.i.species !== 3) {
      for (const h of this.herds) if (h.species === 3) for (const w of h.members) {
        if (w.dead) continue
        const d = Math.hypot(w.x - a.x, w.z - a.z)
        const R = a.i.species === 1 ? 32 : 72
        if (d < R && this.world.sight(a.x, this.world.heightAt(a.x, a.z) + a.eyeH, a.z, w.x, this.world.heightAt(w.x, w.z) + 0.6, w.z) > 0.25) this.raise(a, dt * lerp(1.6, 0.35, d / R), 'wolf', w.x, w.z)
      }
    }
  }
  private hearAll() {
    const mask = 1 + 0.12 * this.env.wind.speed + 1.4 * this.env.weather.rain
    for (const n of this.noises) for (const a of this.list) {
      if (a.dead) continue
      const dx = n.x - a.x, dz = n.z - a.z, d = Math.hypot(dx, dz)
      if (d > 1500) continue
      const down = (dx * -this.env.wind.x + dz * -this.env.wind.z) / (d * this.env.wind.speed + 1)
      const lv = ((n.loud * a.s.hear * (1 + 0.25 * down)) / mask) * Math.pow(12 / Math.max(3, d), 1.55) * (a.act === 'sleep' ? 0.6 : a.act === 'graze' ? 0.75 : 1)
      if (n.kind === 'shot' && n.loud > 10) {
        const k = lv * 6
        if (k > 0.12) {
          this.raise(a, clamp(k, 0.3, 1.3), 'sound', n.x, n.z)
          a.calls = 9
        }
      } else if (lv > 0.05) {
        a.sense.sound = lv
        this.raise(a, clamp((lv - 0.05) * 0.8, 0, 0.42), 'sound', n.x, n.z)
      }
    }
    this.noises.length = 0
  }
  private setLevel(a: Animal, l: Level) {
    if (l === a.level) return
    const from = a.level
    a.level = l
    const y = this.world.heightAt(a.x, a.z) + a.eyeH
    this.bus.emit('alert', { id: a.id, from, to: l, x: a.x, y, z: a.z, why: a.why })
    if (l > from) {
      if (this.hunter && a.why !== 'wolf') this.alerted.total++
      if (l >= 2) {
        const kind = l === 3 ? a.s.call : a.i.species === 0 ? 'snort' : a.i.species === 1 ? 'grunt' : a.i.species === 2 ? 'woof' : a.i.species === 3 ? 'growl' : ''
        if (kind && !(a.i.species === 4 && l < 3)) this.bus.emit('call', { x: a.x, y, z: a.z, kind, loud: l === 3 ? 1 : 0.55, size: a.i.scale, who: 'animal' })
      }
      for (const b of a.herd.members) if (b !== a && !b.dead && b.level < l) {
        const d = Math.hypot(a.x - b.x, a.z - b.z)
        if (d > 90) continue
        const want = (l === 3 ? 3 : l - 1) as Level
        if (want > b.level && want > b.reactLevel) {
          b.react = 0.18 + d * 0.018 + b.rng.next() * 0.5
          b.reactLevel = want
          b.threat = { ...a.threat }
        }
      }
      if (l === 3) for (const b of this.list) if (b.herd !== a.herd && !b.dead && b.level < 2 && a.i.species !== 3) {
        const d = Math.hypot(a.x - b.x, a.z - b.z)
        if (d < 110) this.raise(b, 0.35 * (1 - d / 110) + 0.12, 'herd', a.threat.x, a.threat.z)
      }
    }
    if (l === 3) this.startFlee(a)
    if (l >= 1) {
      a.curious = l >= 2 ? null : a.curious
      a.timer = 0
      a.spot = null
    }
  }
  private startFlee(a: Animal) {
    const away = Math.atan2(a.x - a.threat.x, -(a.z - a.threat.z))
    const L = a.herd.leader
    a.fleeYaw = L !== a && L.level === 3 && !L.dead ? L.fleeYaw + a.rng.gauss() * 0.12 : this.escape(a, away)
    a.fleeT = (a.why === 'sight' || a.why === 'hit' || a.why === 'smell' ? 17 : 12) * a.rng.range(0.8, 1.35) * (1 - 0.35 * a.s.bold)
    a.herd.scare = this.t
  }
  private escape(a: Animal, away: number) {
    let best = away, bs = 1e9
    for (let k = -4; k <= 4; k++) {
      const y = away + k * 0.32
      let c = Math.abs(k) * 0.55
      for (const q of [18, 45, 90, 150]) {
        const x = a.x + Math.sin(y) * q, z = a.z - Math.cos(y) * q
        const i = this.nav.idx(x, z)
        c += Math.min(12, this.nav.cost[i]!) * 0.35 - this.nav.cover[i]! * 1.2
        if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 130) c += 14
      }
      if (c < bs) {
        bs = c
        best = y
      }
    }
    return best
  }
  private steer(a: Animal, x: number, z: number, v: number, dt: number) {
    let dx = x - a.x, dz = z - a.z
    const d = Math.hypot(dx, dz) || 1e-3
    dx /= d
    dz /= d
    const R = v > 3 ? 5 : 2.6
    if (a.near) this.world.forTrees(a.x + dx * R * 0.6, a.z + dz * R * 0.6, R, (_, tx, tz, s, k) => {
      if (k === 9) return
      const ex = a.x - tx, ez = a.z - tz, e = Math.hypot(ex, ez) || 0.01
      const ahead = -(ex * dx + ez * dz)
      if (ahead < -0.4) return
      const lat = ex * -dz + ez * dx
      const w = clamp(1.25 * s - Math.abs(lat), 0, 1.3) * clamp(1.6 - e / R)
      const sg = lat >= 0 ? 1 : -1
      dx += -dz * sg * w * 1.3
      dz += dx * sg * w * 1.3
    })
    for (const b of a.herd.members) if (b !== a && !b.dead) {
      const ex = a.x - b.x, ez = a.z - b.z, e = Math.hypot(ex, ez)
      const min = 1.9 * (a.s.j.head[1] > 1.5 ? 1.7 : a.s.id === 4 ? 0.4 : 1)
      if (e < min && e > 0.01) {
        dx += (ex / e) * (1 - e / min) * 1.3
        dz += (ez / e) * (1 - e / min) * 1.3
      }
    }
    const want = Math.atan2(dx, -dz)
    const diff = wrapAngle(want - a.yaw)
    const rate = a.s.turn * (v > 5 ? 0.75 : v > 2 ? 0.9 : 0.62)
    a.yaw = wrapAngle(a.yaw + clamp(diff * 2.6, -rate, rate) * dt)
    a.want = v * (Math.abs(diff) > 1.1 ? 0.3 : 1 - 0.35 * clamp(Math.abs(diff)))
    return d
  }
  private herdPlan(h: Herd) {
    const L = h.leader
    if (L.dead) {
      const n = h.members.filter((m) => !m.dead).sort((a, b) => b.i.age - a.i.age)[0]
      if (n) {
        h.leader = n
        n.off = [0, 0]
      }
      return
    }
    if (h.held || L.level >= 2 || this.t - h.scare < 45) return
    const want = this.plan(h)
    if (want !== h.doing || h.goalT < this.t) {
      const opts = h.zones[want]
      const safe = opts.filter((z) => !this.hunter || Math.hypot(z.x - L.threat.x, z.z - L.threat.z) > 170 || this.t - L.threat.t > 700)
      const pool = safe.length ? safe : opts
      const near = [...pool].sort((a, b) => Math.hypot(a.x - L.x, a.z - L.z) - Math.hypot(b.x - L.x, b.z - L.z))
      const z = want === h.doing ? this.rng.pick(pool) : near[this.rng.next() < 0.7 ? 0 : Math.min(1, near.length - 1)]!
      h.doing = want
      h.goalT = this.t + this.rng.range(420, 760) * (h.species === 3 ? 0.5 : 1)
      if (z !== h.zone || Math.hypot(L.x - z.x, L.z - z.z) > 45) {
        h.zone = z
        h.path = this.nav.path(L.x, L.z, z.x, z.z, h.species === 3 ? 0.1 : 0.7)
        h.moving = true
      }
    }
    if (h.species === 3 && !h.hunt && L.level === 0 && this.rng.next() < 0.004) {
      const p = this.list.filter((a) => !a.dead && (a.i.species === 4 || (a.i.species === 0 && a.i.scale < 0.85)) && Math.hypot(a.x - L.x, a.z - L.z) < 170)
      if (p.length) h.hunt = this.rng.pick(p)
    }
    if (h.hunt && (h.hunt.dead || Math.hypot(h.hunt.x - L.x, h.hunt.z - L.z) > 230 || this.rng.next() < 0.006)) h.hunt = null
  }
  private shore(a: Animal, z: Zone): [number, number] {
    let best: [number, number] = [z.x, z.z], bd = 1e9
    for (let k = 0; k < 40; k++) {
      const g = a.rng.next() * 6.28, r = a.rng.range(2, 40)
      const x = z.x + Math.cos(g) * r, y = z.z + Math.sin(g) * r
      const w = this.world.waterDepth(x, y)
      if (w > 0.03 && w < 0.28) {
        const d = Math.hypot(x - a.x, y - a.z)
        if (d < bd) {
          bd = d
          best = [x, y]
        }
      }
    }
    return best
  }
  private calm(a: Animal, dt: number) {
    const h = a.herd, L = h.leader, g = a.s.gait
    if (h.hunt && a.i.species === 3) {
      const p = h.hunt
      const d = Math.hypot(p.x - a.x, p.z - a.z)
      a.act = 'move'
      this.steer(a, p.x + a.off[0] * 1.4, p.z + a.off[1] * 0.4, d > 60 ? g.trot * 0.9 : g.run * 0.86, dt)
      if (d < 1.4 && p.i.species === 4) {
        this.kill(p, 'wolf')
        h.hunt = null
      }
      return
    }
    if (a.curious) {
      const c = a.curious
      const d = this.t - c.t > 150 ? 0 : this.steer(a, c.x, c.z, g.walk * (Math.sin(this.t * 0.17 + a.id) > -0.35 ? 1 : 0), dt)
      a.act = a.want > 0.05 ? 'move' : 'alert'
      a.rig.look.wy = 0
      if (d < 26) {
        a.curious = null
        a.lookT = 9
        a.threat = { ...a.threat, x: c.x, z: c.z }
      }
      return
    }
    if (h.moving) {
      if (a === L) {
        while (h.path.length > 1 && Math.hypot(h.path[0]![0] - a.x, h.path[0]![1] - a.z) < 14) h.path.shift()
        const p = h.path[0]
        if (!p || (h.path.length === 1 && Math.hypot(p[0] - a.x, p[1] - a.z) < 9)) {
          h.moving = false
          for (const m of h.members) {
            m.spot = null
            m.timer = m.rng.range(0, 3)
          }
          return
        }
        const pause = Math.sin(this.t * 0.11 + h.id * 2) < -0.86
        const lag = Math.max(...h.members.map((m) => (m.dead ? 0 : Math.hypot(m.x - a.x, m.z - a.z))))
        a.act = pause ? 'alert' : 'move'
        this.steer(a, p[0], p[1], pause ? 0 : (h.species === 3 ? g.trot * 0.92 : g.walk * (h.species === 4 ? 2.4 : 1.12)) * (lag > 32 ? 0.65 : 1), dt)
        if (pause) a.want = 0
        a.rig.look.wy = pause ? Math.sin(this.t * 0.6) * 0.8 : Math.sin(this.t * 0.4 + a.id) * 0.18
      } else {
        const c = Math.cos(L.yaw), s = Math.sin(L.yaw)
        const x = L.x + a.off[0] * c - a.off[1] * s, z = L.z + a.off[0] * s + a.off[1] * c
        const d = Math.hypot(x - a.x, z - a.z)
        const v = d > 26 ? g.trot : d > 2.2 ? (h.species === 3 ? g.trot : g.walk) * clamp(0.62 + d * 0.1, 0, 1.25) : 0
        a.act = v > 0.05 ? 'move' : 'stand'
        if (v > 0) this.steer(a, x, z, v, dt)
        else a.want = 0
        a.rig.look.wy = Math.sin(this.t * 0.5 + a.id * 3) * 0.25
      }
      return
    }
    a.timer -= dt
    const far = Math.hypot(a.x - h.zone.x, a.z - h.zone.z)
    if (a.spot) {
      const d = this.steer(a, a.spot[0], a.spot[1], g.walk * (d2(a) > 12 ? 1 : 0.72), dt)
      a.act = 'move'
      a.rig.look.wy = 0
      const stop = h.doing === 'water' ? (a.s.j.neck1[2] * -1.7) * a.i.scale : 0.5
      if (d < stop + 0.3 || a.timer < -40) {
        a.spot = null
        a.want = 0
        a.timer = 0
      } else return
    }
    a.want = 0
    if (a.timer > 0) {
      if (a.act === 'stand' || a.act === 'alert') {
        a.lookT -= dt
        if (a.lookT < 0) {
          a.lookT = a.rng.range(0.9, 2.6)
          a.rig.look.wy = a.rng.range(-1.1, 1.1)
          a.rig.look.wp = a.rng.range(-0.05, 0.1)
        }
      } else a.rig.look.wy = 0
      if (a.act === 'graze' && a.rng.next() < dt * 0.045) this.traces.add('browse', a.x + Math.sin(a.yaw) * a.s.j.head[2] * -1.1 * a.i.scale, a.z + Math.cos(a.yaw) * a.s.j.head[2] * 1.1 * a.i.scale, a.yaw, a.i.species, a.id, a.i.scale)
      return
    }
    const R = a.rng
    if (h.doing === 'rest') {
      if (a.act === 'lie' || a.act === 'sleep') {
        if (a.bedT < this.t) {
          this.traces.add('bed', a.x, a.z, a.yaw, a.i.species, a.id, a.i.scale)
          a.act = 'stand'
          a.timer = R.range(6, 20)
          a.bedT = this.t + R.range(120, 260)
          return
        }
        a.act = a.act === 'lie' && R.next() < 0.3 && !a.sentinel ? 'sleep' : 'lie'
        a.timer = R.range(8, 24)
      } else if (far > 22) this.pick(a, h.zone, 14)
      else if (a.sentinel || R.next() < 0.18) {
        a.act = 'stand'
        a.timer = R.range(8, 22)
      } else {
        a.act = 'lie'
        a.bedT = this.t + R.range(140, 330)
        a.timer = R.range(12, 30)
      }
      return
    }
    if (h.doing === 'water' && a.dug < this.t) {
      if (a.act === 'move') {
        a.yaw = a.rig.yaw
        a.act = 'drink'
        a.timer = R.range(7, 17)
        a.dug = this.t + R.range(35, 80)
      } else {
        a.spot = this.shore(a, h.zone)
        a.timer = 0
      }
      return
    }
    const r = R.next()
    if (a.act === 'graze' || a.act === 'sniff' || a.act === 'drink') {
      if (r < 0.62) {
        a.act = 'stand'
        a.timer = R.range(1.8, 5.5)
        a.lookT = 0
      } else this.pick(a, far > 34 ? h.zone : { ...h.zone, x: a.x + Math.sin(a.yaw) * 4, z: a.z - Math.cos(a.yaw) * 4 }, far > 34 ? 18 : 4.5)
      if (R.next() < 0.035) this.traces.add('scat', a.x - Math.sin(a.yaw) * 0.6, a.z + Math.cos(a.yaw) * 0.6, a.yaw, a.i.species, a.id, a.i.scale)
    } else if (a.act === 'stand' && r < 0.3) this.pick(a, h.zone, 24)
    else {
      a.act = a.i.species === 3 ? (r < 0.75 ? 'sniff' : 'stand') : 'graze'
      a.timer = R.range(5, 17) * (a.i.species === 3 ? 0.4 : 1)
      if (a.i.species === 3 && (this.env.time > 19.5 || this.env.time < 6.5) && R.next() < 0.05) {
        a.act = 'howl'
        a.timer = 5
        this.bus.emit('call', { x: a.x, y: this.world.heightAt(a.x, a.z) + 1, z: a.z, kind: 'howl', loud: 2.6, size: a.i.scale, who: 'animal' })
      }
    }
  }
  private pick(a: Animal, z: { x: number; z: number }, r: number) {
    for (let k = 0; k < 8; k++) {
      const g = a.rng.next() * 6.28, q = Math.sqrt(a.rng.next()) * r + 0.8
      const x = z.x + Math.cos(g) * q, y = z.z + Math.sin(g) * q
      if (this.world.waterDepth(x, y) > 0.15 || this.nav.bad(x, y)) continue
      let ok = true
      this.world.forTrees(x, y, 1.1, () => {
        ok = false
        return true
      })
      if (!ok) continue
      a.spot = [x, y]
      a.timer = 0
      return
    }
    a.act = 'stand'
    a.timer = 3
  }
  private behave(a: Animal, dt: number) {
    const g = a.s.gait
    const face = Math.atan2(a.threat.x - a.x, -(a.threat.z - a.z))
    if (a.react >= 0) {
      a.react -= dt
      if (a.react < 0) {
        a.susp = Math.max(a.susp, [0, 0.24, 0.55, 1.05][a.reactLevel]!)
        a.why = 'herd'
        a.reactLevel = 0
      }
    }
    const hurt = a.wounds.length > 0
    a.susp = Math.max(0, a.susp - dt * (a.level === 3 ? 0.02 : a.level === 2 ? 0.028 : 0.02) * (hurt ? 0.3 : 1))
    const T = [0.17, 0.5 + 0.1 * a.s.bold, 1 + 0.35 * a.s.bold]
    const up: Level = a.susp > T[2]! ? 3 : a.susp > T[1]! ? 2 : a.susp > T[0]! ? 1 : 0
    if (up > a.level) this.setLevel(a, up)
    else if (a.level < 3 && up < a.level && a.susp < T[a.level - 1]! * 0.72) this.setLevel(a, (a.level - 1) as Level)

    const r = a.rig
    const setEars = (l: number) => {
      const d = wrapAngle(face - a.yaw - r.look.yaw)
      if (l === 0) {
        if (a.rng.next() < dt * 0.35) r.earT = [a.rng.range(-0.2, 0.9), a.rng.range(-0.2, 0.9)]
      } else if (l === 3) r.earT = [1.05, 1.05]
      else r.earT = [clamp(-d * 0.6, -0.5, 0.9), clamp(d * 0.6, -0.5, 0.9)]
    }
    setEars(a.level)
    r.tailWant = a.level === 3 ? (a.i.species === 0 ? 1 : a.i.species === 2 ? 0.9 : a.i.species === 3 ? -0.4 : 0.2) : a.level === 2 ? (a.i.species === 0 ? 0.42 : 0.15) : 0
    if (a.level === 3) {
      a.fleeT -= dt
      const v = g.run * (a.fleeT > 4 ? 0.88 : 0.6) * (a.i.age < 1 ? 0.92 : 1) * (hurt ? lerp(0.42, 0.95, clamp((a.blood - 0.35) / 0.65)) : 1) * (1 - 0.32 * a.tired)
      a.tired = Math.min(1, a.tired + dt * 0.022)
      a.act = 'move'
      if (a.rng.next() < dt * 0.6) a.fleeYaw = this.escape(a, a.fleeYaw)
      this.steer(a, a.x + Math.sin(a.fleeYaw) * 20, a.z - Math.cos(a.fleeYaw) * 20, v, dt)
      r.look.wy = 0
      if (a.fleeT <= 0) {
        a.susp = 0.72
        a.level = 2
        a.resolve = a.rng.range(6, 14)
        a.want = 0
        this.bus.emit('alert', { id: a.id, from: 3, to: 2, x: a.x, y: 0, z: a.z, why: '' })
      }
      return
    }
    a.tired = Math.max(0, a.tired - dt * 0.01)
    if (hurt) return this.wounded(a, dt)
    if (a.level === 2) {
      const d = wrapAngle(face - a.yaw)
      r.look.wy = clamp(d, -1.35, 1.35)
      r.look.wp = 0
      a.want = 0
      a.act = 'alert'
      if (Math.abs(d) > 1.2) a.yaw = wrapAngle(a.yaw + clamp(d, -1, 1) * dt * 1.1)
      a.resolve -= dt
      if (a.i.species === 0 && a.rng.next() < dt * 0.22) {
        r.legs[1]!.planted = false
        r.legs[1]!.t = 0
        r.legs[1]!.from = [...r.legs[1]!.foot]
        this.bus.emit('call', { x: a.x, y: 0, z: a.z, kind: 'stomp', loud: 0.35, size: a.i.scale, who: 'animal' })
      }
      if (this.t - a.threat.t > 9 && a.resolve < 0) {
        a.act = 'move'
        const y = this.escape(a, face + Math.PI)
        this.steer(a, a.x + Math.sin(y) * 15, a.z - Math.cos(y) * 15, g.walk * 1.1, dt)
        r.look.wy = Math.sin(this.t * 0.7) * 0.9
      }
      return
    }
    if (a.level === 1) {
      const d = wrapAngle(face - a.yaw)
      if (a.act === 'lie' || a.act === 'sleep') {
        a.act = 'lie'
        r.look.wy = clamp(d, -1.2, 1.2)
        a.want = 0
        return
      }
      a.act = this.t % 11 < 8.5 || this.t - a.threat.t < 5 ? 'stand' : 'graze'
      if (a.act === 'stand') {
        r.neck = Math.max(r.neck, 0.5)
        r.look.wy = clamp(d, -1.3, 1.3) * (Math.sin(this.t * 0.9 + a.id) > -0.4 ? 1 : 0.2)
      } else r.look.wy = 0
      a.want = 0
      return
    }
    if (a.lookT > 5) {
      a.lookT -= dt
      a.act = 'alert'
      a.want = 0
      r.look.wy = clamp(wrapAngle(face - a.yaw), -1.3, 1.3)
      return
    }
    this.calm(a, dt)
  }
  private wounded(a: Animal, dt: number) {
    a.resolve -= dt
    if (a.resolve > 0) {
      a.act = 'alert'
      a.want = 0
      return
    }
    if (a.blood < 0.72 || a.wounds.some((w) => w.organ === 'gut')) {
      if (a.act !== 'lie') this.traces.add('bed', a.x, a.z, a.yaw, a.i.species, a.id, a.i.scale)
      a.act = 'lie'
      a.want = 0
      a.rig.look.wy = Math.sin(this.t * 0.35) * 0.9
      return
    }
    a.act = 'move'
    this.steer(a, a.x + Math.sin(a.fleeYaw) * 20, a.z - Math.cos(a.fleeYaw) * 20, a.s.gait.walk * 0.8, dt)
  }
  kill(a: Animal, why: string) {
    if (a.dead) return
    a.dead = true
    a.level = 0
    a.diedAt = this.t
    a.act = 'dead'
    a.want = 0
    a.rig.deathSide = a.wounds.length ? (a.wounds[0]!.at[0] > 0 ? -1 : 1) : a.rng.next() < 0.5 ? 1 : -1
    a.rig.setAct('dead')
    this.corpses.push(a)
    if (why !== 'wolf') this.bus.emit('down', { id: a.id })
  }
  hurt(a: Animal, w: Wound[], instant: boolean, from: { x: number; z: number }) {
    if (!a.wounds.length) {
      a.firstHit = this.t
      a.hitX = a.x
      a.hitZ = a.z
    }
    a.wounds.push(...w)
    a.why = 'hit'
    a.threat = { x: from.x, z: from.z, t: this.t }
    a.curious = null
    if (instant) return this.kill(a, 'shot')
    a.susp = 1.6
    a.rig.stagger = 0.16
    a.level = 2
    this.setLevel(a, 3)
    a.fleeT = Math.max(a.fleeT, 14)
    if (w.some((q) => q.organ === 'leg' || q.organ === 'shoulder' || q.organ === 'haunch')) a.rig.limp = 1
  }
  private move(a: Animal, dt: number) {
    a.speed = damp(a.speed, a.want, a.want > a.speed ? 2.2 : 4.2, dt)
    if (a.want === 0 && a.speed < 0.05) a.speed = 0
    if (a.act === 'lie' || a.act === 'sleep' || a.dead) a.speed = damp(a.speed, 0, 6, dt)
    const vx = Math.sin(a.yaw) * a.speed * dt, vz = -Math.cos(a.yaw) * a.speed * dt
    const lim = HALF - 70
    let nx = clamp(a.x + vx, -lim, lim), nz = clamp(a.z + vz, -lim, lim)
    const dep = this.world.waterDepth(nx, nz)
    if (dep > a.s.j.thorax[1] * a.i.scale * 0.72 && dep > this.world.waterDepth(a.x, a.z)) {
      nx = a.x
      nz = a.z
      a.fleeYaw += 0.8
      a.yaw = wrapAngle(a.yaw + dt * 2.2)
    } else if (dep > 0.3) {
      nx = lerp(a.x, nx, 0.62)
      nz = lerp(a.z, nz, 0.62)
    }
    const moved = Math.hypot(nx - a.x, nz - a.z)
    a.x = nx
    a.z = nz
    if (!a.near) {
      a.trackD += moved
      if (a.trackD > 9) {
        a.trackD = 0
        const st = a.s.gait.stride[0] * a.i.scale
        for (let k = 0; k < 3; k++) {
          const sd = k & 1 ? 1 : -1, q = -k * st * 0.5
          this.traces.add('track', a.x + Math.sin(a.yaw) * q + Math.cos(a.yaw) * sd * a.s.j.hoof[0], a.z - Math.cos(a.yaw) * q + Math.sin(a.yaw) * sd * a.s.j.hoof[0], a.yaw, a.i.species, a.id, a.i.scale)
        }
      }
    }
    if (a.wounds.length && !a.dead) {
      const flow = a.wounds.reduce((s, w) => s + w.bleed, 0)
      a.blood -= flow * dt * (0.55 + 0.45 * smooth(0, 6, a.speed))
      a.bloodD += moved + dt * 0.12
      const gap = clamp(0.032 / (flow + 0.002), 0.45, 9)
      if (a.bloodD > gap && this.t - a.firstHit > 0.35) {
        a.bloodD = 0
        this.traces.add('blood', a.x + a.rng.gauss() * 0.16, a.z + a.rng.gauss() * 0.16, a.yaw, a.i.species, a.id, clamp(0.35 + flow * 7, 0.3, 1) * a.rng.range(0.6, 1.2))
      }
      if (a.blood < 0.3) this.kill(a, 'shot')
      for (const w of a.wounds) w.bleed *= Math.exp(-dt * (w.organ === 'leg' || w.organ === 'haunch' ? 0.008 : 0))
    }
  }
  update(dt: number, view?: { x: number; z: number; range: number }) {
    this.t += dt
    if (this.noises.length) this.hearAll()
    const H = this.hunter
    if (Math.floor(this.t) !== Math.floor(this.t - dt)) for (const h of this.herds) {
      if (h.members.every((m) => m.dead)) continue
      this.herdPlan(h)
      const live = h.members.filter((m) => !m.dead)
      if (live.length > 1) live.forEach((m, i) => (m.sentinel = i === Math.floor(this.t / 45) % live.length))
    }
    for (const a of this.list) {
      if (a.collected) continue
      const d = H ? Math.hypot(a.x - H.x, a.z - H.z) : view ? Math.hypot(a.x - view.x, a.z - view.z) : 1e9
      const near = d < this.detail || (view !== undefined && Math.hypot(a.x - view.x, a.z - view.z) < view.range)
      if (near && !a.near) {
        a.near = true
        const act = a.rig.act
        a.rig.place(a.x, a.z, a.yaw)
        a.rig.act = act
        if (a.dead && this.t - a.diedAt > 2) {
          a.rig.setAct('dead')
          a.rig.death = 1
        }
        a.rig.onStep = (leg, x, z, yaw) => {
          this.traces.add('track', x, z, yaw + (leg & 1 ? 0.03 : -0.03), a.i.species, a.id, a.i.scale)
          const dd = this.hunter ? Math.hypot(x - this.hunter.x, z - this.hunter.z) : 1e9
          if (dd < 70) this.bus.emit('step', { x, y: this.world.heightAt(x, z), z, ground: this.world.groundAt(x, z), loud: 0.12 + a.speed * 0.09, who: 'animal', heavy: a.i.mass / 100 })
        }
      } else if (!near) a.near = false
      a.acc += dt
      const tick = near ? 0 : d < 700 ? 0.12 : 0.5
      if (a.acc < tick) continue
      const h = Math.min(a.acc, 0.6)
      a.acc = 0
      if (a.dead) {
        a.rig.setAct('dead')
        if (near && a.rig.death < 1) a.rig.step(h)
        continue
      }
      a.senseT -= h
      if (a.senseT <= 0) {
        const p = near ? 0.16 : 0.5
        a.senseT += p
        if (a.senseT < 0) a.senseT = 0
        this.perceive(a, p)
      }
      this.behave(a, h)
      if (a.dead) continue
      this.move(a, h)
      if (near) {
        const r = a.rig
        r.setAct(a.speed > 0.08 && a.act !== 'graze' ? 'move' : a.act === 'move' ? 'stand' : a.act)
        if (r.lie > 0.05 && a.speed > 0.05 && a.act !== 'lie') {
          a.x = r.x
          a.z = r.z
          a.speed = 0
        }
        r.x = a.x
        r.z = a.z
        r.yaw = a.yaw
        r.speed = a.speed
        r.stagger = damp(r.stagger, 0, 3, h)
        r.step(h)
      }
    }
  }
  warm(hours: number) {
    const e = this.env
    const end = e.time
    e.time -= hours
    const fr = e.frozen
    e.frozen = false
    while (e.time < end - 0.002) {
      e.update(0.5)
      this.update(0.5)
      this.traces.update(0.5)
    }
    e.time = end
    e.frozen = fr
  }
}
const d2 = (a: Animal) => (a.spot ? Math.hypot(a.spot[0] - a.x, a.spot[1] - a.z) : 0)
