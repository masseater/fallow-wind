import type { Bus } from '../core/bus.ts'
import type { Env } from '../core/env.ts'
import { Rng, clamp, damp, lerp, smooth } from '../core/math.ts'
import { ARMS, zeroAngle, type Ballistics, type Weapon } from '../sim/ballistics.ts'
import type { Hunter } from '../sim/animals.ts'
import type { Ground, World } from '../world/world.ts'
import { TRUNK } from '../world/world.ts'
import { HALF } from '../world/worldgen.ts'
import type { Input } from './input.ts'

export type Stance = 0 | 1 | 2
const EYE = [1.68, 1.02, 0.34]
const SPEED = [1.75, 0.95, 0.36]
export const LOUD: Record<Ground, number> = { needle: 0.42, grass: 0.4, moss: 0.24, mud: 0.4, rock: 0.38, gravel: 0.85, water: 0.95 }

export class Player {
  x = 0
  y = 0
  z = 0
  vx = 0
  vz = 0
  yaw = 0
  pitch = 0
  stance: Stance = 0
  eye = 1.68
  speed = 0
  heart = 64
  breathT = 0
  air = 1
  holding = false
  winded = 0
  stamina = 1
  weapon: Weapon = 'rifle'
  nextWeapon: Weapon | null = null
  lower = 0
  aim = 0
  scope = 0
  zoom = 4
  glass = 0
  glassZoom = 7
  rounds = 5
  reserve = 25
  arrows = 12
  bolt = 0
  chambered = true
  draw = 0
  drawT = 0
  recoil = 0
  private rise = 0
  sway: [number, number] = [0, 0]
  swayV = { x: 0, y: 0 }
  bob: [number, number] = [0, 0]
  stride = 0
  side = 1
  turn: [number, number] = [0, 0]
  callT = 0
  windT = 0
  loud = 0
  t = 0
  fov = 62
  baseFov = 62
  size = 1
  steps = 0
  shotsFired = 0
  walked = 0
  kick = 0
  land = 0
  rng = new Rng(4242)
  world: World
  env: Env
  bus: Bus
  input: Input
  guns: Ballistics
  onFire: ((w: Weapon) => void) | null = null
  constructor(w: World, e: Env, b: Bus, i: Input, g: Ballistics) {
    this.world = w
    this.env = e
    this.bus = b
    this.input = i
    this.guns = g
  }
  place(x: number, z: number, yaw: number) {
    this.x = x
    this.z = z
    this.yaw = yaw
    this.pitch = 0
    this.vx = this.vz = 0
    this.y = this.world.heightAt(x, z)
  }
  dir(): [number, number, number] {
    const y = this.yaw + this.sway[0], p = this.pitch + this.sway[1]
    return [Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)]
  }
  get eyeY() {
    return this.y + this.eye
  }
  get aiming() {
    return this.aim > 0.6
  }
  get zoomed() {
    return Math.tan((this.fov * Math.PI) / 360) / Math.tan((62 * Math.PI) / 360)
  }
  hunter(cover: number, light: number): Hunter {
    const low = [1, 0.62, 0.32][this.stance]!
    this.size = lerp(1, low, 1) * (1 - 0.34 * cover)
    return { x: this.x, y: this.y, z: this.z, eye: this.eye, size: this.size, speed: this.speed, light }
  }
  update(dt: number) {
    const I = this.input, W = this.world
    this.t += dt
    const busy = this.bolt > 0 && this.bolt < 1
    this.yaw += I.look[0]
    this.pitch = clamp(this.pitch - I.look[1], -1.45, 1.4)
    this.turn[0] = damp(this.turn[0], clamp(I.look[0] / dt / 3, -1, 1), 9, dt)
    this.turn[1] = damp(this.turn[1], clamp(I.look[1] / dt / 3, -1, 1), 9, dt)
    if (I.hit.has('crouch')) this.stance = this.stance === 1 ? 0 : 1
    if (I.hit.has('prone')) this.stance = this.stance === 2 ? 1 : 2
    const running = I.down.has('run') && I.move[1] > 0.3 && this.aim < 0.2 && this.glass < 0.2 && this.stamina > 0.03
    if (running && this.stance) this.stance = 0
    const depth = W.waterDepth(this.x, this.z)
    if (depth > 0.35 && this.stance === 2) this.stance = 1
    const slope = (W.heightAt(this.x + this.vx * 0.3, this.z + this.vz * 0.3) - this.y) / Math.max(0.3, Math.hypot(this.vx, this.vz) * 0.3)
    let v = running ? 4.7 : SPEED[this.stance]!
    v *= clamp(1 - 0.75 * Math.max(0, slope) - 0.25 * Math.max(0, -slope), 0.22, 1) * lerp(1, 0.42, smooth(0.15, 1.1, depth)) * (this.aim > 0.3 || this.glass > 0.3 ? 0.5 : 1)
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw)
    const f = I.move[1] * (I.move[1] < 0 ? 0.7 : 1), r = I.move[0] * 0.82
    const tx = (s * f + c * r) * v, tz = (-c * f + s * r) * v
    const acc = running ? 5 : 9
    this.vx = damp(this.vx, tx, acc, dt)
    this.vz = damp(this.vz, tz, acc, dt)
    let nx = this.x + this.vx * dt, nz = this.z + this.vz * dt
    W.forTrees(nx, nz, 3, (_, x, z, sc, k) => {
      if (k === 9 || k === 8) return
      const rad = TRUNK[k]! * sc * 1.35 + 0.26
      const dx = nx - x, dz = nz - z, d = Math.hypot(dx, dz)
      if (d < rad && d > 1e-4) {
        nx = x + (dx / d) * rad
        nz = z + (dz / d) * rad
      }
    })
    const lim = HALF - 60
    nx = clamp(nx, -lim, lim)
    nz = clamp(nz, -lim, lim)
    const st = (W.heightAt(nx, nz) - W.heightAt(this.x, this.z)) / (Math.hypot(nx - this.x, nz - this.z) + 1e-5)
    if (W.waterDepth(nx, nz) > 1.25 || st > 1.35) {
      this.vx *= 0.2
      this.vz *= 0.2
      nx = this.x
      nz = this.z
    }
    const moved = Math.hypot(nx - this.x, nz - this.z)
    this.walked += moved
    this.x = nx
    this.z = nz
    this.speed = damp(this.speed, moved / dt, 10, dt)
    this.y = damp(this.y, W.heightAt(nx, nz), 24, dt)
    this.eye = damp(this.eye, EYE[this.stance]!, this.stance === 2 ? 4 : 6, dt)

    const L = this.stance === 2 ? 0.55 : this.stance === 1 ? 0.58 : lerp(0.72, 1.35, smooth(1.5, 4.5, this.speed))
    if (this.speed > 0.08) this.stride += moved / L
    const ph = this.stride * Math.PI
    const amp = clamp(this.speed / 1.7) * (this.stance === 2 ? 0.4 : 1) * (1 + 0.9 * smooth(2, 4.5, this.speed))
    this.bob = [damp(this.bob[0], Math.sin(ph) * 0.0085 * amp, 14, dt), damp(this.bob[1], -Math.abs(Math.cos(ph)) * 0.0095 * amp, 14, dt)]
    if (Math.floor(this.stride) !== this.steps) {
      this.steps = Math.floor(this.stride)
      this.side = -this.side
      const g = W.groundAt(this.x, this.z)
      const how = [1, 0.36, 0.2][this.stance]! * (this.speed < 1.1 && this.stance === 0 ? 0.6 : 1) * (1 + 2.1 * smooth(2.2, 4.4, this.speed))
      this.loud = LOUD[g] * how * (1 - 0.35 * this.env.wet)
      this.bus.emit('step', { x: this.x + c * this.side * 0.12, y: this.y, z: this.z + s * this.side * 0.12, ground: g, loud: this.loud, who: 'player', heavy: 0.8 })
    }
    this.loud = damp(this.loud, 0, 1.6, dt)

    const effort = smooth(2, 4.6, this.speed) * (1 + 0.8 * Math.max(0, slope))
    this.stamina = clamp(this.stamina + dt * (running ? -0.036 * (1 + Math.max(0, slope) * 2) : 0.05 * (1 - 0.5 * smooth(0.3, 1.7, this.speed))))
    const rest = 62 + (this.stance === 0 ? 5 : this.stance === 1 ? 2 : 0) + 22 * clamp(this.speed / 1.7) * (this.stance ? 0.7 : 1)
    const target = rest + 88 * effort + 14 * this.excite
    this.heart = damp(this.heart, target, target > this.heart ? 0.16 : 0.045, dt)
    this.excite = damp(this.excite, 0, 0.12, dt)
    this.breath(dt)
    this.arms(dt, busy, running)
    this.pan(dt)
  }
  excite = 0
  private breath(dt: number) {
    const I = this.input
    const want = I.down.has('breath') && (this.aim > 0.5 || this.glass > 0.5) && this.air > 0.02 && this.winded <= 0
    if (want) {
      this.air = Math.max(0, this.air - dt / lerp(7.5, 2.6, smooth(70, 150, this.heart)))
      if (this.air <= 0.02) this.winded = 3.2
    } else this.air = Math.min(1, this.air + dt / 5.5)
    this.winded = Math.max(0, this.winded - dt)
    this.holding = want
    const rate = lerp(0.24, 0.62, smooth(60, 150, this.heart))
    this.breathT += dt * rate * (want ? 0 : 1)
    const hr = smooth(62, 155, this.heart)
    const st = [1, 0.58, 0.24][this.stance]!
    const wild = (this.weapon === 'bow' && this.aim > 0.3 ? 1.35 + 1.3 * smooth(4, 10, this.drawT) : 1) * (1 + 0.9 * smooth(0.2, 1.5, this.speed)) * (this.winded > 0 ? 2.1 : 1)
    const b = Math.sin(this.breathT * Math.PI * 2)
    const beat = Math.pow(Math.max(0, Math.sin((this.t * this.heart * Math.PI) / 30)), 6)
    const k = (want ? 0.17 : 1) * st * wild
    const n1 = Math.sin(this.t * 0.83) + 0.6 * Math.sin(this.t * 1.71 + 1.3) + 0.3 * Math.sin(this.t * 3.7)
    const n2 = Math.sin(this.t * 0.71 + 2) + 0.6 * Math.sin(this.t * 1.93) + 0.3 * Math.sin(this.t * 4.1 + 0.7)
    const A = lerp(0.0016, 0.0052, hr)
    const tx = n1 * A * 0.75 * k, ty = (b * A * 1.7 + n2 * A * 0.4 + beat * 0.0008 * (0.5 + hr)) * k
    const m = Math.max(this.aim, this.glass) * 0.92 + 0.08
    this.sway[0] = damp(this.sway[0], tx * m, 12, dt)
    this.sway[1] = damp(this.sway[1], ty * m, 12, dt)
  }
  private arms(dt: number, busy: boolean, running: boolean) {
    const I = this.input
    if (I.hit.has('swap')) this.nextWeapon = this.weapon === 'rifle' ? 'bow' : 'rifle'
    if (I.hit.has('rifle') && this.weapon !== 'rifle') this.nextWeapon = 'rifle'
    if (I.hit.has('bow') && this.weapon !== 'bow') this.nextWeapon = 'bow'
    const glass = I.down.has('glass') && !busy
    this.glass = damp(this.glass, glass ? 1 : 0, glass ? 7 : 11, dt)
    const wantLow = this.nextWeapon !== null || glass || this.callT > 0 || this.windT > 0 ? 1 : running ? 0.42 : 0
    this.lower = damp(this.lower, wantLow, 9, dt)
    if (this.nextWeapon && this.lower > 0.93) {
      this.weapon = this.nextWeapon
      this.nextWeapon = null
      this.draw = 0
      this.aim = 0
      this.bus.emit('handle', { what: 'raise' })
    }
    const aim = I.down.has('aim') && !glass && !running && this.lower < 0.5 && !this.nextWeapon
    if (I.hit.has('aim') && !glass) this.bus.emit('handle', { what: this.weapon === 'bow' && this.arrows > 0 ? 'draw' : 'raise' })
    this.aim = clamp(this.aim + (aim ? dt / 0.3 : -dt / 0.22))
    if (I.hit.has('zoomIn')) this.glass > 0.5 ? (this.glassZoom = Math.min(12, this.glassZoom + 1)) : (this.zoom = Math.min(9, this.zoom + 1))
    if (I.hit.has('zoomOut')) this.glass > 0.5 ? (this.glassZoom = Math.max(5, this.glassZoom - 1)) : (this.zoom = Math.max(3, this.zoom - 1))
    this.recoil = damp(this.recoil, 0, 6.5, dt)
    if (this.rise > 0 && this.recoil < 0.6) {
      const back = Math.min(this.rise, this.rise * 5 * dt + 0.0004 * dt * 60)
      this.rise -= back
      this.pitch -= back
    }
    if (this.weapon === 'rifle') {
      this.scope = smooth(0.72, 1, this.aim) * (busy ? 0 : 1)
      if (busy || (!this.chambered && this.rounds > 0 && this.recoil < 0.25)) {
        const b0 = this.bolt
        this.bolt += dt / 1.15
        if (b0 <= 0.02 && this.bolt > 0) this.bus.emit('handle', { what: 'bolt' })
        if (this.bolt >= 1) {
          this.bolt = 0
          this.chambered = true
        }
      }
      if (I.hit.has('reload') && this.rounds < 5 && this.reserve > 0 && !this.loading) this.loading = 1.9
      if (this.loading > 0) {
        this.loading -= dt
        if (this.loading <= 0) {
          const n = Math.min(5 - this.rounds, this.reserve)
          this.rounds += n
          this.reserve -= n
          this.loading = 0
          this.bus.emit('handle', { what: 'load' })
        }
      } else if (this.rounds === 0 && this.reserve > 0 && !this.chambered) this.loading = 2.4
      if (I.hit.has('fire') && this.lower < 0.3 && !busy && !this.loading) {
        if (this.chambered && this.rounds > 0) {
          this.rounds--
          this.chambered = false
          this.bolt = 0
          this.release(1)
          this.recoil = 1
          const kick = 0.012 + 0.014 * this.rng.next()
          this.rise += kick
          this.pitch += kick
          this.yaw += (this.rng.next() - 0.5) * 0.008
          I.rumble(1, 160)
        } else this.bus.emit('handle', { what: 'dry' })
      }
    } else {
      this.scope = 0
      this.bolt = 0
      const pull = aim && this.arrows > 0 && this.cool <= 0
      this.draw = pull ? Math.min(1, this.draw + dt / 0.95) : Math.max(0, this.draw - dt / 0.35)
      this.drawT = this.draw > 0.95 ? this.drawT + dt : 0
      this.cool = Math.max(0, this.cool - dt)
      if (I.hit.has('fire') && this.draw > 0.55) {
        this.arrows--
        this.release(0.45 + 0.55 * this.draw)
        this.draw = 0
        this.cool = 1.25
        this.recoil = 0.25
        I.rumble(0.35, 90)
      }
    }
    if (I.hit.has('call') && this.callT <= 0 && this.aim < 0.3) {
      this.callT = 1.7
      this.bus.emit('call', { x: this.x, y: this.eyeY, z: this.z, kind: 'grunt', loud: 0.8, size: 0.95, who: 'player' })
    }
    this.callT = Math.max(0, this.callT - dt)
    if (I.hit.has('wind') && this.windT <= 0) this.windT = 2.2
    this.windT = Math.max(0, this.windT - dt)
  }
  loading = 0
  cool = 0
  private release(power: number) {
    const w = this.weapon
    const d = this.dir()
    const up = zeroAngle(w)
    const y = this.yaw + this.sway[0], p = this.pitch + this.sway[1] + up
    const loose = this.aim > 0.7 ? 0.00012 : 0.012
    const a = y + (this.rng.next() - 0.5) * loose, b = p + (this.rng.next() - 0.5) * loose
    const o: [number, number, number] = [this.x + d[0] * 0.35, this.eyeY - ARMS[w].sight + d[1] * 0.35, this.z + d[2] * 0.35]
    this.shotsFired++
    this.guns.fire(w, o, [Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)], power)
    this.onFire?.(w)
  }
  private pan(dt: number) {
    const t = (z: number) => (2 * Math.atan(Math.tan((this.baseFov * Math.PI) / 360) / z) * 180) / Math.PI
    const want = this.glass > 0.55 ? t(this.glassZoom) : this.scope > 0.3 ? t(this.zoom) : lerp(this.baseFov, this.weapon === 'bow' ? this.baseFov * 0.78 : this.baseFov * 0.86, this.aim) + 3 * smooth(3, 4.6, this.speed)
    this.fov = Math.abs(want - this.fov) > 25 ? want : damp(this.fov, want, 16, dt)
  }
}
