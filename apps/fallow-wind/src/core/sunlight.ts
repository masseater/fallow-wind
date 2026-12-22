import { clamp, lerp, smooth } from './math.ts'

export type RGB = [number, number, number]
const RG = 6360, RT = 6460
const RAY: RGB = [5.802e-3, 13.558e-3, 33.1e-3]
const OZO: RGB = [0.65e-3, 1.881e-3, 0.085e-3]
const HR = 8, HM = 1.2

export const SKY_W = 64
export const SKY_H = 32
const TW = 64, TH = 24

export const sunDirection = (time: number, out: { x: number; y: number; z: number }) => {
  const lat = 0.99, dec = -0.02
  const H = ((time - 12.6) / 24) * Math.PI * 2
  const y = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H)
  out.x = -Math.cos(dec) * Math.sin(H)
  out.z = Math.sin(lat) * Math.cos(dec) * Math.cos(H) - Math.cos(lat) * Math.sin(dec)
  out.y = y
  return out
}
export const moonDirection = (time: number, day: number, out: { x: number; y: number; z: number }) => {
  sunDirection((time + 12.7 + ((day * 0.8) % 4)) % 24, out)
  return out
}

export class Atmosphere {
  haze = 1
  trans = new Float32Array(TW * TH * 3)
  sky = new Float32Array(SKY_W * SKY_H * 4)
  sun = { x: 0, y: 1, z: 0 }
  moon = { x: 0, y: -1, z: 0 }
  light = { x: 0, y: 1, z: 0 }
  lightColor: RGB = [1, 1, 1]
  ambient: RGB = [0.1, 0.1, 0.1]
  horizon: RGB = [0, 0, 0]
  glow: RGB = [0, 0, 0]
  sunRaw: RGB = [0, 0, 0]
  exposure = 1
  night = 0
  private row = 0
  private mieB = 4e-3
  constructor() {
    this.setHaze(1)
  }
  setHaze(h: number) {
    if (Math.abs(h - this.haze) < 0.03 && this.trans[2]) return
    this.haze = h
    this.mieB = 4.2e-3 * h
    for (let j = 0; j < TH; j++)
      for (let i = 0; i < TW; i++) {
        const r = RG + ((j / (TH - 1)) ** 2) * (RT - RG) * 0.999 + 0.01
        const mu = (i / (TW - 1)) * 1.3 - 0.3
        const t = this.transmit(r, mu)
        this.trans.set(t, (j * TW + i) * 3)
      }
  }
  private transmit(r: number, mu: number): RGB {
    const disc = r * r * (mu * mu - 1) + RG * RG
    if (mu < 0 && disc >= 0) return [0, 0, 0]
    const L = -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + RT * RT))
    let dr = 0, dm = 0, dz = 0
    const N = 32
    for (let k = 0; k < N; k++) {
      const s = ((k + 0.5) / N) ** 2 * L, ds = ((k + 1) ** 2 - k ** 2) / (N * N) * L
      const h = Math.max(0, Math.sqrt(r * r + s * s + 2 * r * s * mu) - RG)
      dr += Math.exp(-h / HR) * ds
      dm += Math.exp(-h / HM) * ds
      dz += Math.max(0, 1 - Math.abs(h - 25) / 15) * ds
    }
    const o: RGB = [0, 0, 0]
    for (let c = 0; c < 3; c++) o[c] = Math.exp(-(RAY[c]! * dr + this.mieB * 1.11 * dm + OZO[c]! * dz))
    return o
  }
  T(r: number, mu: number, out: RGB) {
    const v = Math.sqrt(clamp((r - RG) / ((RT - RG) * 0.999))) * (TH - 1), u = clamp((mu + 0.3) / 1.3) * (TW - 1)
    const i = Math.min(TW - 2, u | 0), j = Math.min(TH - 2, v | 0), a = u - i, b = v - j, o = (j * TW + i) * 3, t = this.trans
    for (let c = 0; c < 3; c++) out[c] = lerp(lerp(t[o + c]!, t[o + 3 + c]!, a), lerp(t[o + TW * 3 + c]!, t[o + TW * 3 + 3 + c]!, a), b)
    return out
  }
  private t0: RGB = [0, 0, 0]
  private scatter(dx: number, dy: number, dz: number, L: { x: number; y: number; z: number }, E: number, out: RGB) {
    const r0 = RG + 0.2
    const N = 18
    const len = -r0 * dy + Math.sqrt(Math.max(0, r0 * r0 * (dy * dy - 1) + RT * RT))
    const cos = dx * L.x + dy * L.y + dz * L.z
    const pr = 0.0597 * (1 + cos * cos)
    const g = 0.76
    const pm = (0.1194 * (1 - g * g) * (1 + cos * cos)) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * cos, 1.5))
    let or = 0, om = 0, oo = 0
    for (let k = 0; k < N; k++) {
      const s = ((k + 0.5) / N) ** 2 * len, ds = ((k + 1) ** 2 - k ** 2) / (N * N) * len
      const r = Math.sqrt(r0 * r0 + s * s + 2 * r0 * s * dy)
      const h = Math.max(0, r - RG)
      const er = Math.exp(-h / HR), em = Math.exp(-h / HM)
      or += er * ds * 0.5
      om += em * ds * 0.5
      oo += Math.max(0, 1 - Math.abs(h - 25) / 15) * ds * 0.5
      const mu = (r0 * L.y + s * cos) / r
      this.T(r, mu, this.t0)
      const ms = smooth(-0.22, 0.35, mu)
      for (let c = 0; c < 3; c++) {
        const view = Math.exp(-(RAY[c]! * or + this.mieB * 1.11 * om + OZO[c]! * oo))
        const br = RAY[c]! * er, bm = this.mieB * em
        const multi = (br + bm) * 0.0796 * ms * (0.24 + 0.1 * c) * (0.4 + 0.6 * this.t0[c]!)
        out[c] = out[c]! + E * view * ds * (this.t0[c]! * (br * pr + bm * pm) + multi)
      }
      or += er * ds * 0.5
      om += em * ds * 0.5
      oo += Math.max(0, 1 - Math.abs(h - 25) / 15) * ds * 0.5
    }
  }
  static EL(j: number) {
    const v = j / (SKY_H - 1)
    return v * v * (Math.PI / 2)
  }
  private rows(n: number) {
    const o: RGB = [0, 0, 0]
    for (let q = 0; q < n; q++) {
      const j = this.row
      this.row = (this.row + 1) % SKY_H
      const el = Atmosphere.EL(j), sy = Math.sin(el), cy = Math.cos(el)
      for (let i = 0; i < SKY_W; i++) {
        const az = (i / SKY_W) * Math.PI * 2
        o[0] = o[1] = o[2] = 0
        const dx = cy * Math.sin(az), dz = -cy * Math.cos(az)
        if (this.sun.y > -0.32) this.scatter(dx, sy, dz, this.sun, 20, o)
        if (this.moon.y > -0.1 && this.sun.y < 0.05) this.scatter(dx, sy, dz, this.moon, 0.05, o)
        const k = (j * SKY_W + i) * 4
        this.sky[k] = o[0] + 0.0011
        this.sky[k + 1] = o[1] + 0.0017
        this.sky[k + 2] = o[2] + 0.0033
        this.sky[k + 3] = 1
      }
    }
  }
  update(time: number, day: number, cloud: number, fog: number, canopy: number, rows: number) {
    sunDirection(time, this.sun)
    moonDirection(time, day, this.moon)
    this.setHaze(1 + 1.2 * fog + 0.5 * cloud)
    this.rows(rows)
    const day01 = smooth(-0.07, 0.03, this.sun.y)
    this.night = 1 - smooth(-0.2, 0.02, this.sun.y)
    const sunUp = this.sun.y > -0.035
    const L = sunUp ? this.sun : this.moon
    const l = Math.max(0.035, L.y), n = 1 / Math.hypot(L.x, l, L.z)
    this.light.x = L.x * n
    this.light.y = l * n
    this.light.z = L.z * n
    const c: RGB = [0, 0, 0]
    this.T(RG + 0.3, this.sun.y, c)
    const direct = 1 - 0.965 * smooth(0.45, 0.92, cloud)
    const f = smooth(-0.035, 0.015, this.sun.y)
    this.sunRaw = [c[0] * 20 * day01, c[1] * 20 * day01, c[2] * 20 * day01]
    if (sunUp) this.lightColor = [c[0] * 20 * f * direct, c[1] * 20 * f * direct, c[2] * 20 * f * direct]
    else {
      const m = 0.12 * smooth(0, 0.2, this.moon.y) * smooth(-0.035, -0.16, this.sun.y) * direct
      this.lightColor = [m * 0.72, m * 0.86, m]
    }
    const a: RGB = [0, 0, 0], hz: RGB = [0, 0, 0]
    let wa = 0
    for (let j = 0; j < SKY_H; j++) {
      const el = Atmosphere.EL(j), del = Atmosphere.EL(Math.min(SKY_H - 1, j + 0.5)) - Atmosphere.EL(Math.max(0, j - 0.5))
      const w = Math.sin(el) * Math.cos(el) * del
      wa += w * SKY_W
      for (let i = 0; i < SKY_W; i++) {
        const k = (j * SKY_W + i) * 4
        for (let q = 0; q < 3; q++) {
          a[q] = a[q]! + this.sky[k + q]! * w
          if (j === 5) hz[q] = hz[q]! + this.sky[k + q]! / SKY_W
        }
      }
    }
    const oc = smooth(0.35, 1, cloud)
    const lumSun = (this.sunRaw[0] + this.sunRaw[1] + this.sunRaw[2]) / 3
    const grey = lumSun * Math.max(0.02, this.sun.y) * 0.105
    for (let q = 0; q < 3; q++) {
      const clear = (a[q]! / wa) * Math.PI * 1.12 + this.lightColor[q]! * Math.max(0.05, this.light.y) * 0.05
      const lumA = (0.3 * a[0] + 0.59 * a[1] + 0.11 * a[2]) / wa * Math.PI
      this.ambient[q] = lerp(clear, (lumA * 0.62 + grey * 1.5) * [0.94, 1, 1.08][q]!, oc)
      this.horizon[q] = lerp(hz[q]!, this.ambient[q]! / Math.PI * 1.05, oc)
      this.glow[q] = this.lightColor[q]! * 0.055 * (1 - 0.8 * oc)
    }
    const lum = (v: RGB) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]
    const shade = 1 - 0.62 * canopy
    const E = lum(this.lightColor) * Math.max(0.05, this.light.y) * (1 - 0.72 * canopy) + lum(this.ambient) * shade
    const seen = (E * 0.17) / Math.PI * 0.75 + lum(this.horizon) * 0.25 * (1 - 0.7 * canopy)
    this.exposure = 0.34 / Math.pow(seen + 0.0009, 0.83) * Math.pow(0.18, 1 - 0.83)
  }
}
