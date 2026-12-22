import { clamp, lerp, smooth } from '../core/math.ts'
import { cone, nets, smin, type Sdf, type Vec } from '../core/nets.ts'

type Stroke = { p: Vec[]; r: number[]; k: number }
const chain = (s: Stroke[]): Sdf => (x, y, z) => {
  let d = 1
  for (const q of s) for (let i = 0; i + 1 < q.p.length; i++) d = smin(d, cone([x, y, z], q.p[i]!, q.p[i + 1]!, q.r[i]!, q.r[i + 1]!), q.k)
  return d
}
const bounds = (s: Stroke[], m = 0.012) => {
  const b = [9, -9, 9, -9, 9, -9]
  for (const q of s) q.p.forEach((p, i) => {
    for (let a = 0; a < 3; a++) {
      b[a * 2] = Math.min(b[a * 2]!, p[a]! - q.r[i]! - m)
      b[a * 2 + 1] = Math.max(b[a * 2 + 1]!, p[a]! + q.r[i]! + m)
    }
  })
  return b
}
export interface Solid { pos: Float32Array; nor: Float32Array; idx: Uint32Array; mark: Float32Array }
const solid = (f: Sdf, b: number[], h: number, wide = 0.01, tag?: (x: number, y: number, z: number) => [number, number]): Solid => {
  const m = nets(f, b, h)
  const n = m.pos.length / 3, mark = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    const [x, y, z, u, v, w] = [m.pos[i * 3]!, m.pos[i * 3 + 1]!, m.pos[i * 3 + 2]!, m.nor[i * 3]!, m.nor[i * 3 + 1]!, m.nor[i * 3 + 2]!]
    let o = 0
    for (const r of [wide * 0.4, wide, wide * 2.4]) o += clamp(f(x + u * r, y + v * r, z + w * r) / r) / 3
    const t = tag?.(x, y, z) ?? [0, 1]
    mark.set([o, t[0], t[1], 0], i * 4)
  }
  return { pos: new Float32Array(m.pos), nor: new Float32Array(m.nor), idx: new Uint32Array(m.idx), mark }
}
const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number, r: number) => {
  const a = Math.abs(x) - hx + r, b = Math.abs(y) - hy + r, c = Math.abs(z) - hz + r
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(0, Math.max(a, b, c)) - r
}

const seams = (s: Stroke[]) => (x: number, y: number, z: number): [number, number] => {
  let a = 9, b = 9, along = 0
  for (const q of s) {
    let d = 9, at = 0, run = 0
    for (let i = 0; i + 1 < q.p.length; i++) {
      const p = q.p[i]!, n = q.p[i + 1]!
      const v = [n[0] - p[0], n[1] - p[1], n[2] - p[2]] as const
      const L = Math.hypot(...v)
      const t = clamp(((x - p[0]) * v[0] + (y - p[1]) * v[1] + (z - p[2]) * v[2]) / (L * L))
      const e = Math.hypot(x - p[0] - v[0] * t, y - p[1] - v[1] * t, z - p[2] - v[2] * t) - lerp(q.r[i]!, q.r[i + 1]!, t)
      if (e < d) {
        d = e
        at = run + t * L
      }
      run += L
    }
    if (d < a) {
      b = a
      a = d
      along = at / run
    } else b = Math.min(b, d)
  }
  return [along, (b - a) * 100]
}

export const buildArms = () => {
  const stock: Sdf = (x, y, z) => {
    const fore = (() => {
      const t = clamp((z + 0.44) / 0.42)
      const w = lerp(0.0165, 0.0215, t), h = lerp(0.015, 0.021, t)
      return box(x, y + 0.021, z + 0.215, w, h, 0.225, 0.0135)
    })()
    const c = cone([x * 1.12, y, z], [0, -0.026, 0.02], [0, -0.05, 0.13], 0.0215, 0.0195)
    const w2 = cone([x * 1.1, y, z], [0, -0.05, 0.13], [0, -0.058, 0.2], 0.0195, 0.0235)
    const tz = clamp((z - 0.17) / 0.24)
    const top = lerp(-0.026, -0.03, tz), bot = lerp(-0.082, -0.152, tz)
    const butt = box(x, y - (top + bot) / 2, z - 0.3, lerp(0.016, 0.0195, tz), (top - bot) / 2, 0.125, 0.014)
    const comb = box(x, y + 0.034, z - 0.29, 0.0145, 0.017, 0.085, 0.012)
    let d = smin(smin(smin(fore, c, 0.03), w2, 0.02), butt, 0.05)
    d = smin(d, comb, 0.02)
    const ch = Math.hypot(x, y) - 0.0142
    if (z < 0.11) d = Math.max(d, -ch)
    const ck = (z > 0.055 && z < 0.135) || (z > -0.36 && z < -0.2) ? 0.0005 * (Math.max(0, Math.sin((z + y) * 1300)) * Math.max(0, Math.sin((z - y) * 1300))) * (Math.abs(x) > 0.012 ? 1 : 0) : 0
    return d + ck
  }
  const f = (a: Vec, b: Vec, c: Vec, d: Vec | null, r: number): Stroke => {
    const p = [a, b, c, ...(d ? [d] : [])], q: Vec[] = [], w: number[] = []
    p.forEach((v, i) => {
      q.push(v)
      w.push(r * (1.06 - 0.055 * i))
      const n = p[i + 1]
      if (n) {
        q.push([lerp(v[0], n[0], 0.5), lerp(v[1], n[1], 0.5), lerp(v[2], n[2], 0.5)])
        w.push(r * (0.9 - 0.05 * i))
      }
    })
    return { p: q, r: w, k: 0.0035 }
  }
  const right: Stroke[] = [
    { p: [[0.036, -0.028, 0.142], [0.034, -0.076, 0.112]], r: [0.021, 0.02], k: 0.02 },
    { p: [[0.03, -0.05, 0.152], [0.032, -0.056, 0.1]], r: [0.026, 0.021], k: 0.02 },
    f([0.034, -0.038, 0.095], [0.032, -0.034, 0.052], [0.015, -0.04, 0.03], null, 0.0098),
    f([0.036, -0.054, 0.093], [0.028, -0.083, 0.074], [-0.012, -0.083, 0.073], [-0.026, -0.058, 0.084], 0.0102),
    f([0.036, -0.066, 0.108], [0.026, -0.093, 0.092], [-0.012, -0.092, 0.09], [-0.026, -0.068, 0.1], 0.0099),
    f([0.036, -0.077, 0.124], [0.025, -0.1, 0.111], [-0.01, -0.099, 0.108], [-0.023, -0.078, 0.117], 0.0088),
    f([0.03, -0.022, 0.14], [0.012, 0.001, 0.12], [-0.02, -0.012, 0.1], null, 0.0112),
    { p: [[0.034, -0.054, 0.155], [0.052, -0.098, 0.225]], r: [0.026, 0.027], k: 0.03 },
  ]
  const left: Stroke[] = [
    { p: [[-0.006, -0.066, -0.232], [-0.004, -0.064, -0.3]], r: [0.0215, 0.019], k: 0.02 },
    { p: [[-0.016, -0.068, -0.24], [-0.012, -0.065, -0.285]], r: [0.022, 0.02], k: 0.02 },
    ...[0, 1, 2, 3].map((i) => f([0.006, -0.064, -0.234 - i * 0.0215], [0.032, -0.055, -0.236 - i * 0.0222], [0.0345, -0.027, -0.238 - i * 0.022], [0.026, -0.011, -0.239 - i * 0.0215], [0.0092, 0.0102, 0.0101, 0.0095][i]!)),
    f([-0.022, -0.062, -0.238], [-0.0355, -0.036, -0.262], [-0.0285, -0.012, -0.286], null, 0.0112),
    { p: [[-0.014, -0.074, -0.238], [-0.036, -0.112, -0.165]], r: [0.0245, 0.027], k: 0.03 },
  ]
  const grip: Stroke[] = [
    { p: [[-0.01, 0.028, 0.03], [-0.008, -0.036, 0.026]], r: [0.02, 0.019], k: 0.02 },
    { p: [[-0.004, 0.02, 0.038], [-0.006, -0.03, 0.036]], r: [0.02, 0.02], k: 0.02 },
    ...[0, 1, 2, 3].map((i) => f([-0.022, 0.024 - i * 0.0205, 0.016], [-0.026, 0.022 - i * 0.021, -0.018], [0.004, 0.018 - i * 0.021, -0.03], [0.022, 0.018 - i * 0.02, -0.01], [0.0092, 0.0101, 0.0101, 0.0088][i]!)),
    f([0.006, 0.032, 0.032], [0.02, 0.03, 0.004], [0.012, 0.024, -0.022], null, 0.0112),
    { p: [[-0.008, -0.006, 0.045], [-0.03, -0.028, 0.11]], r: [0.0245, 0.027], k: 0.03 },
  ]
  const pull: Stroke[] = [
    { p: [[0.03, -0.004, 0.042], [0.028, -0.052, 0.046]], r: [0.02, 0.019], k: 0.02 },
    ...[0, 1, 2].map((i) => f([0.026, 0.006 - i * 0.0215, 0.028], [0.012, 0.007 - i * 0.021, -0.004], [-0.007, 0.006 - i * 0.0205, 0.002], [-0.004, 0.004 - i * 0.02, 0.018], 0.0099)),
    f([0.026, -0.058, 0.032], [0.014, -0.064, 0.012], [0.004, -0.06, 0.022], null, 0.0088),
    f([0.03, 0.006, 0.05], [0.018, -0.02, 0.022], [0.012, -0.044, 0.014], null, 0.0108),
    { p: [[0.032, -0.026, 0.055], [0.062, -0.04, 0.125]], r: [0.025, 0.027], k: 0.03 },
  ]
  const sleeve = (a: Vec, b: Vec): { f: Sdf; b: number[] } => ({
    f: (x, y, z) => {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      const l2 = d[0]! ** 2 + d[1]! ** 2 + d[2]! ** 2
      const t = ((x - a[0]) * d[0]! + (y - a[1]) * d[1]! + (z - a[2]) * d[2]!) / l2
      const L = Math.sqrt(l2)
      const u = t * L
      const fold = (q: number, s: number) => Math.pow(0.5 + 0.5 * Math.cos(2 * (u * q + s + 1.4 * Math.sin(x * 31 + y * 17 + s) + 0.9 * Math.sin(y * 43 - x * 19 + s * 2))), 2.4)
      const wr = (0.0062 * fold(17, 0.4) + 0.0036 * fold(37, 2.1)) * smooth(0.08, 0.28, t) + 0.003 * Math.sin(u * 13 + x * 25)
      const cuff = 0.004 * smooth(0.13, 0.1, t)
      return (cone([x, y, z], a, b, 0.0385, 0.058) - wr - cuff) * 0.85
    },
    b: [Math.min(a[0], b[0]) - 0.075, Math.max(a[0], b[0]) + 0.075, Math.min(a[1], b[1]) - 0.075, Math.max(a[1], b[1]) + 0.075, Math.min(a[2], b[2]) - 0.075, Math.max(a[2], b[2]) + 0.075],
  })
  const cloth = (a: Vec, b: Vec) => {
    const s = sleeve(a, b)
    return solid(s.f, s.b, 0.0038, 0.02)
  }
  const glove = (s: Stroke[]) => solid(chain(s), bounds(s), 0.0019, 0.008, seams(s))
  return {
    stock: solid(stock, [-0.03, 0.03, -0.17, 0.01, -0.46, 0.44], 0.0026),
    right: glove(right),
    left: glove(left),
    grip: glove(grip),
    pull: glove(pull),
    sR: cloth([0.056, -0.108, 0.24], [0.17, -0.31, 0.62]),
    sL: cloth([-0.042, -0.122, -0.145], [-0.2, -0.37, 0.24]),
    sG: cloth([-0.036, -0.034, 0.13], [-0.19, -0.2, 0.62]),
    sP: cloth([0.068, -0.043, 0.14], [0.33, -0.13, 0.42]),
  }
}
export type ArmsData = ReturnType<typeof buildArms>
