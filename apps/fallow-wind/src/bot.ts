import { clamp, wrapAngle } from './core/math.ts'
import type { Action } from './player/input.ts'
import type { Animal } from './sim/animals.ts'
import { fall } from './sim/ballistics.ts'
import { Nav } from './sim/nav.ts'
import type { Session } from './sim/session.ts'
import { SPECIES } from './sim/species.ts'

export type Phase = 'track' | 'spot' | 'stalk' | 'shoot' | 'wait' | 'trail' | 'collect' | 'done'
export interface BotOptions { from?: 'downwind' | 'upwind'; range?: number; weapon?: 'rifle' | 'bow'; tracks?: number; shoot?: boolean; crouchAt?: number; species?: number }
export class Bot {
  s: Session
  phase: Phase = 'track'
  prey: Animal | null = null
  t = 0
  since = 0
  path: [number, number][] = []
  log: { t: number; what: string }[] = []
  o: Required<BotOptions>
  reads = 0
  shots = 0
  fast = false
  private nav: Nav
  private planT = -99
  private useT = 0
  private stuckT = 0
  private last = [0, 0]
  constructor(s: Session, o: BotOptions = {}) {
    this.s = s
    this.o = { from: 'downwind', range: 85, weapon: 'rifle', tracks: 4, shoot: true, crouchAt: 140, species: 0, ...o }
    this.nav = s.animals.nav
    if (this.o.tracks === 0) this.go('spot')
  }
  say(what: string) {
    this.log.push({ t: Math.round(this.t * 10) / 10, what })
  }
  go(p: Phase) {
    this.phase = p
    this.since = 0
    this.path = []
    this.planT = -99
    this.say(p)
  }
  private look(x: number, y: number, z: number, rate: number, dt: number) {
    const P = this.s.player
    const dx = x - P.x, dz = z - P.z, dy = y - P.eyeY
    const wy = wrapAngle(Math.atan2(dx, -dz) - P.yaw), wp = Math.atan2(dy, Math.hypot(dx, dz)) - P.pitch
    const k = rate * dt
    return { look: [clamp(wy * 0.22, -k, k), clamp(-wp * 0.22, -k, k)] as [number, number], err: Math.hypot(wy, wp) }
  }
  private walk(dt: number, down: Action[], v = 1): { move: [number, number]; look: [number, number]; down: Action[] } {
    const P = this.s.player
    while (this.path.length > 1 && Math.hypot(this.path[0]![0] - P.x, this.path[0]![1] - P.z) < 6) this.path.shift()
    const p = this.path[0]
    if (!p) return { move: [0, 0], look: [0, 0], down }
    this.stuckT += dt
    if (this.stuckT > 3) {
      if (Math.hypot(P.x - this.last[0]!, P.z - this.last[1]!) < 0.5) this.side = this.side > 0 ? -1.2 : 1.2
      else this.side = 0
      this.last = [P.x, P.z]
      this.stuckT = 0
    }
    const y = this.s.world.heightAt(p[0], p[1]) + 1.2
    const l = this.look(p[0], y, p[1], 2.2, dt)
    return { move: [this.side * v, v], look: l.look, down }
  }
  private side = 0
  private plan(x: number, z: number, cover: number) {
    const P = this.s.player
    this.path = this.nav.path(P.x, P.z, x, z, cover)
    this.path.push([x, z])
  }
  vital(a: Animal): [number, number, number] {
    a.rig.solve()
    const j = a.s.j
    return a.rig.boneWorld(2, [0, j.thorax[1] * 0.78, j.hum[2] + (j.pelvis[2] - j.hum[2]) * 0.2])
  }
  update(dt: number) {
    this.t += dt
    this.since += dt
    const S = this.s, P = S.player, I = S.input
    let out: { move: [number, number]; look: [number, number]; down: Action[] } = { move: [0, 0], look: [0, 0], down: [] }
    if (P.weapon !== this.o.weapon && !P.nextWeapon && Math.floor(this.t * 2) % 2) out.down.push(this.o.weapon)
    const a = this.prey
    if (this.phase === 'track') {
      const best = this.nextTrack(4)
      const t = S.target?.trace
      if (t && !t.seen && this.useT <= 0) {
        const n = Object.keys(S.goals).length
        out.down.push('use')
        this.useT = 0.9
        this.reads++
        if (n === 0) this.say('最初の足跡を調べた')
      } else if (best) {
        const l = this.look(best.x, S.world.heightAt(best.x, best.z), best.z, 2.4, dt)
        out.look = l.look
        if (Math.hypot(best.x - P.x, best.z - P.z) > 1.6 && l.err < 1) out.move = [0, 0.8]
      } else if (this.since > 5) this.go('spot')
      this.useT -= dt
      if (this.reads >= this.o.tracks || this.since > 70) this.go('spot')
    } else if (this.phase === 'spot') {
      const c = S.animals.list.filter((q) => !q.dead && q.i.species === this.o.species && q.i.scale > 0.7).sort((p, q) => Math.hypot(p.x - P.x, p.z - P.z) - Math.hypot(q.x - P.x, q.z - P.z))[0]
      this.prey = c ?? null
      if (c) {
        const d = Math.hypot(c.x - P.x, c.z - P.z)
        const see = S.sighted(c)
        if (d < 260 && see > 0.25) {
          const l = this.look(c.x, S.world.heightAt(c.x, c.z) + 0.8, c.z, 1.6, dt)
          out.look = l.look
          if (l.err < 0.3 || P.glass > 0.5) out.down.push('glass')
          if (S.seen.has(c.id) || this.since > 14) this.go('stalk')
        } else {
          if (this.t - this.planT > 8) {
            this.planT = this.t
            const w = S.env.wind, l = Math.hypot(w.x, w.z) || 1, sg = this.o.from === 'downwind' ? 1 : -1
            this.plan(c.x + (w.x / l) * 130 * sg, c.z + (w.z / l) * 130 * sg, 0.2)
          }
          out = this.walk(dt, out.down, 1)
          if (this.since > 160) this.go('stalk')
        }
      }
    } else if (this.phase === 'stalk' && a) {
      const d = Math.hypot(a.x - P.x, a.z - P.z)
      const near = this.o.range < 50 ? S.animals.list.find((q) => !q.dead && q.i.species === a.i.species && q !== a && Math.hypot(q.x - P.x, q.z - P.z) < Math.min(d - 4, this.o.range)) : null
      if (near) this.prey = near
      if (a.dead) this.go('trail')
      else if (d < this.o.range && S.sighted(a) > 0.45 && this.o.shoot && a.level < 3) this.go('shoot')
      else {
        if (this.t - this.planT > (d > 160 ? 6 : 3)) {
          this.planT = this.t
          const w = S.env.wind, l = Math.hypot(w.x, w.z) || 1, sg = this.o.from === 'downwind' ? 1 : -1
          const wx = w.x / l * sg, wz = w.z / l * sg
          const along = (P.x - a.x) * wx + (P.z - a.z) * wz
          const off = Math.abs((P.x - a.x) * -wz + (P.z - a.z) * wx)
          const stand = Math.max(4, Math.min(d * 0.7, along > 0 && off < along * 0.7 ? d * 0.7 : 125))
          this.plan(a.x + wx * stand, a.z + wz * stand, 0.35)
          if (along <= 0 || off > along) this.path = this.around(a, wx, wz)
        }
        const low = d < this.o.crouchAt
        const down = this.o.range < 50 && d < 60 && d > this.o.range
        if (down !== (P.stance === 2) && Math.floor(this.t * 2) % 2 && P.speed < 2) out.down.push('prone')
        else if (!down && low !== (P.stance === 1) && Math.floor(this.t * 4) % 2) out.down.push('crouch')
        const run = d > 330 && P.stamina > 0.4 ? (['run'] as Action[]) : []
        const wary = this.o.range < 50 && d < 85
        const eyes = wary && this.since % 240 < 150 && S.animals.list.some((q) => !q.dead && Math.hypot(q.x - P.x, q.z - P.z) < 85 && q.i.species === a.i.species && q.act !== 'graze' && q.act !== 'sleep' && Math.abs(wrapAngle(Math.atan2(P.x - q.x, -(P.z - q.z)) - q.yaw - q.rig.look.yaw)) < 2)
        out = this.walk(dt, [...out.down, ...run], (a.level > 0 && d < 160) || eyes ? 0 : wary ? 0.6 : 1)
        if (a.level === 3 && this.since > 20) {
          this.say(`${SPECIES[a.i.species]!.jp}に気づかれた(${d.toFixed(0)} m、${{ sight: '目', sound: '耳', smell: '鼻', herd: '仲間', wolf: '狼', hit: '被弾', '': '' }[a.why]})`)
          if (this.o.shoot) this.go('spot')
        }
      }
    } else if (this.phase === 'shoot' && a) {
      const v = this.vital(a)
      const d = Math.hypot(v[0] - P.x, v[2] - P.z)
      const lead = d / (this.o.weapon === 'rifle' ? 830 : 86)
      const x = v[0] + Math.sin(a.yaw) * a.speed * lead, z = v[2] - Math.cos(a.yaw) * a.speed * lead
      const l = this.look(x, v[1] + fall(this.o.weapon, d), z, 1.1, dt)
      out.look = l.look
      out.down.push('aim')
      if (P.aim > 0.8 && l.err < 0.03) out.down.push('breath')
      const w = S.world, clear = w.trunkHit(P.x, P.eyeY, P.z, v[0], v[1], v[2]) < 0
      const side = Math.abs(Math.sin(Math.atan2(a.x - P.x, -(a.z - P.z)) - a.yaw))
      const D = P.dir()
      const tx = x - P.x, ty = v[1] + fall(this.o.weapon, d) - P.eyeY, tz = z - P.z, tl = Math.hypot(tx, ty, tz)
      const miss = Math.acos(clamp((tx * D[0] + ty * D[1] + tz * D[2]) / tl, -1, 1)) * tl
      const ready = this.o.weapon === 'rifle' ? P.scope > 0.95 && P.chambered : P.draw >= 1
      if (ready && miss < 0.045 && clear && (side > 0.6 || this.since > 14) && a.speed < 1.6 && this.since > 1.8 && I.down.has('breath')) {
        out.down.push('fire')
        this.shots++
        this.say(`発砲(${d.toFixed(0)} m)`)
        this.go('wait')
      }
      if (a.level === 3) this.go('stalk')
      if (!clear && this.since > 6) {
        out.move = [Math.sin(this.t * 0.4) > 0 ? 0.8 : -0.8, 0.3]
      }
      if (this.since > 40) this.go('stalk')
    } else if (this.phase === 'wait' && a) {
      if (this.since < 1) out.down.push('aim')
      if (this.since > 5) this.go(a.wounds.length || a.dead ? 'trail' : 'spot')
    } else if (this.phase === 'trail' && a) {
      if (a.dead) this.go('collect')
      else {
        const b = this.nextTrack(14, true)
        if (b) {
          const l = this.look(b.x, S.world.heightAt(b.x, b.z), b.z, 2, dt)
          out.look = l.look
          out.move = [0, l.err < 1 ? 1 : 0.2]
          if (S.target?.trace?.kind === 'blood' && !S.target.trace.seen && this.useT <= 0) {
            out.down.push('use')
            this.useT = 1
          }
          this.useT -= dt
        } else {
          if (this.t - this.planT > 4) {
            this.planT = this.t
            this.plan(a.x, a.z, 0.1)
          }
          out = this.walk(dt, out.down, 1)
        }
        if (this.since > 90 && Math.hypot(a.x - P.x, a.z - P.z) < 90) this.go('shoot')
      }
    } else if (this.phase === 'collect' && a) {
      const d = Math.hypot(a.x - P.x, a.z - P.z)
      if (a.collected) {
        this.say('回収した')
        this.phase = 'done'
      } else if (d > 1.7 && !(S.target?.kind === 'corpse' && S.hold > 0)) {
        if (d < 9) {
          const l = this.look(a.x, S.world.heightAt(a.x, a.z) + 0.2, a.z, 2, dt)
          out.look = l.look
          out.move = [0, l.err < 1.2 ? 0.8 : 0]
          if (S.target?.kind === 'corpse') out = { move: [0, 0], look: l.look, down: ['use'] }
        } else {
          if (this.t - this.planT > 5) {
            this.planT = this.t
            this.plan(a.x, a.z, 0)
          }
          out = this.walk(dt, P.stance ? (Math.floor(this.t * 4) % 2 ? ['crouch'] : []) : ['run'], 1)
        }
      } else {
        out.look = this.look(a.x, S.world.heightAt(a.x, a.z) + 0.2, a.z, 2, dt).look
        out.down.push('use')
      }
    }
    if (this.o.shoot === false && this.phase === 'shoot') this.go('stalk')
    I.test = out
  }
  private around(a: Animal, wx: number, wz: number): [number, number][] {
    const P = this.s.player
    const cross = (P.x - a.x) * -wz + (P.z - a.z) * wx, sg = cross > 0 ? 1 : -1
    const R = 190
    const mid: [number, number] = [a.x - wz * sg * R, a.z + wx * sg * R]
    const end: [number, number] = [a.x + wx * 135, a.z + wz * 135]
    if (Math.hypot(P.x - a.x, P.z - a.z) > R * 1.3 || (P.x - a.x) * wx + (P.z - a.z) * wz < -40) return [...this.nav.path(P.x, P.z, mid[0], mid[1], 0.3), ...this.nav.path(mid[0], mid[1], end[0], end[1], 0.3)]
    return [...this.nav.path(P.x, P.z, end[0], end[1], 0.3)]
  }
  private nextTrack(r: number, blood = false) {
    const S = this.s, P = S.player
    let b: { x: number; z: number } | null = null, bs = 1e9
    S.traces.near(P.x, P.z, r, (t, d) => {
      if (t.seen || (blood ? t.kind !== 'blood' || t.owner !== this.prey?.id : t.species !== 0 || t.kind !== 'track')) return
      if (!blood && S.traces.visible(t) < 0.1) return
      const f = Math.sin(t.yaw) * (t.x - P.x) - Math.cos(t.yaw) * (t.z - P.z)
      const s = blood ? -t.born * 1000 + d * 0.01 : Math.abs(d - 2.6) + (f < 0 ? 3 : 0)
      if (s < bs) {
        bs = s
        b = t
      }
    })
    return b as { x: number; z: number } | null
  }
}
