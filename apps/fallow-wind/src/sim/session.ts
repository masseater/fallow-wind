import { Bus } from '../core/bus.ts'
import type { Env } from '../core/env.ts'
import { Rng, clamp, damp, lerp, smooth, wrapAngle } from '../core/math.ts'
import type { Input } from '../player/input.ts'
import { Player } from '../player/player.ts'
import type { World } from '../world/world.ts'
import { Animals, type Animal, type Level } from './animals.ts'
import { Ballistics, type Hit } from './ballistics.ts'
import { Rig } from './pose.ts'
import { evaluate, type Record_ } from './score.ts'
import { Scent } from './scent.ts'
import { SPECIES, makeIndiv, type SpeciesId } from './species.ts'
import { TRACE, Traces, type Trace } from './traces.ts'

export interface Goal { id: string; text: string; need: number }
export const GOALS: Goal[] = [
  { id: 'trail', text: '足跡をたどる', need: 6 },
  { id: 'glass', text: '双眼鏡でシカを見つける', need: 1 },
  { id: 'near', text: '気づかれずに 60 m まで近づく', need: 1 },
  { id: 'first', text: '最初の一頭を回収する', need: 1 },
  { id: 'clean', text: '心臓か肺を一発で仕留める', need: 3 },
  { id: 'blood', text: '血痕を追い、100 m 以上先で回収する', need: 1 },
  { id: 'call', text: '鹿笛で雄を 40 m まで呼ぶ', need: 1 },
  { id: 'bow', text: '弓で仕留める', need: 1 },
  { id: 'hare', text: 'ノウサギを仕留める', need: 1 },
  { id: 'boar', text: 'イノシシを仕留める', need: 2 },
  { id: 'far', text: '200 m 以上先を一発で仕留める', need: 1 },
  { id: 'wolf', text: 'オオカミを仕留める', need: 1 },
  { id: 'moose', text: 'ヘラジカを仕留める', need: 1 },
  { id: 'buck', text: '角 150 点以上のオジロジカ', need: 1 },
]
export interface Target { kind: 'corpse' | 'trace' | 'arrow'; animal?: Animal; trace?: Trace; shot?: number; d: number }
export interface Found { species: SpeciesId; title: string; line: string; kind: string; rel: number; trace: Trace }
export interface PlayMark { x: number; z: number; kind: 'track' | 'blood' | 'kill' | 'call' }
type Row = (number | number[][] | number[] | null)[]
export interface Save {
  v: 1
  seed: number
  env: { time: number; day: number; clock: number; weather: number[]; wet: number; adv: [number, number]; lead: Env['lead'] }
  player: { x: number; z: number; yaw: number; pitch: number; stance: number; weapon: number; rounds: number; reserve: number; arrows: number; chambered: boolean; heart: number; stamina: number; walked: number; zoom: number; glassZoom: number }
  t: number
  animals: Row[]
  herds: Row[]
  traces: Row[]
  next: number
  hits: [number, Hit[]][]
  records: Record_[]
  goals: Record<string, number>
  marks: PlayMark[]
  tips: string[]
  seen: number[]
  played: number
  when: number
}
const DOING = ['feed', 'water', 'rest'] as const
const ACTS = ['stand', 'move', 'graze', 'drink', 'lie', 'sleep', 'alert', 'sniff', 'howl', 'dead'] as const
const WOUNDS = ['heart', 'lung', 'artery', 'liver', 'gut', 'neck', 'haunch', 'shoulder', 'jaw', 'leg', 'flesh']
const r2 = (x: number) => Math.round(x * 100) / 100
export const clockText = (e: Env) => `${e.day + 1}日目 ${String(Math.floor(e.time)).padStart(2, '0')}:${String(Math.floor((e.time % 1) * 60)).padStart(2, '0')}`
const ageText = (h: number) => {
  const m = h * 60
  return m < 12 ? 'ついさっき' : m < 45 ? '30 分ほど前' : m < 100 ? '1 時間ほど前' : h < 24 ? `${Math.round(h)} 時間ほど前` : '1 日以上前'
}

export class Session {
  world: World
  env: Env
  bus = new Bus()
  input: Input
  scent: Scent
  traces: Traces
  animals: Animals
  guns: Ballistics
  player: Player
  records: Record_[] = []
  goals: Record<string, number> = {}
  marks: PlayMark[] = []
  tips = new Set<string>()
  seen = new Set<number>()
  played = 0
  hold = 0
  target: Target | null = null
  onFound: ((f: Found) => void) | null = null
  onHarvest: ((a: Animal, r: Record_, hits: Hit[]) => void) | null = null
  onSpot: ((a: Animal) => void) | null = null
  onArrow: (() => void) | null = null
  shade = 1
  cover = 0
  private tick = 0
  private look = 0
  private gen = new Map<number, number>()
  constructor(world: World, env: Env, input: Input) {
    this.world = world
    this.env = env
    this.input = input
    this.scent = new Scent(world.seed)
    this.traces = new Traces(world, env)
    this.animals = new Animals(world, env, this.bus, this.scent, this.traces)
    this.guns = new Ballistics(world, env, this.bus, this.animals)
    this.player = new Player(world, env, this.bus, input, this.guns)
    this.bus.on('call', (c) => {
      if (c.who === 'player') this.calledAt = this.animals.t
    })
  }
  private calledAt = -1e9
  begin() {
    const e = this.env, W = this.world, A = this.animals
    e.reset(6.5)
    A.warm(2.2)
    const h = A.herds[0]!, sp = W.d.spawn
    const goal = [...h.zones.feed].sort((a, b) => Math.abs(Math.hypot(a.x - sp.x, a.z - sp.z) - 230) - Math.abs(Math.hypot(b.x - sp.x, b.z - sp.z) - 230))[0]!
    const away = Math.atan2(goal.x - sp.x, -(goal.z - sp.z))
    let from: [number, number] = [sp.x, sp.z]
    for (let k = 0; k < 40; k++) {
      const a = away + Math.PI + (k % 2 ? 1 : -1) * k * 0.04, d = 55
      const x = sp.x + Math.sin(a) * d, z = sp.z - Math.cos(a) * d
      if (!A.nav.bad(x, z) && W.waterDepth(x, z) < 0.05) {
        from = [x, z]
        break
      }
    }
    h.members.forEach((m, i) => {
      m.x = from[0] - Math.sin(away) * i * 2.4 + Math.cos(away) * ((i % 3) - 1) * 1.8
      m.z = from[1] + Math.cos(away) * i * 2.4 + Math.sin(away) * ((i % 3) - 1) * 1.8
      m.yaw = away
      m.near = false
      m.act = 'move'
      m.spot = null
      m.speed = 1
    })
    const L = h.leader
    const path = [[sp.x, sp.z] as [number, number], ...A.nav.path(sp.x, sp.z, goal.x, goal.z, 0.3)]
    const cut = path.findIndex((p) => Math.hypot(p[0] - sp.x, p[1] - sp.z) > 205 && W.canopy(p[0], p[1]) < 0.35)
    if (cut > 0) path.length = cut + 1
    const last = path.at(-1)!
    h.doing = 'feed'
    h.held = true
    h.zone = { kind: 'feed', x: last[0], z: last[1], cover: W.canopy(last[0], last[1]) }
    h.path = path
    h.moving = true
    h.goalT = A.t + 4000
    const now = e.time
    const len = 55 + path.reduce((s, p, i) => s + (i ? Math.hypot(p[0] - path[i - 1]![0], p[1] - path[i - 1]![1]) : 0), 0)
    const T = Math.min(620, len / 1.05 + 60)
    e.time = now - (T * 24) / 3600
    for (let t = 0; t < T; t += 1 / 20) {
      e.update(1 / 20)
      A.update(1 / 20, { x: L.x, z: L.z, range: 40 })
    }
    e.time = now
    h.held = false
    h.goalT = A.t + 700
    this.player.place(sp.x, sp.z, 0)
    let near: Trace | null = null, nd = 1e9
    this.traces.near(sp.x, sp.z, 14, (t, d) => {
      if (t.kind === 'track' && t.owner === L.id && d < nd) {
        nd = d
        near = t
      }
    })
    const n = near as Trace | null
    if (n) for (const [side, off] of [[1, 13], [-1, 13], [1, 10], [-1, 10], [1, 6]] as const) {
      const x = n.x + Math.cos(n.yaw) * side * off, z = n.z + Math.sin(n.yaw) * side * off
      this.player.place(x, z, n.yaw - side * Math.atan2(off, 7))
      if (!A.nav.bad(x, z) && W.waterDepth(x, z) < 0.05) break
    }
    this.player.pitch = -0.2
    e.lead = { dir: Math.atan2(this.player.x - L.x, -(this.player.z - L.z)), until: e.hours + 4 }
    e.update(0)
    this.scent.puffs.length = 0
    return this
  }
  bump(id: string, n = 1) {
    const g = GOALS.find((q) => q.id === id)!
    const was = this.goals[id] ?? 0
    if (was >= g.need) return
    this.goals[id] = Math.min(g.need, was + n)
    if (this.goals[id]! >= g.need) this.bus.emit('goal', { id })
  }
  step(dt: number) {
    const { env, player: P, world: W, animals: A } = this
    this.played += dt
    env.update(dt)
    P.update(dt)
    const can = W.canopy(P.x, P.z)
    this.shade = damp(this.shade, lerp(1, 0.32, smooth(0.15, 0.75, can)), 2, dt)
    const open = W.splat(P.x, P.z, 2)
    this.cover = damp(this.cover, clamp(0.5 * can + (P.stance ? 0.5 * (1 - open) : 0.12 * (1 - open))), 3, dt)
    A.hunter = P.hunter(this.cover, A.light() * lerp(1, 0.6, can))
    A.detail = clamp(420 / Math.max(0.2, P.zoomed), 420, 850)
    this.scent.update(dt, env, { x: P.x, z: P.z, strength: 1 + 0.45 * smooth(90, 150, P.heart) })
    A.update(dt)
    this.guns.update(dt)
    this.traces.update(dt)
    this.progress(dt)
  }
  private aimAt(x: number, y: number, z: number) {
    const P = this.player, d = P.dir()
    const dx = x - P.x, dy = y - P.eyeY, dz = z - P.z, l = Math.hypot(dx, dy, dz) || 1
    return Math.acos(clamp((dx * d[0] + dy * d[1] + dz * d[2]) / l, -1, 1))
  }
  private pickTarget(): Target | null {
    const P = this.player, W = this.world
    if (P.aim > 0.3 || P.glass > 0.3) return null
    let b: Target | null = null, bs = 1e9
    for (const a of this.animals.corpses) {
      if (a.collected) continue
      const y = W.heightAt(a.x, a.z) + 0.2, d = Math.hypot(a.x - P.x, a.z - P.z)
      const r = 1.4 + a.s.j.head[1] * a.i.scale * 0.8
      if (d < r && this.aimAt(a.x, y, a.z) < 1.1) return { kind: 'corpse', animal: a, d }
    }
    for (const s of this.guns.shots) {
      if (!s.stuck || s.stuck.animal) continue
      const d = Math.hypot(s.x - P.x, s.z - P.z)
      if (d < 2.6 && Math.abs(s.y - P.eyeY) < 2.4 && this.aimAt(s.x, s.y, s.z) < 0.5) return { kind: 'arrow', shot: s.id, d }
    }
    this.traces.near(P.x, P.z, 3.1, (t, d) => {
      if (this.traces.visible(t) < 0.08) return
      const a = this.aimAt(t.x, W.heightAt(t.x, t.z), t.z)
      const s = a + d * 0.05 + (t.seen ? 0.25 : 0) - (t.kind === 'blood' ? 0.12 : 0)
      if (a < 0.42 && s < bs) {
        bs = s
        b = { kind: 'trace', trace: t, d }
      }
    })
    return b
  }
  private read(t: Trace) {
    const A = this.animals, s = SPECIES[t.species]!
    const o = A.list.find((a) => a.id === t.owner)
    const age = ageText(this.traces.age(t))
    const big = t.size > 1.02 ? '大きい' : t.size < 0.78 ? '若い' : ''
    let title = '', line = age
    if (t.kind === 'track') title = `${big}${s.jp}の足跡`
    else if (t.kind === 'scat') title = `${s.jp}の糞`
    else if (t.kind === 'browse') title = `${s.jp}の食痕`
    else if (t.kind === 'bed') title = `${s.jp}の寝跡`
    else {
      const w = o?.wounds.map((q) => q.organ) ?? []
      title = w.includes('lung') || w.includes('heart') ? '泡の混じる明るい血' : w.includes('liver') ? '黒ずんだ濃い血' : w.includes('gut') ? '水気の多い濁った血' : '赤い血'
      line = `${s.jp}、${age}`
    }
    if (!t.seen) {
      t.seen = true
      if (t.kind === 'track') this.bump('trail')
      if (this.marks.length > 500) this.marks.splice(0, 60)
      this.marks.push({ x: t.x, z: t.z, kind: t.kind === 'blood' ? 'blood' : 'track' })
    }
    this.bus.emit('trace', { kind: t.kind, species: t.species, age: this.traces.age(t), yaw: t.yaw })
    this.onFound?.({ species: t.species, title, line, kind: t.kind, rel: wrapAngle(t.yaw - this.player.yaw), trace: t })
  }
  collect(a: Animal) {
    const P = this.player
    const hits = this.guns.hits.get(a.id) ?? []
    const r = evaluate(a, hits, Math.hypot(a.x - a.hitX, a.z - a.hitZ), clockText(this.env))
    a.collected = true
    this.records.unshift(r)
    if (this.records.length > 200) this.records.pop()
    this.marks.push({ x: a.x, z: a.z, kind: 'kill' })
    this.bump('first')
    if (r.shots === 1 && (r.organ === 'heart' || r.organ === 'lung')) this.bump('clean')
    if (r.tracked > 100) this.bump('blood')
    if (r.weapon === 'bow') this.bump('bow')
    if (r.shots === 1 && r.distance >= 200) this.bump('far')
    if (r.species === 1) this.bump('moose')
    if (r.species === 2) this.bump('boar')
    if (r.species === 3) this.bump('wolf')
    if (r.species === 4) this.bump('hare')
    if (r.species === 0 && r.antler >= 150) this.bump('buck')
    for (const s of this.guns.shots) if (s.stuck?.animal === a) {
      s.stuck = null
      P.arrows++
    }
    this.bus.emit('harvest', { id: a.id })
    this.onHarvest?.(a, r, hits)
  }
  sighted(a: Animal) {
    const P = this.player, y = this.world.heightAt(a.x, a.z)
    return this.world.sight(P.x, P.eyeY, P.z, a.x, y + a.eyeH * 0.8, a.z)
  }
  watched(max: number): Animal | null {
    let b: Animal | null = null, bs = max
    for (const a of this.animals.list) {
      if (a.collected) continue
      const d = Math.hypot(a.x - this.player.x, a.z - this.player.z)
      if (d > 700) continue
      const y = this.world.heightAt(a.x, a.z) + a.s.j.thorax[1] * a.i.scale * (a.dead ? 0.2 : 0.8)
      const g = Math.max(0, this.aimAt(a.x, y, a.z) - (a.s.j.head[1] * a.i.scale * 0.6) / Math.max(3, d))
      if (g < bs) {
        bs = g
        b = a
      }
    }
    return b
  }
  range(): number {
    const a = this.watched(0.004), P = this.player
    if (a && this.sighted(a) > 0.12) return Math.hypot(a.x - P.x, a.z - P.z)
    const d = P.dir()
    for (let t = 2; t < 1500; t *= 1.03) {
      const x = P.x + d[0] * t, z = P.z + d[2] * t
      if (Math.max(Math.abs(x), Math.abs(z)) > 2040) return t
      if (P.eyeY + d[1] * t < Math.max(this.world.heightAt(x, z), this.world.waterLevel(x, z))) return t
    }
    return 1500
  }
  private progress(dt: number) {
    const P = this.player, I = this.input
    this.tick += dt
    if (this.tick > 0.1) {
      this.tick = 0
      this.target = this.pickTarget()
      if (P.glass > 0.8) {
        const a = this.watched(0.02)
        if (a && !a.dead && this.sighted(a) > 0.35 && this.world.trunkHit(P.x, P.eyeY, P.z, a.x, this.world.heightAt(a.x, a.z) + a.eyeH * 0.7, a.z) < 0) {
          this.look += 0.1
          if (this.look > 0.6 && !this.seen.has(a.id)) {
            this.seen.add(a.id)
            if (a.i.species === 0) this.bump('glass')
            this.onSpot?.(a)
          }
        } else this.look = 0
      }
      for (const a of this.animals.list) {
        if (a.dead || a.collected) continue
        const d = Math.hypot(a.x - P.x, a.z - P.z)
        if (d < 60 && a.level === 0 && a.i.species === 0 && !(this.goals.near) && this.sighted(a) > 0.25) this.bump('near')
        if (d < 40 && a.i.species === 0 && a.i.male && a.level < 2 && a.calls > 0 && this.animals.t - this.calledAt < 160) this.bump('call')
      }
      this.renew()
    }
    const t = this.target
    if (t && I.down.has('use')) {
      if (t.kind === 'corpse') {
        this.hold += dt / 0.9
        if (this.hold >= 1) {
          this.hold = 0
          this.target = null
          this.collect(t.animal!)
        }
      } else if (I.hit.has('use')) {
        if (t.kind === 'trace') this.read(t.trace!)
        else {
          this.guns.shots = this.guns.shots.filter((s) => s.id !== t.shot)
          P.arrows++
          this.onArrow?.()
        }
        this.target = null
      }
    } else this.hold = 0
  }
  rest(hours: number) {
    const A = this.animals
    A.hunter = null
    for (let t = 0; t < hours * 150; t += 0.5) {
      this.env.update(0.5)
      A.update(0.5)
      this.traces.update(0.5)
    }
    this.scent.puffs.length = 0
    this.player.heart = 64
    this.player.stamina = 1
  }
  private renew() {
    const A = this.animals
    for (const a of A.corpses) {
      if (A.t - a.diedAt < 3600 || Math.hypot(a.x - this.player.x, a.z - this.player.z) < 500) continue
      const g = (this.gen.get(a.id) ?? 0) + 1
      this.reborn(a, g)
      const z = a.herd.zones.rest.concat(a.herd.zones.feed).sort((p, q) => Math.hypot(q.x - this.player.x, q.z - this.player.z) - Math.hypot(p.x - this.player.x, p.z - this.player.z))[0]!
      a.x = z.x + a.rng.gauss() * 6
      a.z = z.z + a.rng.gauss() * 6
      A.corpses.splice(A.corpses.indexOf(a), 1)
      break
    }
  }
  private reborn(a: Animal, g: number) {
    this.gen.set(a.id, g)
    a.i = makeIndiv(a.i.species, new Rng(a.id * 7919 + g * 104729 + this.world.seed), false)
    a.rig = new Rig(a.s, a.i.scale, a.i.bulk, this.animals.ground)
    a.dead = a.collected = a.near = false
    a.blood = 1
    a.wounds = []
    a.level = 0
    a.susp = a.calls = a.tired = 0
    a.act = 'stand'
    a.threat = { x: 0, z: 0, t: -1e9 }
    this.guns.hits.delete(a.id)
    this.seen.delete(a.id)
  }
  save(): Save {
    const e = this.env, P = this.player, A = this.animals
    return {
      v: 1, seed: this.world.seed,
      env: { time: e.time, day: e.day, clock: e.clock, weather: [e.weather.cloud, e.weather.fog, e.weather.rain], wet: e.wet, adv: [e.adv.x, e.adv.z], lead: e.lead },
      player: { x: P.x, z: P.z, yaw: P.yaw, pitch: P.pitch, stance: P.stance, weapon: P.weapon === 'bow' ? 1 : 0, rounds: P.rounds, reserve: P.reserve, arrows: P.arrows, chambered: P.chambered, heart: P.heart, stamina: P.stamina, walked: P.walked, zoom: P.zoom, glassZoom: P.glassZoom },
      t: A.t,
      animals: A.list.map((a) => [a.id, r2(a.x), r2(a.z), r2(a.yaw), a.level, r2(a.susp), ACTS.indexOf(a.act as (typeof ACTS)[number]), r2(a.blood), a.dead ? 1 : 0, a.collected ? 1 : 0, r2(a.diedAt), r2(a.firstHit), r2(a.hitX), r2(a.hitZ), a.wounds.map((w) => [WOUNDS.indexOf(w.organ), Math.round(w.bleed * 1e5) / 1e5, ...w.at.map(r2)]), a.rng.s, this.gen.get(a.id) ?? 0, [r2(a.threat.x), r2(a.threat.z), r2(a.threat.t)], a.calls, r2(a.bedT), a.rig.deathSide, r2(a.fleeYaw), r2(a.fleeT)]),
      herds: A.herds.map((h) => [h.id, DOING.indexOf(h.doing), [r2(h.zone.x), r2(h.zone.z), r2(h.zone.cover)], r2(h.goalT), h.moving ? 1 : 0, r2(h.scare), h.path.slice(0, 40).map((p) => p.map(r2)), h.leader.id]),
      traces: [...this.traces.list.values()].map((t) => [TRACE.indexOf(t.kind), r2(t.x), r2(t.z), r2(t.yaw), t.species, t.owner, r2(t.size), Math.round(t.born * 1000) / 1000, r2(t.strength), t.seen ? 1 : 0]),
      next: this.traces.next,
      hits: [...this.guns.hits].filter(([id]) => !A.list.find((a) => a.id === id)?.collected),
      records: this.records, goals: this.goals, marks: this.marks, tips: [...this.tips], seen: [...this.seen], played: this.played, when: Date.now(),
    }
  }
  load(s: Save) {
    const e = this.env, P = this.player, A = this.animals, T = this.traces
    e.time = s.env.time
    e.day = s.env.day
    e.clock = s.env.clock
    e.weather = { cloud: s.env.weather[0]!, fog: s.env.weather[1]!, rain: s.env.weather[2]! }
    e.wet = s.env.wet
    e.adv = { x: s.env.adv[0], z: s.env.adv[1] }
    e.lead = s.env.lead
    P.place(s.player.x, s.player.z, s.player.yaw)
    P.pitch = s.player.pitch
    P.stance = s.player.stance as 0 | 1 | 2
    P.eye = [1.68, 1.02, 0.34][P.stance]!
    P.weapon = s.player.weapon ? 'bow' : 'rifle'
    P.rounds = s.player.rounds
    P.reserve = s.player.reserve
    P.arrows = s.player.arrows
    P.chambered = s.player.chambered
    P.heart = s.player.heart
    P.stamina = s.player.stamina
    P.walked = s.player.walked
    P.zoom = s.player.zoom
    P.glassZoom = s.player.glassZoom
    A.t = s.t
    A.corpses = []
    const by = new Map(A.list.map((a) => [a.id, a]))
    for (const r of s.animals) {
      const a = by.get(r[0] as number)
      if (!a) continue
      const n = r as number[]
      if (n[16]) this.reborn(a, n[16])
      a.x = n[1]!
      a.z = n[2]!
      a.yaw = n[3]!
      a.level = n[4] as Level
      a.susp = n[5]!
      a.act = ACTS[n[6]!] ?? 'stand'
      a.blood = n[7]!
      a.dead = !!n[8]
      a.collected = !!n[9]
      a.diedAt = n[10]!
      a.firstHit = n[11]!
      a.hitX = n[12]!
      a.hitZ = n[13]!
      a.wounds = (r[14] as number[][]).map((w) => ({ organ: WOUNDS[w[0]!]!, bleed: w[1]!, at: [w[2]!, w[3]!, w[4]!] }))
      a.rng.s = n[15]!
      const th = r[17] as number[]
      a.threat = { x: th[0]!, z: th[1]!, t: th[2]! }
      a.calls = n[18]!
      a.bedT = n[19]!
      a.rig.deathSide = n[20]!
      a.fleeYaw = n[21]!
      a.fleeT = n[22]!
      a.near = false
      if (a.dead) A.corpses.push(a)
    }
    for (const r of s.herds) {
      const h = A.herds[r[0] as number]!
      const n = r as number[]
      h.doing = DOING[n[1]!]!
      const z = r[2] as number[]
      h.zone = h.zones[h.doing].find((q) => Math.hypot(q.x - z[0]!, q.z - z[1]!) < 0.1) ?? { kind: h.doing, x: z[0]!, z: z[1]!, cover: z[2]! }
      h.goalT = n[3]!
      h.moving = !!n[4]
      h.scare = n[5]!
      h.path = r[6] as [number, number][]
      h.leader = by.get(n[7]!) ?? h.leader
    }
    T.list.clear()
    T.grid.clear()
    T.order = []
    s.traces.forEach((r, i) => {
      const n = r as number[]
      const t: Trace = { id: i + 1, kind: TRACE[n[0]!]!, x: n[1]!, z: n[2]!, yaw: n[3]!, species: n[4] as SpeciesId, owner: n[5]!, size: n[6]!, born: n[7]!, strength: n[8]!, seen: !!n[9], fresh: 1 }
      T.list.set(t.id, t)
      T.order.push(t.id)
      const k = T.key(t.x, t.z)
      const c = T.grid.get(k)
      if (c) c.add(t.id)
      else T.grid.set(k, new Set([t.id]))
    })
    T.next = s.traces.length + 1
    T.version++
    this.guns.hits = new Map(s.hits)
    this.records = s.records
    this.goals = s.goals
    this.marks = s.marks
    this.tips = new Set(s.tips)
    this.seen = new Set(s.seen)
    this.played = s.played
    e.update(0)
    return this
  }
}
