import { Noise, clamp, lerp, smooth } from '../core/math.ts'
import { relief, slabDist, slabs, tubeDist, type Slab } from './body.ts'
import { BONE, NB, PARENT, SPECIES, type P3, type Species } from './species.ts'

type V = [number, number, number]
export interface Prim {
  a: P3
  b: P3
  ra: number
  rb: number
  sx: number
  bone: number
  k: number
  cut?: boolean
}
export interface Flesh {
  position: Float32Array
  normal: Float32Array
  color: Float32Array
  comb: Float32Array
  skinIndex: Uint8Array
  skinWeight: Float32Array
  index: Uint32Array
}

export const prims = (s: Species, male: boolean): Prim[] => {
  const j = s.j
  const o: Prim[] = []
  const p = (bone: number, a: P3, b: P3, ra: number, rb = ra, sx = 1, k = 0.05, cut = false) => o.push({ a, b, ra, rb, sx, bone, k, cut })
  const both = (bL: number, bR: number, a: P3, b: P3, ra: number, rb = ra, sx = 1, k = 0.05, cut = false) => {
    p(bL, a, b, ra, rb, sx, k, cut)
    p(bR, [-a[0], a[1], a[2]], [-b[0], b[1], b[2]], ra, rb, sx, k, cut)
  }
  const B = BONE
  const off = (a: P3, x: number, y: number, z: number): V => [a[0] + x, a[1] + y, a[2] + z]
  const u = s.id === 4 ? 0.26 : s.id === 1 ? 1.75 : 1
  const limb = (o2: { joint: number }) => {
    if (s.id < 3) {
      both(B.hoofL, B.hoofR, j.fet, off(j.hoof, 0, 0.045 * u, 0.012 * u), o2.joint * 0.86, o2.joint * 0.92, 1, 0.01 * u)
      both(B.toeL, B.toeR, j.fetH, off(j.toe, 0, 0.045 * u, 0.012 * u), o2.joint * 0.86, o2.joint * 0.92, 1, 0.01 * u)
    } else {
      const q = s.id === 3 ? 1.22 : 0.34
      for (const [bl, br, t, f] of [[B.hoofL, B.hoofR, j.hoof, j.fet], [B.toeL, B.toeR, j.toe, j.fetH]] as const) {
        both(bl, br, f, off(t, 0, 0.026 * q, 0.02 * q), o2.joint * 0.95, 0.026 * q, 1.1, 0.014 * u)
        for (const dx of [-0.026, -0.009, 0.009, 0.026]) both(bl, br, off(t, dx * 0.6 * q, 0.022 * q, 0.01 * q), off(t, dx * q, 0.014 * q, -0.03 * q - 0.01 * q * (Math.abs(dx) < 0.02 ? 1 : 0)), 0.013 * q, 0.012 * q, 1, 0.006 * q)
      }
    }
  }
  if (s.id === 0) {
    p(B.head, [0, 1.182, -0.675], [0, 1.178, -0.725], 0.06, 0.058, 0.9, 0.035)
    p(B.head, [0, 1.198, -0.7], [0, 1.165, -0.785], 0.046, 0.043, 1.05, 0.03)
    p(B.head, [0, 1.15, -0.76], [0, 1.09, -0.895], 0.047, 0.03, 0.78, 0.03)
    p(B.head, [0, 1.088, -0.89], [0, 1.074, -0.928], 0.029, 0.0245, 1.05, 0.018)
    p(B.jaw, [0, 1.128, -0.7], [0, 1.1, -0.79], 0.04, 0.031, 0.8, 0.03)
    p(B.jaw, [0, 1.1, -0.79], [0, 1.055, -0.905], 0.028, 0.0165, 0.9, 0.018)
    both(B.head, B.head, [0.03, 1.145, -0.715], [0.034, 1.125, -0.755], 0.03, 0.024, 0.6, 0.025)
    both(B.head, B.head, [0.04, 1.19, -0.765], [0.038, 1.186, -0.79], 0.017, 0.015, 0.8, 0.014)
    both(B.head, B.head, [0.053, 1.178, -0.778], [0.053, 1.178, -0.778], 0.0125, 0.0125, 1, 0.006, true)
    both(B.head, B.head, [0.0165, 1.088, -0.947], [0.02, 1.083, -0.932], 0.0055, 0.006, 1, 0.005, true)
    limb({ joint: 0.0225 })
    p(B.tail1, [0, 0.875, 0.545], [0, 0.8, 0.622], 0.034, 0.036, 1.2, 0.035)
    p(B.tail2, [0, 0.8, 0.625], [0, 0.665, 0.645], 0.036, 0.013, 1.35, 0.03)
  } else if (s.id === 1) {
    p(B.head, [0, 1.92, -1.18], [0, 1.9, -1.3], 0.115, 0.108, 0.82, 0.06)
    p(B.head, [0, 1.9, -1.28], [0, 1.73, -1.52], 0.098, 0.082, 0.72, 0.06)
    p(B.head, [0, 1.73, -1.52], [0, 1.6, -1.68], 0.09, 0.092, 0.8, 0.05)
    p(B.head, [0, 1.585, -1.69], [0, 1.54, -1.71], 0.082, 0.064, 0.88, 0.04)
    p(B.jaw, [0, 1.79, -1.22], [0, 1.66, -1.4], 0.078, 0.055, 0.7, 0.06)
    p(B.jaw, [0, 1.66, -1.4], [0, 1.53, -1.6], 0.052, 0.04, 0.85, 0.035)
    p(B.jaw, [0, 1.72, -1.2], [0, male ? 1.52 : 1.6, -1.23], 0.075, 0.045, 0.45, 0.12)
    p(B.jaw, [0, 1.54, -1.23], [0, male ? 1.42 : 1.56, -1.22], 0.045, 0.022, 0.5, 0.06)
    both(B.head, B.head, [0.072, 1.9, -1.33], [0.066, 1.885, -1.37], 0.032, 0.028, 0.8, 0.028)
    both(B.head, B.head, [0.098, 1.885, -1.355], [0.098, 1.885, -1.355], 0.018, 0.018, 1, 0.01, true)
    both(B.head, B.head, [0.058, 1.6, -1.765], [0.066, 1.58, -1.735], 0.016, 0.019, 0.8, 0.012, true)
    limb({ joint: 0.045 })
    p(B.tail1, [0, 1.6, 1.0], [0, 1.47, 1.07], 0.042, 0.025, 1.1, 0.05)
  } else if (s.id === 2) {
    p(B.head, [0, 0.665, -0.6], [0, 0.63, -0.7], 0.115, 0.095, 0.82, 0.06)
    p(B.head, [0, 0.64, -0.68], [0, 0.495, -0.91], 0.098, 0.06, 0.8, 0.05)
    p(B.head, [0, 0.49, -0.92], [0, 0.445, -0.985], 0.057, 0.05, 0.95, 0.025)
    p(B.head, [0, 0.437, -0.99], [0, 0.432, -0.998], 0.05, 0.048, 1, 0.012)
    p(B.jaw, [0, 0.565, -0.65], [0, 0.5, -0.78], 0.075, 0.05, 0.85, 0.05)
    p(B.jaw, [0, 0.5, -0.78], [0, 0.43, -0.925], 0.055, 0.034, 0.9, 0.03)
    both(B.head, B.head, [0.055, 0.585, -0.66], [0.055, 0.55, -0.72], 0.05, 0.036, 0.6, 0.04)
    both(B.head, B.head, [0.058, 0.655, -0.735], [0.054, 0.64, -0.765], 0.02, 0.018, 0.8, 0.02)
    both(B.head, B.head, [0.073, 0.635, -0.755], [0.073, 0.635, -0.755], 0.0095, 0.0095, 1, 0.006, true)
    both(B.head, B.head, [0.0155, 0.438, -1.045], [0.0155, 0.44, -1.02], 0.0085, 0.008, 0.8, 0.005, true)
    limb({ joint: 0.0285 })
    p(B.tail1, [0, 0.655, 0.55], [0, 0.55, 0.605], 0.02, 0.012, 1, 0.03)
    p(B.tail2, [0, 0.55, 0.605], [0, 0.375, 0.61], 0.011, 0.012, 1, 0.012)
  } else if (s.id === 3) {
    p(B.head, [0, 0.815, -0.605], [0, 0.812, -0.66], 0.074, 0.064, 1.02, 0.04)
    both(B.head, B.head, [0.034, 0.775, -0.605], [0.05, 0.757, -0.648], 0.06, 0.044, 0.85, 0.04)
    p(B.head, [0, 0.8, -0.67], [0, 0.762, -0.755], 0.05, 0.045, 0.98, 0.024)
    p(B.head, [0, 0.765, -0.75], [0, 0.744, -0.842], 0.042, 0.0325, 0.95, 0.018)
    p(B.head, [0, 0.75, -0.855], [0, 0.749, -0.866], 0.014, 0.012, 1.1, 0.008)
    p(B.jaw, [0, 0.755, -0.665], [0, 0.72, -0.83], 0.034, 0.022, 0.98, 0.018)
    both(B.head, B.head, [0.034, 0.822, -0.688], [0.031, 0.814, -0.706], 0.014, 0.012, 0.9, 0.014)
    both(B.head, B.head, [0.042, 0.807, -0.703], [0.042, 0.807, -0.703], 0.0085, 0.0085, 1, 0.005, true)
    limb({ joint: 0.027 })
  } else {
    p(B.head, [0, 0.302, -0.178], [0, 0.297, -0.2], 0.0285, 0.0265, 0.86, 0.014)
    p(B.head, [0, 0.294, -0.2], [0, 0.274, -0.24], 0.0235, 0.0165, 0.86, 0.012)
    p(B.head, [0, 0.273, -0.24], [0, 0.27, -0.247], 0.016, 0.014, 0.95, 0.008)
    p(B.jaw, [0, 0.276, -0.195], [0, 0.261, -0.236], 0.018, 0.011, 0.85, 0.01)
    both(B.head, B.head, [0.0195, 0.307, -0.206], [0.0195, 0.306, -0.209], 0.0098, 0.0092, 0.7, 0.006)
    both(B.head, B.head, [0.0262, 0.306, -0.208], [0.0262, 0.306, -0.208], 0.0056, 0.0056, 1, 0.003, true)
    limb({ joint: 0.0105 })
    p(B.tail1, [0, 0.215, 0.165], [0, 0.23, 0.205], 0.015, 0.021, 1, 0.012)
  }
  return o
}

const earSdf = (s: Species) => {
  const e = s.j.ear, t = s.j.earTip
  const d: V = [t[0] - e[0], t[1] - e[1], t[2] - e[2]]
  const L = Math.hypot(...d)
  const u: V = [d[0] / L, d[1] / L, d[2] / L]
  const fw: V = s.id === 4 ? [0.55, 0, -0.83] : s.id === 3 ? [0.22, 0, -0.97] : s.id === 2 ? [0.5, 0, -0.86] : [0.5, -0.1, -0.86]
  const dt = fw[0] * u[0] + fw[1] * u[1] + fw[2] * u[2]
  let f: V = [fw[0] - u[0] * dt, fw[1] - u[1] * dt, fw[2] - u[2] * dt]
  const fl = Math.hypot(...f)
  f = [f[0] / fl, f[1] / fl, f[2] / fl]
  const w: V = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]]
  const W = L * (s.id === 3 ? 0.47 : s.id === 4 ? 0.155 : s.id === 2 ? 0.36 : 0.265)
  const tk = L * (s.id === 4 ? 0.018 : 0.03)
  return (x: number, y: number, z: number) => {
    const px = Math.abs(x) - e[0], py = y - e[1], pz = z - e[2]
    const a = (px * u[0] + py * u[1] + pz * u[2]) / L
    if (a < -0.45 || a > 1.5) return 1
    const b = px * w[0] + py * w[1] + pz * w[2], c = px * f[0] + py * f[1] + pz * f[2]
    const q = clamp(a, 0, 1)
    const hw = W * (s.id === 3 ? lerp(1, 0.06, Math.pow(q, 1.15)) : Math.pow(Math.sin(Math.PI * clamp(0.2 + 0.8 * Math.pow(q, s.id === 4 ? 0.9 : 0.72), 0, 1)), 0.7) + 0.03)
    const cup = ((b * b) / (hw + 1e-5)) * 0.95 + L * 0.05 * (1 - q) - hw * 0.4
    const dx = Math.max(0, Math.abs(b) - hw * 0.93), da = (a - q) * L
    return Math.hypot(dx, da, Math.max(0, Math.abs(c - cup) - tk * (1.3 - 0.7 * q) * 0.2)) - tk * (1.35 - 0.6 * q)
  }
}

export const buildFlesh = (sid: number, male: boolean, h: number): Flesh => {
  const s = SPECIES[sid]!
  const thin = (p: Prim, r: number) => (p.bone < BONE.scapL || p.cut ? r : Math.max(r, (h * 0.78) / Math.min(1, p.sx)))
  const P = prims(s, male).map((p) => ({ ...p, ra: thin(p, p.ra), rb: thin(p, p.rb) }))
  const ear = earSdf(s)
  const fat = (b: number, r: number) => (b < BONE.scapL ? r : Math.max(r, h * 0.62))
  const skin = slabs(s, male, 3).map((q) => ({ ...q, fa: fat(q.bone, q.fa), fb: fat(q.bone, q.fb), ba: fat(q.bone, q.ba), bb: fat(q.bone, q.bb), wa: fat(q.bone, q.wa), wb: fat(q.bone, q.wb) }))
  const rel = relief(s)
  const solid: (Prim | Slab)[] = [...skin, ...P.filter((p) => !p.cut)], cuts = P.filter((p) => p.cut)
  const one = (p: Prim | Slab, x: number, y: number, z: number) => {
    if ('u' in p) return slabDist(p, x, y, z)
    const cx = (p.a[0] + p.b[0]) / 2
    const sx = p.sx
    const px = (x - cx) / sx + cx - p.a[0], py = y - p.a[1], pz = z - p.a[2]
    const bx = p.b[0] - p.a[0], by = p.b[1] - p.a[1], bz = p.b[2] - p.a[2]
    const l2 = bx * bx + by * by + bz * bz
    const t = l2 > 1e-9 ? clamp((px * bx + py * by + pz * bz) / l2) : 0
    const dx = px - bx * t, dy = py - by * t, dz = pz - bz * t
    return (Math.sqrt(dx * dx + dy * dy + dz * dz) - (p.ra + (p.rb - p.ra) * t)) * Math.min(1, sx * 0.5 + 0.5)
  }
  const n3 = new Noise(sid * 31 + 7)
  const boxes = solid.map((p) => {
    const r = ('u' in p ? Math.max(p.fa, p.fb, p.ba, p.bb, p.wa, p.wb) + p.s * 2.4 : Math.max(p.ra, p.rb) * Math.max(1, p.sx)) + p.k
    return [Math.min(p.a[0], p.b[0]) - r, Math.max(p.a[0], p.b[0]) + r, Math.min(p.a[1], p.b[1]) - r, Math.max(p.a[1], p.b[1]) + r, Math.min(p.a[2], p.b[2]) - r, Math.max(p.a[2], p.b[2]) + r] as const
  })
  const g0 = sid === 1 ? 1.85 : sid === 4 ? 0.26 : 1
  const ek = 0.012 * (sid === 4 ? 0.3 : sid === 1 ? 2 : 1)
  const run: Slab[] = []
  const sdf = (x: number, y: number, z: number, list?: number[]) => {
    let d = 1, tube = 0, n = 0
    const join = (e: number, k: number) => {
      const q = Math.max(k - Math.abs(d - e), 0) / k
      d = Math.min(d, e) - q * q * k * 0.25
    }
    const flush = () => {
      if (n) join(tubeDist(run, n, x, y, z), run[0]!.k)
      n = 0
    }
    const f = (i: number) => {
      const p = solid[i]!
      const b = boxes[i]!
      if (x < b[0] || x > b[1] || y < b[2] || y > b[3] || z < b[4] || z > b[5]) return
      if (!('u' in p)) {
        flush()
        join(one(p, x, y, z), p.k)
        return
      }
      if (p.tube !== tube) flush()
      tube = p.tube
      run[n++] = p
    }
    if (list) for (const i of list) f(i)
    else for (let i = 0; i < solid.length; i++) f(i)
    flush()
    if (Math.abs(d) < 0.05 * g0) d -= rel(y, z) * smooth(0.012 * g0, 0.05 * g0, Math.abs(x))
    const er = ear(x, y, z)
    if (er < 0.5) {
      const q = Math.max(ek - Math.abs(d - er), 0) / ek
      d = Math.min(d, er) - q * q * ek * 0.25
    }
    for (const c of cuts) {
      const e = -one(c, x, y, z)
      const q = Math.max(c.k - Math.abs(d - e), 0) / c.k
      d = Math.max(d, e) + q * q * c.k * 0.25
    }
    return d
  }
  const pos: number[] = [], idx: number[] = []
  const footY = sid === 1 ? 0.3 : sid === 4 ? 0.045 : sid === 0 ? 0.16 : 0.12
  const nk = s.j.neck2
  const inHead = (y: number, z: number) => (y - nk[1]) * (s.j.head[1] - nk[1]) + (z - nk[2]) * (s.j.head[2] - nk[2]) > 0 && z < nk[2] + 0.12 * (sid === 1 ? 2 : sid === 4 ? 0.3 : 1)
  const mesh = (bb: [number, number, number, number, number, number], c: number, region: number) => {
    const nx = Math.ceil((bb[1] - bb[0]) / c) + 1, ny = Math.ceil((bb[3] - bb[2]) / c) + 1, nz = Math.ceil((bb[5] - bb[4]) / c) + 1
    const g = new Float32Array(nx * ny * nz).fill(1)
    const Q = 6
    const rad = Q * c * 0.9 + 0.001
    for (let bz = 0; bz < nz; bz += Q) for (let by = 0; by < ny; by += Q) for (let bx = 0; bx < nx; bx += Q) {
      const mx = bb[0] + (bx + (Q - 1) / 2) * c, my = bb[2] + (by + (Q - 1) / 2) * c, mz = bb[4] + (bz + (Q - 1) / 2) * c
      const list: number[] = []
      for (let i = 0; i < solid.length; i++) {
        const b = boxes[i]!
        if (mx < b[0] - rad || mx > b[1] + rad || my < b[2] - rad || my > b[3] + rad || mz < b[4] - rad || mz > b[5] + rad) continue
        list.push(i)
      }
      const nearEar = Math.abs(ear(mx, my, mz)) < rad * 1.6 || (Math.abs(mx) < rad * 2 && inHead(my, mz))
      if (!list.length && !nearEar) continue
      const mid = sdf(mx, my, mz, list)
      if (!nearEar && mid < 1 && Math.abs(mid) > rad * 2.1) {
        const inside = mid < 0
        if (inside) for (let z = bz; z < Math.min(nz, bz + Q); z++) for (let y = by; y < Math.min(ny, by + Q); y++) for (let x = bx; x < Math.min(nx, bx + Q); x++) g[(z * ny + y) * nx + x] = -1
        continue
      }
      for (let z = bz; z < Math.min(nz, bz + Q); z++) for (let y = by; y < Math.min(ny, by + Q); y++) for (let x = bx; x < Math.min(nx, bx + Q); x++) g[(z * ny + y) * nx + x] = sdf(bb[0] + x * c, bb[2] + y * c, bb[4] + z * c, list)
    }
    const vid = new Int32Array(nx * ny * nz).fill(-1)
    const at = (x: number, y: number, z: number) => (z * ny + y) * nx + x
    for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
      let m = 0, sx = 0, sy = 0, sz = 0, n = 0
      const v: number[] = []
      for (let q = 0; q < 8; q++) {
        const w = g[at(x + (q & 1), y + ((q >> 1) & 1), z + (q >> 2))]!
        v.push(w)
        if (w < 0) m |= 1 << q
      }
      if (m === 0 || m === 255) continue
      for (const [a, b] of EDGES) {
        const va = v[a]!, vb = v[b]!
        if (va < 0 === vb < 0) continue
        const t = va / (va - vb)
        sx += lerp(a & 1, b & 1, t)
        sy += lerp((a >> 1) & 1, (b >> 1) & 1, t)
        sz += lerp(a >> 2, b >> 2, t)
        n++
      }
      vid[at(x, y, z)] = pos.length / 3
      pos.push(bb[0] + (x + sx / n) * c, bb[2] + (y + sy / n) * c, bb[4] + (z + sz / n) * c)
    }
    const use = (x: number, y: number, z: number) => {
      const Y = bb[2] + y * c, Z = bb[4] + z * c
      const r = inHead(Y, Z) ? 1 : Y < footY ? 2 : 0
      return r === region || (region === 0 && r > 0 && (inHead(Y - 1.6 * c, Z + 1.2 * c) === false || Y > footY - 2 * c) && !(r === 1 && inHead(Y - 1.6 * c, Z + 1.2 * c)))
    }
    for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
      const a = g[at(x, y, z)]! < 0
      if (!use(x, y, z)) continue
      const q = (b: boolean, i: number, j: number, k: number, l: number) => {
        if (i < 0 || j < 0 || k < 0 || l < 0) return
        if (b) idx.push(i, j, k, i, k, l)
        else idx.push(i, k, j, i, l, k)
      }
      if (a !== g[at(x + 1, y, z)]! < 0) q(a, vid[at(x, y - 1, z - 1)]!, vid[at(x, y, z - 1)]!, vid[at(x, y, z)]!, vid[at(x, y - 1, z)]!)
      if (a !== g[at(x, y + 1, z)]! < 0) q(a, vid[at(x - 1, y, z - 1)]!, vid[at(x - 1, y, z)]!, vid[at(x, y, z)]!, vid[at(x, y, z - 1)]!)
      if (a !== g[at(x, y, z + 1)]! < 0) q(a, vid[at(x - 1, y - 1, z)]!, vid[at(x, y - 1, z)]!, vid[at(x, y, z)]!, vid[at(x - 1, y, z)]!)
    }
  }
  const J = s.j
  const u = sid === 1 ? 1.8 : sid === 4 ? 0.28 : 1
  const wx = sid === 1 ? 0.42 : sid === 4 ? 0.09 : 0.26
  mesh([-wx, wx, 0, J.thorax[1] + 0.32 * u, J.neck2[2] - 0.2 * u, J.tail2[2] + 0.16 * u], h, 0)
  mesh([-J.earTip[0] - 0.08 * u, J.earTip[0] + 0.08 * u, J.muzzle[1] - 0.26 * u, J.earTip[1] + 0.05 * u, J.muzzle[2] - 0.1 * u, J.neck2[2] + 0.2 * u], h * 0.42, 1)
  mesh([-wx * 0.95, wx * 0.95, -0.02 * u, footY + 0.05 * u, J.hum[2] - 0.12 * u, J.met[2] + 0.12 * u], h * 0.55, 2)

  const n = pos.length / 3
  const remap = new Int32Array(n).fill(-1)
  let cnt = 0
  for (const i of idx) if (remap[i]! < 0) remap[i] = cnt++
  const out: Flesh = { position: new Float32Array(cnt * 3), normal: new Float32Array(cnt * 3), color: new Float32Array(cnt * 4), comb: new Float32Array(cnt * 4), skinIndex: new Uint8Array(cnt * 4), skinWeight: new Float32Array(cnt * 4), index: Uint32Array.from(idx, (i) => remap[i]!) }
  const e = h * 0.12
  const dist = new Float32Array(NB)
  const hop = Array.from({ length: NB }, (_, a) => Array.from({ length: NB }, (_, b) => {
    const chain = (q: number) => {
      const c: number[] = []
      while (q >= 0) {
        c.push(q)
        q = PARENT[q]!
      }
      return c
    }
    const ca = chain(a), cb = chain(b)
    for (let i = 0; i < ca.length; i++) {
      const k = cb.indexOf(ca[i]!)
      if (k >= 0) return i + k
    }
    return 9
  }))
  for (let i = 0; i < n; i++) {
    const o = remap[i]!
    if (o < 0) continue
    let x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!
    const near: number[] = []
    const pad = 0.062 * u
    for (let q = 0; q < boxes.length; q++) {
      const b = boxes[q]!
      if (x > b[0] - pad && x < b[1] + pad && y > b[2] - pad && y < b[3] + pad && z > b[4] - pad && z < b[5] + pad) near.push(q)
    }
    let gx = 0, gy = 0, gz = 0
    for (let it = 0; it < 3; it++) {
      const d = sdf(x, y, z, near)
      gx = sdf(x + e, y, z, near) - sdf(x - e, y, z, near)
      gy = sdf(x, y + e, z, near) - sdf(x, y - e, z, near)
      gz = sdf(x, y, z + e, near) - sdf(x, y, z - e, near)
      const l = Math.hypot(gx, gy, gz) || 1
      gx /= l
      gy /= l
      gz /= l
      if (it < 2) {
        const m = clamp(d * 0.9, -h * 0.4, h * 0.4)
        x -= gx * m
        y -= gy * m
        z -= gz * m
      }
    }
    if (s.id === 2 && y < 0.5 && y > 0.36) {
      const cut = -1.021 - (y - 0.434) * 0.24, over = cut - z
      if (over > 0) {
        z = cut
        const w = smooth(0, 0.006, over)
        const n0 = Math.hypot(gx * (1 - w), gy * (1 - w) + 0.18 * w, gz * (1 - w) - w) || 1
        gx = (gx * (1 - w)) / n0
        gy = (gy * (1 - w) + 0.18 * w) / n0
        gz = (gz * (1 - w) - w) / n0
      }
    }
    out.position.set([x, y, z], o * 3)
    out.normal.set([gx, gy, gz], o * 3)
    dist.fill(9)
    for (const q of near) {
      const p = solid[q]!
      dist[p.bone] = Math.min(dist[p.bone]!, one(p, x, y, z))
    }
    const er = ear(x, y, z)
    if (er < 0.06 * u) dist[x > 0 ? 8 : 9] = er * 0.6 - 0.004 * u
    let best = 0
    for (let b = 0; b < NB; b++) if (dist[b]! < dist[best]!) best = b
    const tau = 0.017 * u
    const ws: [number, number][] = []
    for (let b = 0; b < NB; b++) if (dist[b]! < 8 && hop[best]![b]! <= 2) ws.push([Math.exp(-(dist[b]! - dist[best]!) / (tau * (best >= 12 && b >= 12 ? 0.55 : 1.25))), b])
    ws.sort((a, b) => b[0] - a[0])
    let sum = 0
    for (let q = 0; q < 4; q++) sum += ws[q]?.[0] ?? 0
    for (let q = 0; q < 4; q++) {
      out.skinIndex[o * 4 + q] = ws[q]?.[1] ?? 0
      out.skinWeight[o * 4 + q] = (ws[q]?.[0] ?? 0) / sum
    }
    const r1 = 0.022 * u, r2 = 0.06 * u
    const crease = clamp((sdf(x + gx * r1, y + gy * r1, z + gz * r1, near) / r1) * 0.5 + (sdf(x + gx * r2, y + gy * r2, z + gz * r2, near) / r2) * 0.5)
    let lw = 0, hw = 0
    for (let q = 0; q < 4; q++) {
      const b = out.skinIndex[o * 4 + q]!, w = out.skinWeight[o * 4 + q]!
      if (b >= 14 && ![17, 18, 22, 26].includes(b)) lw += w
      else if (b >= 6 && b <= 9) hw += w
    }
    const paint = (b: number, leg: boolean, head: boolean) => coat(s, male, [x, y, z], [gx, gy, gz], b, leg, head, er, n3, u)
    const c = paint(best, false, false)
    const over = (q: readonly number[], w: number) => {
      for (let i = 0; i < 3; i++) c[i] = lerp(c[i]!, q[i]!, w)
    }
    if (lw > 0.01) over(paint(best, true, false), lw)
    if (hw > 0.01) {
      const q = paint(best >= 6 && best <= 9 ? best : 6, false, true)
      over(q, hw)
      c[3] = q[3]
    }
    const sh = lerp(0.34, 1, smooth(0.45, 0.97, crease))
    out.color.set([c[0] * sh, c[1] * sh, c[2] * sh, c[3]], o * 4)
    const onLeg = best >= 13
    const cb: V = best === 8 || best === 9 ? [0, 1, 0.2] : best === 6 || best === 7 ? [Math.sign(x) * 0.2, 0.15, 1] : best === 4 || best === 5 ? [0, -0.75, 0.65] : onLeg ? [0, -1, 0.12] : [0, -0.42, 0.9]
    const dt = cb[0] * gx + cb[1] * gy + cb[2] * gz
    const t: V = [cb[0] - gx * dt, cb[1] - gy * dt, cb[2] - gz * dt]
    const tl = Math.hypot(...t) || 1
    out.comb.set([t[0] / tl, t[1] / tl, t[2] / tl, furLen(s, male, best, x, y, z, gy) * (er < 0.012 * u ? 0.3 : 1)], o * 4)
  }
  return out
}
export const sculpt = (f: Flesh, sid: number): Flesh => {
  const m = ([, , [[1.2, 1.24, 0.9], [0, 0, 0]], [[1.2, 1.18, 1.1], [0, 0, 0]], [[1.12, 1.1, 1.05], [0, -0.03, 0.026]], [[1.2, 1.12, 1.02], [0, 0.004, 0]]] as ([V, V] | undefined)[])[sid]
  if (!m) return f
  const h = SPECIES[sid]!.j.head, [k, t] = m, P = f.position
  for (let i = 0; i < P.length / 3; i++) {
    let w = 0, n = 0
    for (let q = 0; q < 4; q++) {
      const b = f.skinIndex[i * 4 + q]!
      if (b >= 6 && b <= 9) w += f.skinWeight[i * 4 + q]!
      else if (b === 5) n += f.skinWeight[i * 4 + q]!
    }
    for (let a = 0; a < 3; a++) P[i * 3 + a]! += w * ((P[i * 3 + a]! - h[a]!) * (k[a]! - 1) + t[a]!) + n * 0.5 * t[a]!
  }
  return f
}
const EDGES: [number, number][] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]

const furLen = (s: Species, male: boolean, b: number, _x: number, y: number, z: number, ny: number) => {
  const leg = b >= 14 && b !== 17 && b !== 18 && b !== 22 && b !== 26
  if (s.id === 0) return leg ? 0.006 : b === 6 || b === 7 ? 0.006 : b >= 10 && b <= 11 ? 0.045 : b === 4 || b === 5 ? (male ? 0.017 : 0.011) : 0.01
  if (s.id === 1) return leg ? 0.012 : b === 6 || b === 7 ? (y < 1.68 && z > -1.3 ? 0.05 : 0.012) : ny > 0.4 && z < 0 ? 0.055 : 0.025
  if (s.id === 2) return leg ? 0.012 : b === 6 || b === 7 ? 0.02 : ny > 0.35 && z < 0.2 ? 0.085 : 0.042
  if (s.id === 3) return leg ? 0.0065 : b === 6 || b === 7 ? (z > -0.665 && y < 0.83 ? 0.04 : 0.011) : b >= 10 && b <= 11 ? 0.055 : b >= 3 && b <= 5 ? 0.058 : z < -0.1 && ny > 0.2 ? 0.045 : 0.028
  return leg ? 0.006 : b === 6 ? 0.007 : b === 10 ? 0.018 : 0.013
}

const coat = (s: Species, male: boolean, p: V, n: V, b: number, leg: boolean, head: boolean, ear: number, nz: Noise, u: number): [number, number, number, number] => {
  const [x, y, z] = p
  const j = s.j
  const c: V = [0, 0, 0]
  const L = (r: number, g: number, bl: number): V => [Math.pow(r / 255, 2.2), Math.pow(g / 255, 2.2), Math.pow(bl / 255, 2.2)]
  const set = (q: V) => {
    c[0] = q[0]
    c[1] = q[1]
    c[2] = q[2]
  }
  const mix = (q: V, t: number) => {
    t = clamp(t)
    for (let i = 0; i < 3; i++) c[i] = lerp(c[i]!, q[i]!, t)
  }
  const m = nz.fbm((x * 5 + y * 10) / u + 3, (z * 8 + x * 4) / u, 3)
  const eye: V = s.id === 0 ? [0.053, 1.178, -0.778] : s.id === 1 ? [0.098, 1.885, -1.355] : s.id === 2 ? [0.073, 0.635, -0.755] : s.id === 3 ? [0.042, 0.807, -0.703] : [0.0262, 0.306, -0.208]
  const ed = Math.hypot(Math.abs(x) - eye[0], y - eye[1], z - eye[2]) / u
  const mz = Math.hypot(x, y - j.muzzle[1], z - j.muzzle[2]) / u
  let kind = 0
  const under = -n[1]
  if (s.id === 0) {
    set(L(128, 107, 84))
    mix(L(100, 80, 61), smooth(0.45, 0.95, n[1]) * 0.75)
    mix(L(148, 126, 101), smooth(-0.1, -0.5, n[1]) * 0.6)
    if (!head) {
      const belly = smooth(0.25, 0.75, under) * smooth(0.68, 0.58, y) * smooth(-0.38, -0.2, z)
      mix(L(228, 222, 210), belly)
      mix(L(228, 220, 206), smooth(0.1, 0.7, n[2]) * smooth(0.45, 0.62, z) * smooth(0.88, 0.8, y) * smooth(0.52, 0.66, y) * (Math.abs(x) < 0.09 ? 1 : 0.3))
      mix(L(226, 220, 208), smooth(1.0, 1.06, y - (z + 0.6) * -0.2) * smooth(-0.2, -0.75, n[2] + n[1] * 0.8))
      if (leg) {
        mix(L(140, 114, 86), 0.6)
        mix(L(214, 200, 178), smooth(-0.3, -0.9, n[0] * Math.sign(x)) * smooth(0.42, 0.6, y) * 0.8)
        mix(L(104, 78, 56), smooth(0.13, 0.03, y) * 0.4)
      }
      if (b === 10 || b === 11) mix(L(238, 234, 226), smooth(0.25, -0.35, n[2] * 0.8 + n[1] * 0.45) + smooth(0.02, 0.04, Math.abs(x)) * 0.4)
    } else {
      set(L(126, 100, 76))
      mix(L(92, 70, 52), smooth(0.4, 0.9, n[1]) * smooth(-0.92, -0.76, z) * 0.7)
      mix(L(196, 180, 158), smooth(0.03, 0.02, ed) * 0.55)
      mix(L(40, 30, 26), smooth(0.021, 0.017, ed) * 0.9)
      mix(L(222, 214, 200), smooth(0.2, 0.7, under) * smooth(-0.72, -0.82, z))
      mix(L(204, 194, 178), smooth(-0.885, -0.9, z) * smooth(-0.93, -0.915, z) * 0.8)
      mix(L(232, 226, 214), smooth(0.35, 0.8, under) * smooth(-0.82, -0.7, z))
    }
    if (mz < 0.05 && z < -0.925 && y > 1.066) {
      mix(L(26, 22, 21), 0.97)
      kind = 1
    }
  } else if (s.id === 1) {
    set(L(62, 48, 38))
    mix(L(92, 74, 58), smooth(0.35, 0.9, n[1]) * 0.75)
    mix(L(34, 27, 23), smooth(0.2, 0.7, under) * 0.7)
    if (leg) {
      set(L(66, 54, 44))
      mix(L(136, 122, 106), smooth(0.95, 0.7, y) * 0.75)
    }
    if (head) {
      set(L(76, 60, 47))
      mix(L(110, 94, 78), smooth(-1.5, -1.68, z) * 0.6)
      mix(L(38, 31, 27), smooth(0.05, 0.02, ed) * 0.6)
      mix(L(40, 32, 28), smooth(-1.72, -1.76, z) * 0.7)
    }
  } else if (s.id === 2) {
    set(L(108, 93, 76))
    mix(L(142, 126, 104), smooth(-0.25, 0.45, m) * 0.45)
    mix(L(82, 69, 56), smooth(0.05, -0.4, m) * 0.5)
    mix(L(52, 43, 36), smooth(0.62, 0.95, n[1]) * smooth(0.1, -0.35, z) * 0.9)
    mix(L(78, 66, 54), smooth(0.6, 0.95, n[1]) * 0.55)
    mix(L(66, 55, 46), smooth(0.2, 0.7, under) * 0.7)
    if (!head && !leg) {
      const back = j.hum[2] + 0.13 + (y - 0.55) * 0.12, front = j.pelvis[2] - 0.17 - (y - 0.55) * 0.2
      mix(L(58, 48, 40), Math.exp(-(((z - back) / 0.045) ** 2)) * smooth(0.72, 0.58, y) * 0.75)
      mix(L(58, 48, 40), Math.exp(-(((z - front) / 0.045) ** 2)) * smooth(0.68, 0.54, y) * 0.75)
    }
    if (leg) {
      mix(L(74, 62, 52), 0.35)
      mix(L(34, 29, 26), smooth(0.4, 0.22, y) * 0.92)
    }
    if (head) {
      set(L(104, 89, 72))
      mix(L(74, 61, 50), smooth(0.3, 0.8, n[1]) * 0.6)
      mix(L(168, 152, 128), smooth(0.64, 0.54, y) * smooth(-0.95, -0.84, z) * 0.6)
      mix(L(66, 55, 46), smooth(-0.88, -0.99, z) * 0.6)
      mix(L(150, 134, 112), smooth(0.05, 0.032, ed) * 0.55)
      mix(L(30, 25, 22), smooth(0.026, 0.014, ed) * 0.9)
      if (ear < 0.01 && y > 0.74) mix(L(58, 48, 41), 0.7)
    }
    if (z < -1.0 && y > 0.385) {
      mix(L(48, 38, 35), 0.92)
      mix(L(9, 7, 7), smooth(0.0135, 0.008, Math.hypot(Math.abs(x) - 0.0165, (y - 0.438) * 0.8)) * smooth(-1.004, -1.014, z))
      kind = 1
    }
  } else if (s.id === 3) {
    set(L(126, 115, 100))
    mix(L(52, 47, 43), smooth(0.05, 0.75, n[1]) * 0.9 * smooth(-0.35, 0.1, m + 0.2))
    mix(L(206, 196, 178), smooth(0.05, 0.6, under) * 0.8)
    mix(L(96, 86, 74), smooth(-0.15, 0.2, m) * smooth(-0.4, 0.5, n[1]) * 0.45)
    if (leg) mix(L(158, 140, 114), 0.75 * smooth(0.52, 0.3, y) + 0.1)
    if (b === 10 || b === 11) mix(L(44, 40, 38), smooth(0.42, 0.34, y) + smooth(0.3, 0.8, n[1]) * 0.3)
    if (head) {
      set(L(128, 116, 100))
      mix(L(84, 76, 68), smooth(0.3, 0.8, n[1]) * 0.6)
      mix(L(146, 118, 88), smooth(-0.66, -0.76, z) * smooth(0.2, 0.7, n[1]) * 0.7)
      mix(L(214, 204, 186), smooth(0.768, 0.742, y - (z + 0.7) * 0.12) * 0.72)
      mix(L(54, 46, 42), smooth(0.022, 0.009, ed) * 0.85)
      mix(L(196, 184, 164), smooth(0.02, 0.028, ed) * smooth(0.045, 0.03, ed) * smooth(0.81, 0.825, y) * 0.7)
      if (ear < 0.01 && y > 0.88) mix(L(118, 94, 72), 0.6)
    }
    if (z < -0.853 && y > 0.738) {
      mix(L(20, 18, 18), 0.97)
      kind = 1
    }
  } else {
    set(L(130, 111, 88))
    mix(L(82, 66, 50), smooth(0.2, 0.9, n[1]) * 0.6 * smooth(-0.3, 0.2, m + 0.1))
    mix(L(230, 224, 212), smooth(0.35, 0.8, under))
    if (leg) mix(L(168, 136, 100), 0.7)
    if (b === 10) mix(L(236, 232, 224), smooth(0.1, -0.4, n[1]))
    if (head) mix(L(186, 168, 142), smooth(0.022, 0.03, ed) * smooth(0.05, 0.034, ed) * 0.3)
    if (b >= 8 && b <= 9 && y > 0.42) mix(L(32, 27, 24), 0.9)
    if (z < -0.252 && y > 0.262) {
      mix(L(96, 78, 64), 0.6)
      kind = 0
    }
  }
  if ((b === 8 || b === 9) && s.id !== 4) {
    const inner = -(n[2] * 0.86 - n[0] * Math.sign(x) * 0.5)
    mix(s.id === 1 ? L(120, 104, 88) : s.id === 2 ? L(70, 58, 50) : L(214, 204, 188), smooth(0.2, 0.75, inner) * 0.75)
  }
  const f = 1 + 0.2 * m
  const v = kind ? 1 : [0.74, 0.8, 0.62, 0.78, 0.8][s.id]!
  return [c[0] * f * v, c[1] * f * v, c[2] * f * v, kind]
}
