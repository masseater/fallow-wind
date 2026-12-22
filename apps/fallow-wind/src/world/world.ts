import { clamp, hash2, lerp } from '../core/math.ts'
import { DRY, FAR_CELL, FAR_HALF, FAR_RES, HALF, HRES, MCELL, MRES, TCELL, TCELLS, TREE_STRIDE, sampleCubic, type WorldData } from './worldgen.ts'

export type Ground = 'needle' | 'grass' | 'moss' | 'mud' | 'rock' | 'gravel' | 'water'
export const TRUNK = [0.2, 0.17, 0.14, 0.21, 0.18, 0.12, 0.1, 0.13, 0.07, 0.02, 0.15]
export const CROWN = [2.1, 1.8, 1.4, 2.2, 1.9, 2.2, 1.9, 2.1, 1.9, 0.6, 0.2]
export const THEIGHT = [21, 17, 12, 20, 16, 15, 12, 16, 4.5, 2, 9]

export class World {
  d: WorldData
  seed: number
  constructor(d: WorldData) {
    this.d = d
    this.seed = d.seed
  }
  heightAt(x: number, z: number) {
    if (Math.abs(x) > HALF - 5 || Math.abs(z) > HALF - 5) {
      const f = this.farAt(x, z)
      if (Math.abs(x) > HALF || Math.abs(z) > HALF) return f
    }
    return sampleCubic(this.d.height, HRES, (x + HALF) / 2, (z + HALF) / 2)
  }
  farAt(x: number, z: number) {
    const fx = clamp((x + FAR_HALF) / FAR_CELL, 0, FAR_RES - 1.01), fz = clamp((z + FAR_HALF) / FAR_CELL, 0, FAR_RES - 1.01)
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, g = this.d.far, o = j * FAR_RES + i
    return lerp(lerp(g[o]!, g[o + 1]!, u), lerp(g[o + FAR_RES]!, g[o + FAR_RES + 1]!, u), v)
  }
  normalAt(x: number, z: number, out: { x: number; y: number; z: number }, e = 0.6) {
    const gx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e)
    const gz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e)
    const l = 1 / Math.hypot(gx, 1, gz)
    out.x = -gx * l
    out.y = l
    out.z = -gz * l
    return out
  }
  slopeAt(x: number, z: number) {
    const e = 2
    return Math.hypot(this.heightAt(x + e, z) - this.heightAt(x - e, z), this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e)
  }
  idx(x: number, z: number) {
    return clamp(Math.round((z + HALF) / MCELL), 0, MRES - 1) * MRES + clamp(Math.round((x + HALF) / MCELL), 0, MRES - 1)
  }
  splat(x: number, z: number, c: 0 | 1 | 2 | 3) {
    const fx = clamp((x + HALF) / MCELL, 0, MRES - 1.01), fz = clamp((z + HALF) / MCELL, 0, MRES - 1.01)
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, g = this.d.splat, o = (j * MRES + i) * 4 + c, r = MRES * 4
    return lerp(lerp(g[o]!, g[o + 4]!, u), lerp(g[o + r]!, g[o + r + 4]!, u), v) / 255
  }
  canopy = (x: number, z: number) => this.splat(x, z, 0)
  waterLevel(x: number, z: number) {
    const fx = clamp((x + HALF) / MCELL, 0, MRES - 1.01), fz = clamp((z + HALF) / MCELL, 0, MRES - 1.01)
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, g = this.d.water, o = j * MRES + i
    let s = 0, w = 0
    const add = (k: number, a: number) => {
      const q = g[k]!
      if (q > DRY) {
        s += q * a
        w += a
      }
    }
    add(o, (1 - u) * (1 - v))
    add(o + 1, u * (1 - v))
    add(o + MRES, (1 - u) * v)
    add(o + MRES + 1, u * v)
    return w > 0.01 ? s / w : DRY
  }
  waterDepth(x: number, z: number) {
    const w = this.waterLevel(x, z)
    return w === DRY ? 0 : Math.max(0, w - this.heightAt(x, z))
  }
  groundAt(x: number, z: number): Ground {
    if (this.waterDepth(x, z) > 0.04) return 'water'
    const i = this.idx(x, z)
    const s = this.d.splat, forest = this.splat(x, z, 0), moist = s[i * 4 + 1]! / 255, rock = this.splat(x, z, 2), wet = this.splat(x, z, 3)
    const n = hash2(Math.floor(x / 1.5), Math.floor(z / 1.5), 5)
    if (rock > 0.45 + 0.2 * (n - 0.5)) return 'rock'
    if (this.d.detail[i * 4 + 1]! > 120) return wet > 0.35 ? 'mud' : 'gravel'
    if (wet > 0.4) return n < 0.55 ? 'mud' : 'moss'
    if (forest > 0.42) return moist > 0.5 && n < 0.45 ? 'moss' : 'needle'
    return 'grass'
  }
  forTrees(x: number, z: number, r: number, f: (i: number, x: number, z: number, scale: number, kind: number) => boolean | void) {
    const t = this.d.trees
    const x0 = clamp(Math.floor((x - r + HALF) / TCELL), 0, TCELLS - 1), x1 = clamp(Math.floor((x + r + HALF) / TCELL), 0, TCELLS - 1)
    const y0 = clamp(Math.floor((z - r + HALF) / TCELL), 0, TCELLS - 1), y1 = clamp(Math.floor((z + r + HALF) / TCELL), 0, TCELLS - 1)
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const c = cy * TCELLS + cx
        for (let i = t.cellStart[c]!; i < t.cellStart[c + 1]!; i++) {
          const o = i * TREE_STRIDE
          const tx = t.data[o]!, tz = t.data[o + 2]!
          if ((tx - x) ** 2 + (tz - z) ** 2 > r * r) continue
          if (f(i, tx, tz, t.data[o + 3]!, t.kind[i]!)) return
        }
      }
  }
  sight(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    const dx = bx - ax, dy = by - ay, dz = bz - az
    const L = Math.hypot(dx, dz)
    const steps = Math.ceil(L / 6)
    let block = 0
    for (let i = 1; i < steps; i++) {
      const t = i / steps
      const x = ax + dx * t, y = ay + dy * t, z = az + dz * t
      const h = this.heightAt(x, z)
      if (y < h) return 0
      const veg = y - h
      if (L * (1 - t) > 3 && L * t > 3) {
        const c = this.splat(x, z, 0)
        block += c * 0.055 * (L / steps) * (veg < 6 ? 1 : 0.7)
        const top = 0.62 + 1.05 * this.splat(x, z, 3) * (1 - c)
        if (veg < top) block += (1 - this.splat(x, z, 2)) * (0.05 + 0.03 * this.splat(x, z, 3)) * (L / steps) * (1 - veg / top)
      }
    }
    return Math.exp(-block)
  }
  trunkHit(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    const dx = bx - ax, dz = bz - az
    const L2 = dx * dx + dz * dz || 1e-9
    let best = -1
    this.forTrees((ax + bx) / 2, (az + bz) / 2, Math.sqrt(L2) / 2 + 1, (_, x, z, s, k) => {
      const t = ((x - ax) * dx + (z - az) * dz) / L2
      if (t < 0 || t > 1 || (best >= 0 && t > best)) return
      const y = ay + (by - ay) * t - this.heightAt(x, z)
      const H = THEIGHT[k]! * s
      if (y > H) return
      if (Math.hypot(ax + dx * t - x, az + dz * t - z) < TRUNK[k]! * s * (1 - (0.85 * y) / H)) best = t
    })
    return best
  }
}
