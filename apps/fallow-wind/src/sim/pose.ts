import { clamp, damp, lerp, smooth, wrapAngle } from '../core/math.ts'
import { BONE, NB, type P3, type Species } from './species.ts'

type V = [number, number, number]
const sub = (a: P3, b: P3): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const len = (a: P3) => Math.hypot(a[0], a[1], a[2])
const cross = (a: P3, b: P3): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const nrm = (a: P3): V => {
  const l = len(a) || 1e-9
  return [a[0] / l, a[1] / l, a[2] / l]
}
export type M3 = [number, number, number, number, number, number, number, number, number]
export const mul = (a: M3, b: M3): M3 => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
]
export const app = (m: M3, v: P3): V => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]
export const rotX = (a: number): M3 => {
  const c = Math.cos(a), s = Math.sin(a)
  return [1, 0, 0, 0, c, -s, 0, s, c]
}
export const rotY = (a: number): M3 => {
  const c = Math.cos(a), s = Math.sin(a)
  return [c, 0, s, 0, 1, 0, -s, 0, c]
}
export const rotZ = (a: number): M3 => {
  const c = Math.cos(a), s = Math.sin(a)
  return [c, -s, 0, s, c, 0, 0, 0, 1]
}
const basis = (d: P3, side: P3): M3 => {
  const y = nrm(d)
  const z = nrm(cross(side, y))
  const x = cross(y, z)
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]]
}
const tr = (m: M3): M3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]
const align = (rest: P3, restSide: P3, d: P3, side: P3): M3 => mul(basis(d, side), tr(basis(rest, restSide)))

export type Act = 'move' | 'stand' | 'alert' | 'graze' | 'drink' | 'lie' | 'sleep' | 'dead' | 'sniff' | 'howl'

interface Leg {
  side: 1 | -1
  front: boolean
  top: P3
  a: P3
  b: P3
  c: P3
  d: P3
  hoof: P3
  L: [number, number, number, number]
  bones: [number, number, number, number]
  neutral: V
  foot: V
  from: V
  to: V
  planted: boolean
  t: number
  off: number
  fresh: boolean
  yaw: number
  ny: V
}
export interface Ground {
  h: (x: number, z: number) => number
  water: (x: number, z: number) => number
}

export class Rig {
  s: Species
  k: number
  bulk: number
  x = 0
  z = 0
  y = 0
  yaw = 0
  speed = 0
  want = 0
  phase = 0
  act: Act = 'stand'
  actT = 0
  legs: Leg[]
  R: M3[] = Array.from({ length: NB }, () => [1, 0, 0, 0, 1, 0, 0, 0, 1] as M3)
  O: V[] = Array.from({ length: NB }, () => [0, 0, 0] as V)
  rest: P3[]
  pitch = 0
  roll = 0
  lean = 0
  hip = 0
  height = 0
  lie = 0
  death = 0
  deathSide = 1
  deathV = 0
  neck = 0
  headDown = 0
  look = { yaw: 0, pitch: 0, wy: 0, wp: 0 }
  ears = [0, 0]
  earT = [0, 0]
  tail = 0
  tailWant = 0
  chew = 0
  turnRate = 0
  yawPrev = 0
  bend = 0
  shift = 0
  drop = 0
  limp = 0
  t = 0
  onStep: ((leg: number, x: number, z: number, yaw: number) => void) | null = null
  slip = 0
  gaitW = [1, 0, 0]
  ground: Ground
  stagger = 0
  constructor(s: Species, scale: number, bulk: number, g: Ground) {
    this.s = s
    this.k = scale
    this.bulk = bulk
    this.ground = g
    const j = s.j
    const m = (p: P3, side: number): P3 => [p[0] * side, p[1], p[2]]
    const R: P3[] = new Array(NB)
    R[BONE.pelvis] = j.pelvis
    R[BONE.loin] = j.loin
    R[BONE.thorax] = j.thorax
    R[BONE.chest] = j.chest
    R[BONE.neck1] = j.neck1
    R[BONE.neck2] = j.neck2
    R[BONE.head] = j.head
    R[BONE.jaw] = j.jaw
    R[BONE.tail1] = j.tail1
    R[BONE.tail2] = j.tail2
    for (const [q, o] of [[1, 0], [-1, 1]] as const) {
      R[BONE.earL + o] = m(j.ear, q)
      const f = o ? BONE.scapR : BONE.scapL, h = o ? BONE.femR : BONE.femL
      R[f] = m(j.scap, q)
      R[f + 1] = m(j.hum, q)
      R[f + 2] = m(j.rad, q)
      R[f + 3] = m(j.can, q)
      R[f + 4] = m(j.fet, q)
      R[h] = m(j.fem, q)
      R[h + 1] = m(j.tib, q)
      R[h + 2] = m(j.met, q)
      R[h + 3] = m(j.fetH, q)
    }
    this.rest = R
    const mk = (side: 1 | -1, front: boolean): Leg => {
      const b0 = front ? (side > 0 ? BONE.scapL : BONE.scapR) + 1 : side > 0 ? BONE.femL : BONE.femR
      const a = m(front ? j.hum : j.fem, side), b = m(front ? j.rad : j.tib, side), c = m(front ? j.can : j.met, side), d = m(front ? j.fet : j.fetH, side), hoof = m(front ? j.hoof : j.toe, side)
      return {
        side, front, top: m(j.scap, side), a, b, c, d, hoof, L: [len(sub(b, a)), len(sub(c, b)), len(sub(d, c)), len(sub(hoof, d))], bones: [b0, b0 + 1, b0 + 2, b0 + 3],
        neutral: [hoof[0], 0, hoof[2]], foot: [0, 0, 0], from: [0, 0, 0], to: [0, 0, 0], planted: true, t: 0, off: 0, fresh: true, yaw: 0, ny: [0, 1, 0],
      }
    }
    this.legs = [mk(1, false), mk(1, true), mk(-1, false), mk(-1, true)]
  }
  local(p: P3): V {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw)
    const k = this.k
    return [this.x + (p[0] * c - p[2] * s) * k, 0, this.z + (p[0] * s + p[2] * c) * k]
  }
  place(x: number, z: number, yaw: number) {
    this.x = x
    this.z = z
    this.yaw = this.yawPrev = yaw
    for (const l of this.legs) {
      const p = this.local(l.neutral)
      l.foot = [p[0], this.ground.h(p[0], p[2]), p[2]]
      l.planted = true
      l.fresh = false
      l.yaw = yaw
    }
    this.y = this.ground.h(x, z)
    this.hip = this.y
    this.height = 1
  }
  setAct(a: Act) {
    if (a === this.act) return
    this.act = a
    this.actT = 0
  }
  strideFor(v: number) {
    const g = this.s.gait, k = this.k, s = g.stride
    if (v < g.walk) return lerp(s[0] * 0.55, s[0], v / g.walk) * k
    if (v < g.trot) return lerp(s[0], s[1], (v - g.walk) / (g.trot - g.walk)) * k
    return lerp(s[1], s[2], clamp((v - g.trot) / (g.run - g.trot))) * k
  }
  step(dt: number) {
    const s = this.s, g = s.gait
    this.t += dt
    this.actT += dt
    this.y = this.ground.h(this.x, this.z)
    const v = this.speed
    const tr2 = smooth(g.walk * 1.25, g.walk * 1.25 + (g.trot - g.walk) * 0.35, v)
    const ga = s.id === 1 ? 0 : smooth(g.trot * 1.2, g.trot * 1.2 + (g.run - g.trot) * 0.16, v)
    const w = this.gaitW
    const bound = s.runStyle === 'bound'
    const target = bound ? [v > 0.02 ? 0 : 1, 0, v > 0.02 ? 1 : 0] : [(1 - tr2) * (1 - ga), tr2 * (1 - ga), ga]
    for (let i = 0; i < 3; i++) w[i] = damp(w[i]!, target[i]!, 6, dt)
    const T = v > 0.03 ? this.strideFor(v) / v : 1
    const moving = this.death === 0 && this.lie < 0.05 && (v > 0.04)
    if (moving) this.phase = (this.phase + dt / T) % 1
    const slow = bound && v < g.trot
    const G = bound ? (slow ? [0, 0.46, 0.04, 0.5] : [0, 0.42, 0.05, 0.5]) : [0, 0.5, 0.13, 0.64]
    const Wk = [0, 0.25, 0.5, 0.75], Tr = [0, 0.5, 0.5, 0]
    const duty = clamp(w[0]! * 0.64 + w[1]! * lerp(0.47, 0.36, clamp((v - g.trot) / (g.run - g.trot))) + w[2]! * (bound ? (slow ? 0.5 : 0.24) : 0.3 + 0.08 * (1 - clamp((v - g.trot) / (g.run - g.trot)))), 0.2, 0.8)
    this.turnRate = damp(this.turnRate, dt > 0 ? wrapAngle(this.yaw - this.yawPrev) / dt : 0, 8, dt)
    this.yawPrev = this.yaw
    const fx = Math.sin(this.yaw), fz = -Math.cos(this.yaw)

    let sup = 0, sx = 0
    this.legs.forEach((l, i) => {
      if (this.death > 0 || this.lie > 0.02) return
      const cs = [Wk[i]!, Tr[i]!, G[i]!]
      let bx = 0, by = 0
      for (let q = 0; q < 3; q++) {
        bx += w[q]! * Math.cos(cs[q]! * Math.PI * 2)
        by += w[q]! * Math.sin(cs[q]! * Math.PI * 2)
      }
      const off = Math.atan2(by, bx) / (Math.PI * 2)
      const ph = (((this.phase - off) % 1) + 1) % 1
      l.off = ph
      const nn = this.local(l.neutral)
      const reach = l.front ? 0.05 : -0.03
      const spd = v
      const swing = (1 - duty) * T
      if (moving) {
        const st = ph < duty
        if (l.planted && !st) {
          l.planted = false
          l.from = [l.foot[0], l.foot[1], l.foot[2]]
          l.t = (ph - duty) / (1 - duty)
        }
        if (!l.planted) {
          const t = st ? 1 : clamp((ph - duty) / (1 - duty))
          l.t = Math.max(l.t, t)
          const rem = (1 - l.t) * swing
          const lead = spd * (rem + duty * T * 0.5) + reach * this.k
          const arc = this.turnRate * rem
          const ca = Math.cos(arc), sa = Math.sin(arc)
          const ox = nn[0] - this.x, oz = nn[2] - this.z
          const tx = this.x + ox * ca - oz * sa + fx * lead, tz = this.z + ox * sa + oz * ca + fz * lead
          l.to = [tx, this.ground.h(tx, tz), tz]
          if (st || l.t >= 1) {
            l.planted = true
            l.foot = [l.to[0], l.to[1], l.to[2]]
            l.yaw = this.yaw + this.turnRate * 0.1
            this.onStep?.(i, l.foot[0], l.foot[2], l.yaw)
          }
        }
      } else if (!l.planted) {
        l.t = Math.min(1, l.t + dt / 0.28)
        const h = this.ground.h(nn[0], nn[2])
        l.to = [nn[0], h, nn[2]]
        if (l.t >= 1) {
          l.planted = true
          l.foot = [l.to[0], l.to[1], l.to[2]]
          l.yaw = this.yaw
          this.onStep?.(i, l.foot[0], l.foot[2], l.yaw)
        }
      } else {
        const d = Math.hypot(l.foot[0] - nn[0], l.foot[2] - nn[2])
        const lim = 0.13 * this.k * (s.j.fem[1] / 0.8)
        if (d > lim * (1 + i * 0.12) && !this.legs.some((q) => !q.planted)) {
          l.planted = false
          l.t = 0
          l.from = [l.foot[0], l.foot[1], l.foot[2]]
        }
      }
      if (l.planted) {
        sup++
        sx += l.side
      }
    })
    this.shift = damp(this.shift, sup && sup < 4 ? (sx / sup) * 0.012 * (w[0]! + 0.4 * w[1]!) : 0, 7, dt)
    const centr = clamp((v * this.turnRate) / 9.8, -0.6, 0.6)
    const pivot = v < 0.4 ? clamp(this.turnRate * 0.05, -0.09, 0.09) : 0
    this.lean = damp(this.lean, centr * 0.75 + pivot, 5, dt)
    this.bend = damp(this.bend, clamp(this.turnRate * (v > 2 ? 0.2 : 0.33), -0.5, 0.5), 5, dt)
    const L = this.look
    L.yaw = damp(L.yaw, L.wy, 5.5, dt)
    L.pitch = damp(L.pitch, L.wp, 5, dt)
    for (const i of [0, 1]) this.ears[i] = damp(this.ears[i]!, this.earT[i]!, 9, dt)
    this.tail = damp(this.tail, this.tailWant, 7, dt)
    const down = this.act === 'graze' || this.act === 'drink' || this.act === 'sniff' ? 1 : 0
    this.headDown = damp(this.headDown, down, down ? 2.3 : 5.5, dt)
    const up = this.act === 'alert' ? 1 : this.act === 'stand' ? 0.45 : this.act === 'howl' ? 1.25 : this.act === 'sleep' ? -0.8 : this.act === 'move' ? lerp(s.id === 4 ? -0.5 : 0.3, -0.12, smooth(1, g.run * 0.7, v)) : 0.3
    this.neck = damp(this.neck, up, this.act === 'alert' ? 8 : 3.2, dt)
    const li = this.act === 'lie' || this.act === 'sleep' ? 1 : 0
    this.lie = li ? Math.min(1, this.lie + dt / 2.6) : Math.max(0, this.lie - dt / 1.7)
    if (this.act === 'dead') this.death = Math.min(1, this.death + dt / 1.15)
    this.chew += dt * (this.act === 'graze' ? 2.1 : this.act === 'lie' ? 1.2 : 0)
  }

  solve() {
    const s = this.s, k = this.k, j = s.j, w = this.gaitW, G = this.ground
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw)
    const Y: M3 = [cy, 0, -sy, 0, 1, 0, sy, 0, cy]
    const zf = j.hum[2] * k, zb = j.fem[2] * k
    const gh = (z: number) => {
      const f = this.legs.filter((l) => l.front === (z < 0))
      let a = 0
      for (const l of f) a += l.planted ? l.foot[1] : lerp(l.from[1], l.to[1], l.t)
      return a / f.length
    }
    const at = (x: number, z: number) => G.h(this.x + x * cy - z * sy, this.z + x * sy + z * cy)
    const lying = smooth(0, 1, this.lie), dead = this.death
    let hf = gh(-1), hb = gh(1)
    if (dead > 0 || lying > 0.5) {
      hf = at(0, zf)
      hb = at(0, zb)
    }
    const slope = Math.atan2(hf - hb, zb - zf)
    const run = w[2]!, trot = w[1]!, walk = w[0]!
    const ph = this.phase * Math.PI * 2
    const v = this.speed
    const mv = smooth(0.05, 0.5, v)
    const legL = j.fem[1]
    const gp = ph - 0.75
    const amp = clamp(v / s.gait.run)
    const bob = legL * k * (walk * 0.016 * Math.cos(ph * 2) + trot * 0.045 * Math.cos(ph * 2 - 0.6) * s.bounce + run * (0.05 + 0.055 * amp) * s.bounce * Math.sin(gp + 0.6)) * mv
    const rock = run * mv * (0.1 + 0.13 * amp) * Math.sin(gp + 2.05) * s.bounce
    const flex = run * mv * s.flex * (0.15 + 0.2 * amp) * Math.sin(gp + 0.2)
    const pitch = slope * 0.92 + (s.id === 4 && this.act === 'alert' ? 0.32 * (1 - mv) : 0) + rock + (this.act === 'sniff' ? -0.03 : 0)
    const crouch = run * 0.055 + trot * 0.012 + (s.id === 4 ? 0.2 * (1 - smooth(s.gait.trot, s.gait.run * 0.6, v)) * mv : 0)
    const groundR = this.headDown * (s.id === 1 ? 0.12 : s.id === 0 ? 0.05 : 0.02)
    const chestLow = s.id === 0 ? 0.5 : s.id === 1 ? 1.0 : s.id === 2 ? 0.32 : s.id === 3 ? 0.44 : 0.12
    const sit = s.id === 4 ? (1 - smooth(0.02, 0.6, this.speed)) * (1 - lying) * (this.act === 'alert' ? 0.45 : 1) : 0
    const lieDrop = (chestLow - 0.035 * legL) * lying + sit * 0.052
    const deadSide = this.deathSide
    const dRoll = smooth(0.08, 0.8, dead) * 1.5 * deadSide
    const halfW = (s.id === 1 ? 0.3 : s.id === 2 ? 0.2 : s.id === 4 ? 0.06 : 0.15) * this.bulk
    const pivotY = (j.thorax[1] * 0.42 + chestLow * 0.58)
    const deadY = lerp(0, halfW - pivotY, smooth(0.0, 0.78, dead)) + 0.05 * legL * Math.sin(Math.min(1, dead * 1.3) * Math.PI) * -1
    const midZ = (zf + zb) / 2
    const mid = (hf + hb) / 2
    const mr = mul(mul(Y, rotX(pitch + groundR * -0.9)), rotZ(-this.lean - this.shift * 1.4 + (lying * 0.1 + 0) * deadSide + dRoll + this.stagger))
    const base: V = [this.x, 0, this.z]
    const cen = app(Y, [this.shift * k + this.lean * 0.12 * k, 0, midZ])
    base[0] += cen[0]
    base[2] += cen[2]
    base[1] = mid + bob - crouch * legL * k + (pivotY - lieDrop + deadY) * k
    const restMid: V = [0, pivotY, midZ / k]
    const O = this.O, R = this.R, r = this.rest
    const put = (b: number, m: M3, o: V) => {
      R[b] = m
      O[b] = o
    }
    const from = (pb: number, b: number, extra?: M3) => {
      const d = sub(r[b]!, r[pb]!)
      const q = app(R[pb]!, [d[0] * k, d[1] * k, d[2] * k])
      put(b, extra ? mul(R[pb]!, extra) : R[pb]!, [O[pb]![0] + q[0], O[pb]![1] + q[1], O[pb]![2] + q[2]])
    }
    const bend = this.bend + (lying > 0 ? 0.32 * lying * deadSide : 0)
    const thX = mul(mr, mul(rotY(-bend * 0.25), rotX(flex * -0.35)))
    const dT = sub(r[2]!, restMid)
    const tq = app(mr, [dT[0] * k, dT[1] * k, dT[2] * k])
    put(2, thX, [base[0] + tq[0], base[1] + tq[1], base[2] + tq[2]])
    const back = (b: number, child: number, extra: M3) => {
      const m = mul(R[child]!, extra)
      const d = sub(r[b]!, r[child]!)
      const q = app(R[child]!, [d[0] * k, d[1] * k, d[2] * k])
      put(b, m, [O[child]![0] + q[0], O[child]![1] + q[1], O[child]![2] + q[2]])
    }
    const wag = walk * mv * 0.045 * Math.sin(ph)
    back(1, 2, mul(rotX(flex * 0.55), rotY(bend * 0.3 + wag)))
    const d0 = sub(r[0]!, r[1]!)
    const q0 = app(R[1]!, [d0[0] * k, d0[1] * k, d0[2] * k])
    put(0, mul(R[1]!, mul(rotX(flex * 0.75), rotY(bend * 0.3 + wag))), [O[1]![0] + q0[0], O[1]![1] + q0[1], O[1]![2] + q0[2]])
    from(2, 3, mul(rotY(-bend * 0.2), rotX(flex * -0.12)))

    this.neckPose(from, k, bend, lying, dead, pitch, rock, mv)

    const flag = this.tail
    const sw = Math.sin(this.t * 7) * 0.25 * clamp(flag - 0.6) + 0.08 * Math.sin(this.t * 1.7)
    from(0, 10, mul(rotY(sw), rotX(s.id === 3 ? flag * 0.75 : flag * 2.0)))
    from(10, 11, mul(rotY(sw), rotX(s.id === 3 ? flag * 0.35 : flag * 0.55)))
    this.legsPose(k, lying, dead, Y, mr)
  }

  private neckPose(from: (a: number, b: number, e?: M3) => void, k: number, bend: number, lying: number, dead: number, pitch: number, rock: number, mv: number) {
    const s = this.s, j = s.j, R = this.R, O = this.O
    const L = this.look
    const hd = this.headDown
    const nod = this.gaitW[0]! * mv * 0.085 * Math.sin(this.phase * Math.PI * 4 + 1) + this.gaitW[1]! * mv * 0.035 * Math.sin(this.phase * Math.PI * 4 - 0.4) + this.gaitW[2]! * mv * -rock * 1.15
    const range = s.id === 2 ? 0.2 : s.id === 3 ? 0.36 : s.id === 4 ? 0.42 : s.id === 1 ? 0.32 : 0.46
    const upA = (this.neck - 0.35) * range
    let n1 = upA * 0.55 + nod - pitch * 0.45, n2 = upA * 0.45 + nod * 0.5 - pitch * 0.3
    let hp = -(upA * 0.92) - nod * 1.4 - pitch * 0.2 + L.pitch
    if (this.act === 'howl') hp += 0.75
    if (hd > 0.01) {
      const reach = this.act === 'drink'
      let lo = -2.4, hi = 0.4
      from(3, 4)
      const o = O[4]!
      const fx = Math.sin(this.yaw), fz = -Math.cos(this.yaw)
      const la = Math.hypot(j.neck2[1] - j.neck1[1], j.neck2[2] - j.neck1[2]), lb = Math.hypot(j.head[1] - j.neck2[1], j.head[2] - j.neck2[2])
      const a0 = Math.atan2(j.neck2[1] - j.neck1[1], j.neck1[2] - j.neck2[2]), b0 = Math.atan2(j.head[1] - j.neck2[1], j.neck2[2] - j.head[2])
      const m0 = Math.atan2(j.muzzle[1] - j.head[1], j.head[2] - j.muzzle[2]), lm = Math.hypot(j.muzzle[1] - j.head[1], j.muzzle[2] - j.head[2])
      const headAng = s.id === 2 ? -0.95 : s.id === 1 ? -1.15 : s.id === 3 ? -0.8 : -1.12
      const base = pitch
      const bob = 0.022 * Math.sin(this.chew * 2.9)
      for (let i = 0; i < 14; i++) {
        const q = (lo + hi) / 2
        const a = a0 + q * 0.62 + base, b = b0 + q * 1.02 + base
        const y = o[1] + k * (la * Math.sin(a) + lb * Math.sin(b) + lm * Math.sin(headAng))
        const x = k * (la * Math.cos(a) + lb * Math.cos(b) + lm * Math.cos(headAng))
        const gx = o[0] + fx * x, gz = o[2] + fz * x
        const g = this.ground.h(gx, gz)
        const wl = this.ground.water(gx, gz)
        const tgt = reach ? Math.max(g, wl) - 0.01 : this.act === 'sniff' ? g + 0.1 * k : g + (s.feedH + 0.025 + bob) * k
        if (y > tgt) hi = q
        else lo = q
      }
      const q = (lo + hi) / 2
      n1 = lerp(n1, q * 0.62, hd)
      n2 = lerp(n2, q * 0.4, hd)
      hp = lerp(hp, headAng - m0 - q * 1.02 - base, hd)
    }
    n1 = lerp(n1, -0.12 + 0.3 * this.neck, lying)
    n2 = lerp(n2, this.act === 'sleep' ? -0.9 : 0.1 + 0.2 * this.neck, lying)
    hp = lerp(hp, this.act === 'sleep' ? 0.35 : -0.15 - 0.2 * this.neck, lying)
    if (dead > 0) {
      const f = smooth(0.1, 0.9, dead)
      n1 = lerp(n1, -0.22, f)
      n2 = lerp(n2, 0.02, f)
      hp = lerp(hp, 0.3, f)
    }
    let ly = (L.yaw * (1 - hd) - bend * 0.7) * (1 - dead)
    const headR = Math.hypot(j.muzzle[1] - j.head[1], j.muzzle[2] - j.head[2]) * (this.death > 0 ? 0.2 : 0.3)
    const seek = (lo: number, hi: number, set: (q: number) => void) => {
      const at = (q: number) => {
        set(q)
        const o = O[6]!
        return o[1] - this.ground.h(o[0], o[2]) - headR * k
      }
      if (at(lo) > at(hi)) [lo, hi] = [hi, lo]
      for (let i = 0; i < 9; i++) {
        const q = (lo + hi) / 2
        if (at(q) > 0) hi = q
        else lo = q
      }
      return (lo + hi) / 2
    }
    if (this.act === 'sleep' && lying > 0) {
      ly = lerp(ly, 1.5 * this.deathSide, lying)
      const q = seek(-2.2, 0.4, (v) => {
        from(3, 4, mul(rotY(-ly * 0.27), rotX(v * 0.55)))
        from(4, 5, mul(rotY(-ly * 0.3), rotX(v * 0.45)))
        from(5, 6)
      })
      n1 = lerp(n1, q * 0.55, lying)
      n2 = lerp(n2, q * 0.45, lying)
      hp = lerp(hp, -q + 0.12, lying)
    }
    let droop = 0
    if (dead > 0) {
      const q = seek(-0.75, 0.75, (v) => {
        from(3, 4, mul(rotY(v * 0.6), rotX(n1)))
        from(4, 5, mul(rotY(v * 0.4), rotX(n2)))
        from(5, 6)
      })
      droop = q * smooth(0.3, 1, dead)
    }
    from(3, 4, mul(rotY(droop * 0.6 - ly * 0.27), rotX(n1)))
    from(4, 5, mul(rotY(droop * 0.4 - ly * 0.3), rotX(n2)))
    from(5, 6, mul(rotY(-ly * 0.43 - droop * 0.8), rotX(hp)))
    const jaw = this.act === 'graze' || (this.act === 'lie' && s.id < 2) ? 0.06 + 0.06 * Math.sin(this.chew * 6.5) : this.act === 'howl' ? 0.4 : dead > 0.5 ? 0.12 : 0
    from(6, 7, rotX(-jaw))
    const back = s.id === 4 ? 1.05 * mv * smooth(s.gait.walk, s.gait.run * 0.7, this.speed) : 0.35 * this.gaitW[2]! * mv
    for (const i of [0, 1]) {
      const sd = i ? -1 : 1
      const e = this.ears[i]!
      const flick = Math.max(0, Math.sin(this.t * 2.1 + i * 2 + s.id) - 0.96) * 14 * (dead > 0 ? 0 : 1)
      from(6, 8 + i, mul(rotY(sd * (e * 1.5 + flick * 0.6)), mul(rotX(back + (dead > 0.5 && s.id === 4 ? 0.7 : 0)), rotZ(sd * -(0.12 + e * 0.45)))))
    }
  }

  private legsPose(k: number, lying: number, dead: number, Y: M3, mr: M3) {
    const s = this.s, O = this.O, R = this.R, G = this.ground
    const side0 = app(mr, [1, 0, 0])
    this.legs.forEach((l, i) => {
      const [L1, L2, L3, L4] = l.L.map((q) => q * k) as [number, number, number, number]
      let foot: V, lift = 0, pitchHoof = 0
      if (l.planted) foot = l.foot
      else {
        const t = l.t
        const e = t * t * (3 - 2 * t)
        const g = this.gaitW
        const h = (g[0]! * 0.085 + g[1]! * 0.15 + g[2]! * (l.front ? 0.27 : 0.2)) * s.j.fem[1] * k * (this.speed < 0.05 ? 0.6 : 1)
        lift = Math.sin(Math.PI * Math.pow(t, 0.8)) * h
        const base = lerp(l.from[1], l.to[1], e)
        foot = [lerp(l.from[0], l.to[0], e), Math.max(base, G.h(lerp(l.from[0], l.to[0], e), lerp(l.from[2], l.to[2], e))) + lift, lerp(l.from[2], l.to[2], e)]
        pitchHoof = Math.sin(Math.PI * Math.pow(t, 0.62)) * (l.front ? 1.15 : 0.95) * smooth(0, 0.6, this.speed) - 0.28 * smooth(0.78, 0.98, t)
      }
      const bodyFoot = (p: P3): V => {
        const c = this.O[l.front ? 2 : 0]!, rr = this.rest[l.front ? 2 : 0]!
        const q = app(mr, [(p[0] - rr[0]) * k, (p[1] - rr[1]) * k, (p[2] - rr[2]) * k])
        return [c[0] + q[0], c[1] + q[1], c[2] + q[2]]
      }
      let fold = 0
      if (lying > 0) {
        const inside = l.side === this.deathSide
        const chest = s.id === 0 ? 0.5 : s.id === 1 ? 1.0 : s.id === 2 ? 0.32 : s.id === 3 ? 0.44 : 0.12
        const f = bodyFoot(l.front ? [l.hoof[0] * 1.05, chest - 0.0, l.hoof[2] + L3 * 0.75 / k] : [l.hoof[0] * (inside ? 1.7 : 2.6), chest, l.a[2] - 0.12 * s.j.fem[1]])
        const gy = G.h(f[0], f[2])
        const t = smooth(0, 1, lying)
        foot = [lerp(foot[0], f[0], t), lerp(foot[1], gy + 0.03 * k, t), lerp(foot[2], f[2], t)]
        fold = t
        pitchHoof = lerp(pitchHoof, 1.35, t)
      }
      if (dead > 0) {
        const t = smooth(0.05, 0.75, dead)
        const low = l.side !== this.deathSide
        const f = bodyFoot([l.hoof[0] * (low ? 1 : 0.7), l.hoof[1] + s.j.fem[1] * (l.front ? (low ? 0.06 : 0.02) : (low ? 0.02 : 0.05)), l.hoof[2] + (l.front ? (low ? -0.46 : -0.3) : (low ? 0.26 : 0.42)) * s.j.fem[1]])
        const gy = G.h(f[0], f[2]) + (low ? 0.02 : 0.05) * k
        const y2 = lerp(foot[1] + Math.sin(t * Math.PI) * 0.22 * k * (low ? 0.4 : 1), gy, t)
        foot = [lerp(foot[0], f[0], t), Math.max(y2, G.h(foot[0], foot[2])), lerp(foot[2], f[2], t)]
        pitchHoof = lerp(pitchHoof, low ? 0.75 : 0.95, t)
      }
      let top: V, sideV: V = side0
      if (l.front) {
        const sb = l.bones[0] - 1
        const tr0 = R[2]!, to = O[2]!, d = sub(l.top, this.rest[2]!)
        const q = app(tr0, [d[0] * k, d[1] * k, d[2] * k])
        const sp: V = [to[0] + q[0], to[1] + q[1], to[2] + q[2]]
        const loc = app(tr(R[2]!), sub(foot, sp))
        const ang = clamp(Math.atan2(-(loc[2] - (l.hoof[2] - l.top[2]) * k), Math.max(0.2 * k, -loc[1])), -0.6, 0.6) * 0.36
        R[sb] = mul(tr0, rotX(ang))
        O[sb] = sp
        const h = sub(l.a, l.top)
        const e = app(R[sb]!, [h[0] * k, h[1] * k, h[2] * k])
        top = [sp[0] + e[0], sp[1] + e[1], sp[2] + e[2]]
      } else {
        const h = sub(l.a, this.rest[0]!)
        const e = app(R[0]!, [h[0] * k, h[1] * k, h[2] * k])
        top = [O[0]![0] + e[0], O[0]![1] + e[1], O[0]![2] + e[2]]
      }
      const fw = app(mr, [0, 0, -1])
      const stancePh = l.planted && this.speed > 0.05 ? clamp(l.off / 0.6) : 0.3
      const heel = l.planted ? smooth(0.62, 1.05, stancePh) * 0.5 * smooth(0.1, 0.8, this.speed) : pitchHoof
      const rp = sub(l.d, l.hoof)
      const past = app(mul(mul(Y, rotX(0)), rotX(-heel)), [rp[0] * k, rp[1] * k, rp[2] * k])
      const reachMax = (L1 + L2 + L3) * 0.985
      let fet: V = [foot[0] + past[0], foot[1] + past[1], foot[2] + past[2]]
      let dv = sub(fet, top)
      let D = len(dv)
      if (D > reachMax) {
        const need = D - reachMax
        const u = nrm(dv)
        fet = [fet[0] - u[0] * need, fet[1] - u[1] * need, fet[2] - u[2] * need]
        if (l.planted) this.slip = Math.max(this.slip, 0)
        dv = sub(fet, top)
        D = len(dv)
      }
      const swingFold = l.front && !l.planted ? Math.sin(Math.PI * clamp(l.t * 1.12)) * (0.55 + 0.75 * this.gaitW[2]! + 0.3 * this.gaitW[1]!) * smooth(0, 0.6, this.speed) : 0
      const carpus = l.front ? 0.03 + swingFold + fold * 2.45 + (dead > 0 ? 0.3 * dead : 0) : 0
      const u = nrm(dv)
      sideV = nrm(cross(u, cross(sideV, u)))
      const f2 = nrm(cross(sideV, u))
      const fr = f2[0] * fw[0] + f2[1] * fw[1] + f2[2] * fw[2] >= 0 ? f2 : ([-f2[0], -f2[1], -f2[2]] as V)
      let p1: [number, number], p2: [number, number]
      if (l.front) {
        const low = Math.sqrt(L2 * L2 + L3 * L3 + 2 * L2 * L3 * Math.cos(carpus))
        const d = clamp(D, Math.abs(L1 - low) + 0.001, L1 + low - 0.001)
        const c1 = clamp((L1 * L1 + d * d - low * low) / (2 * L1 * d), -1, 1)
        const a1 = Math.acos(c1)
        p1 = [Math.cos(a1) * L1, -Math.sin(a1) * L1]
        const ex: [number, number] = [d - p1[0], -p1[1]]
        const el = Math.hypot(ex[0], ex[1])
        const c2 = clamp((L2 * L2 + el * el - L3 * L3) / (2 * L2 * el), -1, 1)
        const a2 = Math.atan2(ex[1], ex[0]) + Math.acos(c2)
        p2 = [p1[0] + Math.cos(a2) * L2, p1[1] + Math.sin(a2) * L2]
      } else {
        let lo = 0, hi = 1
        const calc = (q: number) => {
          const kn = lerp(0.55, 2.78, q), hk = lerp(0.5, 2.86, q)
          const a: [number, number] = [L1, 0]
          const t1 = Math.PI - kn
          const b: [number, number] = [a[0] + Math.cos(-t1) * L2, Math.sin(-t1) * L2]
          const t2 = -t1 + (Math.PI - hk)
          const c: [number, number] = [b[0] + Math.cos(t2) * L3, b[1] + Math.sin(t2) * L3]
          return { a, b, c, d: Math.hypot(c[0], c[1]) }
        }
        for (let it = 0; it < 13; it++) {
          const m = (lo + hi) / 2
          if (calc(m).d < D) lo = m
          else hi = m
        }
        const q = calc((lo + hi) / 2)
        const th = -Math.atan2(q.c[1], q.c[0])
        const ro = (p: [number, number]): [number, number] => [p[0] * Math.cos(th) - p[1] * Math.sin(th), p[0] * Math.sin(th) + p[1] * Math.cos(th)]
        p1 = ro(q.a)
        p2 = ro(q.b)
      }
      const toW = (p: [number, number]): V => [top[0] + u[0] * p[0] + fr[0] * p[1], top[1] + u[1] * p[0] + fr[1] * p[1], top[2] + u[2] * p[0] + fr[2] * p[1]]
      const A = top, B = toW(p1), C = toW(p2)
      const [b0, b1, b2, b3] = l.bones
      const X: P3 = [1, 0, 0]
      O[b0] = A
      R[b0] = align(sub(l.b, l.a), X, sub(B, A), sideV)
      O[b1] = B
      R[b1] = align(sub(l.c, l.b), X, sub(C, B), sideV)
      O[b2] = C
      R[b2] = align(sub(l.d, l.c), X, sub(fet, C), sideV)
      O[b3] = fet
      const hs = sub(foot, fet)
      R[b3] = align(sub(l.hoof, l.d), X, len(hs) > 1e-4 ? hs : [0, -1, 0], app(Y, X))
    })
  }
  boneWorld(b: number, rest: P3): V {
    const o = this.O[b]!, r = this.rest[b]!
    const q = app(this.R[b]!, [(rest[0] - r[0]) * this.k, (rest[1] - r[1]) * this.k, (rest[2] - r[2]) * this.k])
    return [o[0] + q[0], o[1] + q[1], o[2] + q[2]]
  }
  boneLocal(b: number, w: P3): V {
    const o = this.O[b]!, r = this.rest[b]!
    const q = app(tr(this.R[b]!), sub(w, o))
    return [q[0] / this.k + r[0], q[1] / this.k + r[1], q[2] / this.k + r[2]]
  }
}
