export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const damp = (a: number, b: number, rate: number, dt: number) => lerp(a, b, 1 - Math.exp(-rate * dt))
export const wrapAngle = (a: number) => {
  a = (a + Math.PI) % (Math.PI * 2)
  return a < 0 ? a + Math.PI : a - Math.PI
}
export const hash2 = (x: number, y: number, s = 0) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h = Math.imul(h ^ (h >>> 16), 2246822519)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

export class Rng {
  s: number
  constructor(seed: number) {
    this.s = seed >>> 0 || 1
  }
  next = () => {
    this.s = (this.s + 0x6d2b79f5) >>> 0
    let t = this.s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  range = (a: number, b: number) => a + (b - a) * this.next()
  int = (a: number, b: number) => Math.floor(this.range(a, b + 1))
  gauss = () => Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(2 * Math.PI * this.next())
  pick = <T>(a: readonly T[]) => a[Math.floor(this.next() * a.length)]!
}

export class Noise {
  p = new Uint8Array(512)
  constructor(seed: number) {
    const r = new Rng(seed)
    const a = Array.from({ length: 256 }, (_, i) => i)
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r.next() * (i + 1))
      ;[a[i], a[j]] = [a[j]!, a[i]!]
    }
    for (let i = 0; i < 512; i++) this.p[i] = a[i & 255]!
  }
  get(x: number, y: number) {
    const p = this.p
    const xi = Math.floor(x), yi = Math.floor(y)
    const xf = x - xi, yf = y - yi
    const X = xi & 255, Y = yi & 255
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10)
    const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10)
    const A = p[X]! + Y, B = p[X + 1]! + Y
    const g = (h: number, a: number, b: number) => {
      switch (h & 7) {
        case 0: return a + b
        case 1: return a - b
        case 2: return -a + b
        case 3: return -a - b
        case 4: return a * 1.414
        case 5: return -a * 1.414
        case 6: return b * 1.414
        default: return -b * 1.414
      }
    }
    const n00 = g(p[A]!, xf, yf), n10 = g(p[B]!, xf - 1, yf)
    const n01 = g(p[A + 1]!, xf, yf - 1), n11 = g(p[B + 1]!, xf - 1, yf - 1)
    const a = n00 + (n10 - n00) * u, b = n01 + (n11 - n01) * u
    return a + (b - a) * v
  }
  fbm(x: number, y: number, oct: number, gain = 0.5, lac = 2.03) {
    let s = 0, a = 1, n = 0
    for (let i = 0; i < oct; i++) {
      s += a * this.get(x, y)
      n += a
      a *= gain
      x = x * lac + 17.3
      y = y * lac - 9.1
    }
    return s / n
  }
  ridged(x: number, y: number, oct: number, gain = 0.5) {
    let s = 0, a = 1, n = 0, w = 1
    for (let i = 0; i < oct; i++) {
      let r = 1 - Math.abs(this.get(x, y)) * 1.4
      r = r * r * w
      w = clamp(r * 1.6)
      s += a * r
      n += a
      a *= gain
      x = x * 2.07 + 31.7
      y = y * 2.07 - 12.9
    }
    return s / n
  }
}
