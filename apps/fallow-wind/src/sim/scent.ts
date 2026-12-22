import { Rng, clamp } from '../core/math.ts'
import type { Env } from '../core/env.ts'

interface Puff { x: number; z: number; r: number; q: number; t: number; j: number }
export class Scent {
  puffs: Puff[] = []
  acc = 0
  rng: Rng
  tmp = { x: 0, z: 0 }
  constructor(seed: number) {
    this.rng = new Rng(seed + 41)
  }
  update(dt: number, env: Env, src: { x: number; z: number; strength: number }) {
    this.acc += dt
    while (this.acc > 0.8) {
      this.acc -= 0.8
      this.puffs.push({ x: src.x, z: src.z, r: 1.2, q: src.strength, t: 0, j: this.rng.gauss() })
    }
    for (const p of this.puffs) {
      env.windAt(p.x, p.z, this.tmp)
      const v = Math.hypot(this.tmp.x, this.tmp.z) || 0.01
      const m = 0.16 * v * Math.sin(p.t * 0.23 + p.j * 5) + 0.05 * p.j * v
      p.x += (this.tmp.x * 0.82 - (this.tmp.z / v) * m) * dt
      p.z += (this.tmp.z * 0.82 + (this.tmp.x / v) * m) * dt
      p.r += (0.13 * v + 0.12) * dt
      p.q *= Math.exp(-dt * (0.0035 + 0.02 * env.weather.rain))
      p.t += dt
    }
    let n = 0
    for (const p of this.puffs) if (p.t < 210 && p.q > 0.03 && p.r < 70) this.puffs[n++] = p
    this.puffs.length = n
  }
  at(x: number, z: number) {
    let s = 0
    for (const p of this.puffs) {
      const d2 = (p.x - x) ** 2 + (p.z - z) ** 2, r2 = p.r * p.r
      if (d2 < r2 * 6) s += (p.q * Math.exp(-d2 / (1.1 * r2)) * 16) / (r2 + 14)
    }
    return clamp(s, 0, 2)
  }
}
