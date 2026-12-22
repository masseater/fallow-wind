import { Rng, clamp, lerp, smooth } from '../core/math.ts'

export const GT = 1024
export const LAYERS = ['needle', 'soil', 'moss', 'mud', 'rock', 'gravel'] as const

const lattice = (seed: number) => {
  const r = new Rng(seed)
  const g = new Float32Array(4096)
  for (let i = 0; i < 4096; i++) g[i] = r.next()
  return g
}
export const groundLayers = (seed: number): Float32Array[] => {
  const L = lattice(seed + 55)
  const vn = (x: number, y: number, p: number, s: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi
    const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v)
    const w = (i: number, j: number) => {
      const X = ((i % p) + p) % p, Y = ((j % p) + p) % p
      return L[(X * 157 + Y * 1131 + s * 977 + X * Y * 13) & 4095]!
    }
    return lerp(lerp(w(xi, yi), w(xi + 1, yi), a), lerp(w(xi, yi + 1), w(xi + 1, yi + 1), a), b)
  }
  const fbm = (u: number, v: number, f: number, o: number, s: number, g = 0.5) => {
    let a = 1, t = 0, n = 0
    for (let k = 0; k < o; k++) {
      t += a * vn(u * f, v * f, f, s + k)
      n += a
      a *= g
      f *= 2
    }
    return t / n
  }
  const cell = (u: number, v: number, f: number, s: number) => {
    const x = u * f, y = v * f, xi = Math.floor(x), yi = Math.floor(y)
    let d1 = 9, d2 = 9, id = 0
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const X = ((xi + i) % f + f) % f, Y = ((yi + j) % f + f) % f
        const h = (X * 311 + Y * 1777 + s * 71) & 4095
        const dx = xi + i + L[h]! - x, dy = yi + j + L[(h + 911) & 4095]! - y
        const d = dx * dx + dy * dy
        if (d < d1) {
          d2 = d1
          d1 = d
          id = h
        } else if (d < d2) d2 = d
      }
    return [Math.sqrt(d1), Math.sqrt(d2), L[(id + 333) & 4095]!] as const
  }
  type P = [number, number, number, number]
  const mk = (f: (u: number, v: number) => P) => {
    const o = new Float32Array(GT * GT * 4)
    for (let y = 0; y < GT; y++)
      for (let x = 0; x < GT; x++) {
        const p = f(x / GT, y / GT)
        const i = (y * GT + x) * 4
        o[i] = p[0]
        o[i + 1] = p[1]
        o[i + 2] = p[2]
        o[i + 3] = p[3]
      }
    return o
  }
  const c = (a: number[], b: number[], t: number, h: number): P => [lerp(a[0]!, b[0]!, t), lerp(a[1]!, b[1]!, t), lerp(a[2]!, b[2]!, t), h]
  const needle = mk((u, v) => {
    const a = fbm(u, v, 6, 5, 1), b = fbm(u, v, 48, 3, 9)
    return c([0.028, 0.019, 0.012], [0.085, 0.055, 0.032], clamp(a * 0.6 + b * 0.55 - 0.1), 0.25 + 0.35 * a + 0.1 * b)
  })
  const soil = mk((u, v) => {
    const a = fbm(u, v, 5, 5, 21), b = fbm(u, v, 40, 4, 30)
    return c([0.045, 0.032, 0.02], [0.11, 0.085, 0.048], clamp(a * 0.7 + b * 0.5 - 0.1), 0.2 + 0.4 * a + 0.16 * b)
  })
  const moss = mk((u, v) => {
    const [d1, , id] = cell(u + 0.02 * fbm(u, v, 12, 2, 4), v, 14, 3)
    const [e1] = cell(u, v, 88, 8)
    const m = smooth(0.8, 0.1, d1), a = fbm(u, v, 8, 4, 41), f = fbm(u, v, 128, 2, 44)
    const h = 0.18 + 0.5 * m * (0.7 + 0.3 * id) + 0.16 * smooth(0.6, 0, e1) + 0.1 * f
    const t = clamp(0.6 * h + 0.5 * a + 0.35 * f - 0.25)
    const p = c([0.018, 0.026, 0.006], [0.125, 0.15, 0.028], t, h)
    const y = smooth(0.62, 0.8, id) * 0.5
    return [p[0] * (1 + y * 0.7), p[1] * (1 + y * 0.3), p[2], h]
  })
  const mud = mk((u, v) => {
    const a = fbm(u, v, 5, 5, 61), b = fbm(u, v, 30, 4, 66)
    return c([0.022, 0.017, 0.011], [0.06, 0.047, 0.032], clamp(a * 0.9 + 0.3 * b - 0.2), 0.12 + 0.5 * smooth(0.35, 0.7, a) + 0.08 * b)
  })
  const rock = mk((u, v) => {
    const w = fbm(u, v, 4, 4, 81), w2 = fbm(u, v, 7, 4, 84)
    const rid = (f: number, o: number, q: number) => 1 - Math.abs(2 * fbm(u, v, f, o, q) - 1)
    const [d1, d2, id] = cell(u + 0.16 * w, v + 0.16 * w2, 3, 11)
    const split = smooth(0, 0.035, d2 - d1 + 0.05 * (w2 - 0.5))
    const flute = rid(5, 5, 101), fine = rid(19, 4, 107)
    const g = fbm(u, v, 72, 4, 90, 0.7), m = fbm(u, v, 9, 5, 95)
    const seam = smooth(0.965, 0.998, flute) * smooth(0.45, 0.6, w)
    const h = (0.86 + 0.14 * split) * (0.32 + 0.16 * id + 0.3 * m + 0.14 * fine) * (1 - 0.45 * seam) + 0.12 * g
    const p = c([0.07, 0.067, 0.062], [0.25, 0.242, 0.225], clamp(0.5 * m + 0.42 * g + 0.25 * h - 0.16), h)
    const li = smooth(0.58, 0.68, fbm(u, v, 11, 5, 120)) * smooth(0.35, 0.6, g + 0.15), l2 = smooth(0.64, 0.7, fbm(u, v, 17, 5, 131)) * smooth(0.4, 0.6, g + 0.1)
    const q: P = [lerp(p[0], 0.205, li * 0.55), lerp(p[1], 0.215, li * 0.55), lerp(p[2], 0.14, li * 0.55), h]
    return [lerp(q[0], 0.05, l2 * 0.6), lerp(q[1], 0.048, l2 * 0.6), lerp(q[2], 0.043, l2 * 0.6), h]
  })
  const gravel = mk((u, v) => {
    const [d1, , id] = cell(u, v, 22, 17), [e1, , ie] = cell(u, v, 60, 19)
    const a = smooth(0.62, 0.2, d1), b = smooth(0.62, 0.15, e1)
    const g = fbm(u, v, 80, 3, 77)
    const big = id > 0.45 ? a : 0
    const h = 0.12 + Math.max(big * (0.45 + 0.4 * id), b * (0.2 + 0.18 * ie)) + 0.05 * g
    const k = big > 0.12 ? id : ie
    const t = clamp(0.25 + 0.8 * (k - 0.35) + 0.25 * g) * (0.35 + 0.65 * Math.max(big, b * 0.8))
    return c([0.035, 0.031, 0.027], [0.29, 0.27, 0.24], t, h)
  })
  return [needle, soil, moss, mud, rock, gravel]
}
