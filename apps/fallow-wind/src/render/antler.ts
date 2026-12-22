import { Rng, clamp, lerp } from '../core/math.ts'
import { cone as coneD, nets, smin } from '../core/nets.ts'
import { SPECIES, type Indiv } from '../sim/species.ts'
import type { Flesh } from '../sim/flesh.ts'

type V = [number, number, number]
interface Cone { a: V; b: V; ra: number; rb: number; k: number }
const mad = (a: V, b: V, t: number): V => [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t]
const nrm = (a: V): V => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

const deer = (i: Indiv, side: number): Cone[] => {
  const an = i.antler!
  const r = new Rng(an.seed + (side > 0 ? 1 : 2))
  const o: Cone[] = []
  const L = an.length, S = an.spread
  const p: V[] = []
  const base: V = [0.031, 1.232, -0.712]
  const N = 9
  for (let k = 0; k <= N; k++) {
    const t = k / N
    p.push([base[0] + S * 0.3 * Math.pow(Math.sin(Math.PI * Math.min(0.86, t * 0.83 + 0.03)), 1.1) * (0.35 + 0.65 * t) * 1.4, base[1] + L * (0.46 * Math.pow(t, 0.72) - 0.16 * t * t + 0.17 * Math.pow(t, 4)), base[2] + L * (0.36 * Math.sin(Math.PI * Math.min(1, t * 1.1)) * (1 - t) - 0.47 * t * t)])
  }
  const thick = 0.0145 + 0.009 * clamp(L)
  for (let k = 0; k < N; k++) o.push({ a: p[k]!, b: p[k + 1]!, ra: thick * lerp(1.15, 0.3, k / N), rb: thick * lerp(1.15, 0.3, (k + 1) / N), k: 0.012 })
  o.push({ a: mad(base, [0, 1, 0], -0.03), b: base, ra: 0.018, rb: 0.017, k: 0.012 }, { a: base, b: mad(base, [0.002, 0.012, 0], 1), ra: 0.0235, rb: 0.02, k: 0.006 })
  const n = an.points / 2 - 1
  if (n === 1) o.push({ a: p[4]!, b: mad(p[4]!, nrm([0.1, 1, 0.35]), L * r.range(0.26, 0.36)), ra: thick * 0.7, rb: 0.0028, k: 0.016 })
  else if (n > 1) o.push({ a: p[1]!, b: mad(p[1]!, nrm([0.15, 0.8, -0.35]), L * r.range(0.1, 0.17)), ra: thick * 0.7, rb: 0.0032, k: 0.014 })
  for (let q = 1; q < n; q++) {
    const t = 0.3 + (0.5 * (q - 1)) / Math.max(1, n - 1)
    const k = t * N, i0 = Math.floor(k), f = k - i0
    const at: V = [lerp(p[i0]![0], p[i0 + 1]![0], f), lerp(p[i0]![1], p[i0 + 1]![1], f), lerp(p[i0]![2], p[i0 + 1]![2], f)]
    const h = L * (0.36 - 0.06 * (q - 1)) * r.range(0.82, 1.12)
    const m = mad(at, nrm([0.12 + r.range(-0.12, 0.12), 1, 0.3 + r.range(-0.16, 0.16)]), h * 0.55)
    o.push({ a: at, b: m, ra: thick * 0.72, rb: thick * 0.5, k: 0.014 }, { a: m, b: mad(m, nrm([-0.22, 1, -0.22 + r.range(-0.12, 0.12)]), h * 0.45), ra: thick * 0.5, rb: 0.0028, k: 0.008 })
  }
  return o
}
const moose = (i: Indiv, side: number): Cone[] => {
  const an = i.antler!
  const r = new Rng(an.seed + (side > 0 ? 1 : 2))
  const o: Cone[] = []
  const L = an.length * 1.05
  const base: V = [0.075, 1.99, -1.245]
  const b1 = mad(base, nrm([1, 0.12, -0.05]), 0.16), root = mad(b1, nrm([1, 0.2, 0.02]), 0.13 + 0.07 * L)
  o.push({ a: mad(base, [-1, -0.2, 0], 0.04), b: b1, ra: 0.036, rb: 0.031, k: 0.03 }, { a: b1, b: root, ra: 0.031, rb: 0.028, k: 0.03 })
  const n = Math.max(3, Math.round(an.points / 2))
  const fwd = Math.max(1, Math.round(n * 0.28))
  for (let q = 0; q < fwd; q++) {
    const d = nrm([0.55 - q * 0.25, 0.32 + q * 0.14, -1])
    const m = mad(root, d, 0.12 * L)
    o.push({ a: root, b: m, ra: 0.026, rb: 0.018, k: 0.05 }, { a: m, b: mad(m, nrm([d[0] - 0.15, d[1] + 0.45, d[2]]), L * r.range(0.16, 0.24)), ra: 0.018, rb: 0.005, k: 0.02 })
  }
  const K = n - fwd + 4
  for (let q = 0; q < K; q++) {
    const t = q / (K - 1)
    const a = lerp(-0.62, 1.5, t)
    const reach = L * (0.5 + 0.26 * Math.sin(Math.PI * (0.25 + 0.62 * t)))
    const d = nrm([Math.cos(a * 0.75) * 0.82, 0.42 + 0.22 * Math.sin(a), Math.sin(a)])
    const mid = mad(root, d, reach * 0.58)
    const e = mad(mid, nrm([d[0] * 0.8, d[1] + 0.42, d[2]]), reach * 0.3)
    o.push({ a: root, b: mid, ra: 0.024, rb: 0.021, k: 0.1 }, { a: mid, b: e, ra: 0.021, rb: 0.015, k: 0.1 })
    if (q % 2 === 0 || r.next() < 0.6) {
      const g = nrm([d[0] * 0.7, d[1] + 0.8, d[2] * 0.95]), h = L * r.range(0.12, 0.24), m = mad(e, g, h * 0.45)
      o.push({ a: mad(mid, d, reach * 0.16), b: m, ra: 0.021, rb: 0.0115, k: 0.06 }, { a: m, b: mad(m, nrm([g[0] * 0.8, g[1] + 0.35, g[2]]), h * 0.7), ra: 0.0125, rb: 0.0012, k: 0.02 })
    }
  }
  return o
}

export const buildAntlers = (i: Indiv): Flesh => {
  const h = i.species === 0 ? 0.0085 : 0.0135
  const pos: number[] = [], nor: number[] = [], col: number[] = [], comb: number[] = [], idx: number[] = []
  for (const s of [1, -1]) {
    const c = i.species === 0 ? deer(i, s) : moose(i, s)
    const bb = [9, -9, 9, -9, 9, -9]
    for (const q of c) for (const p of [q.a, q.b]) for (let a = 0; a < 3; a++) {
      bb[a * 2] = Math.min(bb[a * 2]!, p[a]! - 0.05)
      bb[a * 2 + 1] = Math.max(bb[a * 2 + 1]!, p[a]! + 0.05)
    }
    const m = nets((x, y, z) => c.reduce((d, q) => smin(d, coneD([x, y, z], q.a, q.b, q.ra, q.rb), q.k), 1), bb, h)
    const o = pos.length / 3
    for (let k = 0; k < m.pos.length; k += 3) {
      const tip = Math.pow(clamp((m.pos[k + 1]! - bb[2]!) / (bb[3]! - bb[2]!)), 1.4)
      pos.push(m.pos[k]! * s, m.pos[k + 1]!, m.pos[k + 2]!)
      nor.push(m.nor[k]! * s, m.nor[k + 1]!, m.nor[k + 2]!)
      col.push(lerp(0.11, 0.36, tip), lerp(0.064, 0.265, tip), lerp(0.034, 0.165, tip), 4)
      comb.push(0, 1, 0, 0)
    }
    for (let k = 0; k < m.idx.length; k += 3) idx.push(o + m.idx[k]!, o + m.idx[k + (s > 0 ? 1 : 2)]!, o + m.idx[k + (s > 0 ? 2 : 1)]!)
  }
  const n = pos.length / 3
  const si = new Uint8Array(n * 4), sw = new Float32Array(n * 4)
  for (let k = 0; k < n; k++) {
    si[k * 4] = 6
    sw[k * 4] = 1
  }
  return { position: new Float32Array(pos), normal: new Float32Array(nor), color: new Float32Array(col), comb: new Float32Array(comb), skinIndex: si, skinWeight: sw, index: new Uint32Array(idx) }
}

export const extras = (sid: number, male: boolean, detail: number): Flesh => {
  const j = SPECIES[sid]!.j
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [], si: number[] = []
  const eye: [V, number] = sid === 0 ? [[0.0455, 1.178, -0.7755], 0.0158] : sid === 1 ? [[0.0855, 1.885, -1.352], 0.0215] : sid === 2 ? [[0.0665, 0.635, -0.7545], 0.0135] : sid === 3 ? [[0.0372, 0.8085, -0.7025], 0.0142] : [[0.0215, 0.306, -0.2075], 0.0074]
  const N = detail === 0 ? 12 : detail === 1 ? 7 : 4
  const iris: V = sid === 3 ? [0.36, 0.2, 0.045] : sid === 4 ? [0.18, 0.09, 0.03] : [0.028, 0.015, 0.009]
  const fw = nrm(sid === 3 ? [0.62, 0.1, -0.78] : [0.93, 0.06, -0.36])
  for (const s of [1, -1]) {
    const o = pos.length / 3
    for (let a = 0; a <= N; a++) for (let b = 0; b <= N * 2; b++) {
      const u = (a / N) * Math.PI, w = (b / (N * 2)) * Math.PI * 2
      const n: V = [Math.sin(u) * Math.cos(w), Math.cos(u), Math.sin(u) * Math.sin(w)]
      pos.push(eye[0][0] * s + n[0] * eye[1], eye[0][1] + n[1] * eye[1], eye[0][2] + n[2] * eye[1])
      nor.push(...n)
      const d = n[0] * s * fw[0] + n[1] * fw[1] + n[2] * fw[2]
      const pupil = sid === 3 ? 0.955 : sid === 4 ? 0.86 : 0.8
      const k = d > pupil ? 0 : d > 0.55 ? 1 : 0.35
      col.push(k ? iris[0] * k : 0.003, k ? iris[1] * k : 0.003, k ? iris[2] * k : 0.004, 2)
      si.push(6)
    }
    for (let a = 0; a < N; a++) for (let b = 0; b < N * 2; b++) {
      const q = o + a * (N * 2 + 1) + b
      idx.push(q, q + 1, q + N * 2 + 2, q, q + N * 2 + 2, q + N * 2 + 1)
    }
  }
  const cone = (c: V, d: V, L: number, r0: number, w: number, hgt: number, color: V, bone: number, seg = 5, flat = 1, curve = 0) => {
    const o = pos.length / 3
    const f = nrm(d), sd: V = nrm([f[2], 0, -f[0]])
    const up: V = [sd[1] * f[2] - sd[2] * f[1], sd[2] * f[0] - sd[0] * f[2], sd[0] * f[1] - sd[1] * f[0]]
    for (let k = 0; k <= 4; k++) for (let q = 0; q <= seg; q++) {
      const t = k / 4, a = (q / seg) * Math.PI * 2
      const r = r0 * Math.pow(1 - t, 0.75) + 0.0004
      const cc = mad(mad(c, f, L * t), up, curve * L * t * t)
      const nn = nrm(mad([sd[0] * Math.cos(a) * w, sd[1] * Math.cos(a) * w, sd[2] * Math.cos(a) * w], up, Math.sin(a) * hgt * flat))
      pos.push(...mad(mad(cc, sd, Math.cos(a) * r * w), up, Math.sin(a) * r * hgt))
      nor.push(...nn)
      col.push(...color, 3)
      si.push(bone)
    }
    for (let k = 0; k < 4; k++) for (let q = 0; q < seg; q++) {
      const a = o + k * (seg + 1) + q
      idx.push(a, a + seg + 2, a + 1, a, a + seg + 1, a + seg + 2)
    }
  }
  if (sid < 3) {
    const u = sid === 1 ? 1.95 : sid === 2 ? 0.95 : 1
    const dark: V = [0.018, 0.014, 0.012]
    for (const [bl, br, t, f] of [[16, 21, j.hoof, j.fet], [25, 29, j.toe, j.fetH]] as const)
      for (const s of [1, -1]) {
        const b = s > 0 ? bl : br
        for (const q of [-1, 1]) {
          const o = pos.length / 3
          const R = 7, S = detail === 0 ? 12 : 7
          for (let k = 0; k <= R; k++) for (let e = 0; e <= S; e++) {
            const v = k / R, a = (e / S) * Math.PI * 2
            const cs = Math.cos(a), sn = Math.sin(a)
            const topY = 0.052 * u, y = topY * (1 - v)
            const wide = lerp(0.0115, 0.0145, v) * u
            const lenF = lerp(0.014, 0.036, v) * u, lenB = lerp(0.015, 0.02, v) * u
            const z = sn > 0 ? sn * lenB : sn * lenF
            const taper = 1 - 0.62 * Math.pow(Math.max(0, -sn), 2.4)
            const x = cs * wide * taper + q * (0.0125 * u) + (sn < 0 ? -q * 0.0035 * u * sn * sn : 0)
            pos.push((t[0] + x) * s, y, t[2] + 0.018 * u + z + lerp(0.006, 0, v) * u)
            nor.push(...nrm([cs * s * 1.1, 0.35, sn * 0.8]))
            const c = 1 + 0.7 * v
            col.push(dark[0] * c * 1.5, dark[1] * c * 1.4, dark[2] * c * 1.2, 3)
            si.push(b)
          }
          for (let k = 0; k < R; k++) for (let e = 0; e < S; e++) {
            const a = o + k * (S + 1) + e
            if (s > 0) idx.push(a, a + S + 2, a + S + 1, a, a + 1, a + S + 2)
            else idx.push(a, a + S + 1, a + S + 2, a, a + S + 2, a + 1)
          }
          if (detail < 2) cone([(f[0] + q * 0.016 * u) * s, f[1] - 0.004 * u, f[2] + 0.024 * u], [q * 0.2 * s, -1, 0.35], 0.03 * u, 0.0085 * u, 1, 0.8, dark, b)
        }
      }
  } else {
    const q = sid === 3 ? 1 : 0.34
    if (detail < 2) for (const [bl, br, t] of [[16, 21, j.hoof], [25, 29, j.toe]] as const)
      for (const s of [1, -1]) for (const dx of [-0.026, -0.009, 0.009, 0.026]) cone([(t[0] + dx * q) * s, 0.013 * q, t[2] + (-0.038 - 0.01 * (Math.abs(dx) < 0.02 ? 1 : 0)) * q], [0, -0.35, -1], 0.016 * q, 0.0036 * q, 1, 1, [0.03, 0.024, 0.02], s > 0 ? bl : br)
  }
  if (sid === 2 && detail < 2) {
    const L = male ? 0.075 : 0.032
    for (const s of [1, -1]) {
      cone([0.036 * s, 0.446, -0.896], [0.95 * s, 0.42, -0.3], L * 1.25, 0.0125, 1, 0.8, [0.55, 0.47, 0.34], 7, 8, 1, 0.6)
      cone([0.04 * s, 0.476, -0.868], [0.95 * s, 0.25, -0.15], L * 0.75, 0.012, 1, 0.8, [0.5, 0.42, 0.3], 6, 8, 1, 0.55)
    }
  }
  const n = pos.length / 3
  const I = new Uint8Array(n * 4), W = new Float32Array(n * 4), cb = new Float32Array(n * 4)
  for (let k = 0; k < n; k++) {
    I[k * 4] = si[k]!
    W[k * 4] = 1
    cb[k * 4 + 1] = 1
  }
  return { position: new Float32Array(pos), normal: new Float32Array(nor), color: new Float32Array(col), comb: cb, skinIndex: I, skinWeight: W, index: new Uint32Array(idx) }
}

export const join = (a: Flesh, b: Flesh): Flesh => {
  const f = <T extends Float32Array | Uint8Array>(x: T, y: T): T => {
    const o = new (x.constructor as new (n: number) => T)(x.length + y.length)
    o.set(x)
    o.set(y, x.length)
    return o
  }
  const n = a.position.length / 3
  const index = new Uint32Array(a.index.length + b.index.length)
  index.set(a.index)
  index.set(b.index.map((i) => i + n), a.index.length)
  return { position: f(a.position, b.position), normal: f(a.normal, b.normal), color: f(a.color, b.color), comb: f(a.comb, b.comb), skinIndex: f(a.skinIndex, b.skinIndex), skinWeight: f(a.skinWeight, b.skinWeight), index }
}
