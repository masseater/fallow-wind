import { Noise, Rng, clamp, hash2, lerp, smooth } from '../core/math.ts'

export const SIZE = 4096
export const HALF = SIZE / 2
export const HRES = 2049
export const MRES = 1025
export const MCELL = 4
export const FAR_RES = 1024
export const FAR_CELL = 16
export const FAR_HALF = (FAR_RES * FAR_CELL) / 2
export const DRY = -1000

export interface Trees {
  count: number
  data: Float32Array
  kind: Uint8Array
  cellStart: Uint32Array
}
export const TREE_STRIDE = 5
export const TCELL = 32
export const TCELLS = SIZE / TCELL
export const TREE_KINDS = ['spruceA', 'spruceB', 'spruceC', 'pineA', 'pineB', 'birchA', 'birchB', 'aspen', 'willow', 'sapling', 'snag'] as const

export interface Zone {
  kind: 'feed' | 'water' | 'rest'
  x: number
  z: number
  cover: number
}
export interface WorldData {
  seed: number
  height: Float32Array
  far: Float32Array
  water: Float32Array
  flow: Float32Array
  splat: Uint8Array
  detail: Uint8Array
  trees: Trees
  zones: Zone[]
  spawn: { x: number; z: number; yaw: number }
}

class Heap {
  k: Float32Array
  v: Int32Array
  n = 0
  constructor(cap: number) {
    this.k = new Float32Array(cap)
    this.v = new Int32Array(cap)
  }
  push(key: number, val: number) {
    const { k, v } = this
    let i = this.n++
    while (i > 0) {
      const p = (i - 1) >> 1
      if (k[p]! <= key) break
      k[i] = k[p]!
      v[i] = v[p]!
      i = p
    }
    k[i] = key
    v[i] = val
  }
  pop() {
    const { k, v } = this
    const out = v[0]!
    const key = k[--this.n]!, val = v[this.n]!
    let i = 0
    for (;;) {
      let c = i * 2 + 1
      if (c >= this.n) break
      if (c + 1 < this.n && k[c + 1]! < k[c]!) c++
      if (k[c]! >= key) break
      k[i] = k[c]!
      v[i] = v[c]!
      i = c
    }
    k[i] = key
    v[i] = val
    return out
  }
}

const DX = [1, 1, 0, -1, -1, -1, 0, 1]
const DY = [0, 1, 1, 1, 0, -1, -1, -1]

const drain = (h: Float32Array, n: number, cell: number, sea: (i: number) => boolean) => {
  const N = n * n
  const recv = new Int32Array(N).fill(-1)
  const order = new Int32Array(N)
  const filled = new Float32Array(N)
  const seen = new Uint8Array(N)
  const heap = new Heap(N)
  for (let i = 0; i < N; i++) {
    const x = i % n, y = (i / n) | 0
    if (x === 0 || y === 0 || x === n - 1 || y === n - 1 || sea(i)) {
      seen[i] = 1
      filled[i] = h[i]!
      recv[i] = i
      heap.push(h[i]!, i)
    }
  }
  let o = 0
  while (heap.n) {
    const i = heap.pop()
    order[o++] = i
    const x = i % n, y = (i / n) | 0
    for (let d = 0; d < 8; d++) {
      const X = x + DX[d]!, Y = y + DY[d]!
      if (X < 0 || Y < 0 || X >= n || Y >= n) continue
      const j = Y * n + X
      if (seen[j]) continue
      seen[j] = 1
      filled[j] = Math.max(h[j]!, filled[i]! + 1e-4)
      recv[j] = i
      heap.push(filled[j]!, j)
    }
  }
  for (let q = 0; q < N; q++) {
    const i = order[q]!
    if (recv[i] === i) continue
    const x = i % n, y = (i / n) | 0
    let best = -1, bs = 0
    for (let d = 0; d < 8; d++) {
      const X = x + DX[d]!, Y = y + DY[d]!
      if (X < 0 || Y < 0 || X >= n || Y >= n) continue
      const j = Y * n + X
      const s = (filled[i]! - filled[j]!) / (d & 1 ? 1.4142 : 1)
      if (s > bs) {
        bs = s
        best = j
      }
    }
    if (best >= 0) recv[i] = best
  }
  const acc = new Float32Array(N).fill(cell * cell)
  for (let q = N - 1; q >= 0; q--) {
    const i = order[q]!
    if (recv[i] !== i) acc[recv[i]!]! += acc[i]!
  }
  return { recv, order, filled, acc }
}

const sampleGrid = (g: Float32Array, n: number, fx: number, fy: number) => {
  fx = clamp(fx, 0, n - 1.001)
  fy = clamp(fy, 0, n - 1.001)
  const x = fx | 0, y = fy | 0
  const u = fx - x, v = fy - y
  const i = y * n + x
  return (g[i]! * (1 - u) + g[i + 1]! * u) * (1 - v) + (g[i + n]! * (1 - u) + g[i + n + 1]! * u) * v
}
const cubic = (t: number): [number, number, number, number] => {
  const t2 = t * t, t3 = t2 * t
  return [(1 - 3 * t + 3 * t2 - t3) / 6, (4 - 6 * t2 + 3 * t3) / 6, (1 + 3 * t + 3 * t2 - 3 * t3) / 6, t3 / 6]
}
export const sampleCubic = (g: Float32Array, n: number, fx: number, fy: number) => {
  fx = clamp(fx, 1, n - 2.001)
  fy = clamp(fy, 1, n - 2.001)
  const x = fx | 0, y = fy | 0
  const a = cubic(fx - x), b = cubic(fy - y)
  let s = 0
  for (let j = 0; j < 4; j++) {
    const r = (y + j - 1) * n + x - 1
    s += b[j]! * (a[0] * g[r]! + a[1] * g[r + 1]! + a[2] * g[r + 2]! + a[3] * g[r + 3]!)
  }
  return s
}

const blur = (g: Float32Array, n: number, r: number) => {
  const t = new Float32Array(g.length)
  const w = 2 * r + 1
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < n; y++) {
      let s = 0
      for (let k = -r; k <= r; k++) s += g[y * n + clamp(k, 0, n - 1)]!
      for (let x = 0; x < n; x++) {
        t[y * n + x] = s / w
        s += g[y * n + Math.min(n - 1, x + r + 1)]! - g[y * n + Math.max(0, x - r)]!
      }
    }
    for (let x = 0; x < n; x++) {
      let s = 0
      for (let k = -r; k <= r; k++) s += t[clamp(k, 0, n - 1) * n + x]!
      for (let y = 0; y < n; y++) {
        g[y * n + x] = s / w
        s += t[Math.min(n - 1, y + r + 1) * n + x]! - t[Math.max(0, y - r) * n + x]!
      }
    }
  }
  return g
}

export const generateWorld = (seed: number, progress: (t: number, what: string) => void = () => {}): WorldData => {
  const rng = new Rng(seed)
  const n1 = new Noise(seed), n2 = new Noise(seed + 101), n3 = new Noise(seed + 202)
  const ang = rng.range(-0.5, 0.5)
  const ca = Math.cos(ang), sa = Math.sin(ang)

  const macro = (x: number, z: number) => {
    const wx = x + 420 * n1.fbm(x / 1700, z / 1700, 3), wz = z + 420 * n2.fbm(x / 1700, z / 1700, 3)
    const v = (-wx * sa + wz * ca) / 2048 + 0.13 * n3.fbm(x / 520, z / 520, 3)
    const up = smooth(0.62, -1.15, v)
    const ridge = n1.ridged(wx / 1900 + 3.1, wz / 1900 + 1.7, 4, 0.5)
    const roll = n2.fbm(wx / 620, wz / 620, 4)
    const far = smooth(1.35, 2.6, Math.hypot(x, z) / 2048)
    const south = smooth(0.7, 1.05, v)
    let h = -26 + 44 * smooth(1.02, 0.55, v) + 300 * Math.pow(up, 1.7) * (0.45 + 0.75 * ridge) + roll * (19 + 30 * up)
    h += far * (1 - south) * (110 * ridge + 40) + far * south * (120 * Math.pow(ridge, 2) - 16)
    return h
  }

  progress(0.02, 'terrain')
  const CN = 513, CC = 16, CH = (CN - 1) * CC / 2
  let ch = new Float32Array(CN * CN)
  const uplift = new Float32Array(CN * CN)
  for (let y = 0; y < CN; y++)
    for (let x = 0; x < CN; x++) {
      const X = x * CC - CH, Z = y * CC - CH
      const m = macro(X, Z)
      const i = y * CN + x
      uplift[i] = Math.max(0, m)
      ch[i] = m + 8 * n3.fbm(X / 210, Z / 210, 3)
    }
  const isSea = (i: number) => ch[i]! < -1
  const STEPS = 22
  for (let s = 0; s < STEPS; s++) {
    const { recv, order, acc, filled } = drain(ch, CN, CC, isSea)
    if (s === 0) ch = filled.slice()
    for (let q = 0; q < order.length; q++) {
      const i = order[q]!, r = recv[i]!
      if (r === i) continue
      const dist = i % CN !== r % CN && ((i / CN) | 0) !== ((r / CN) | 0) ? CC * 1.4142 : CC
      const k = (0.02 * Math.sqrt(acc[i]!)) / dist
      const target = ch[i]! + (uplift[i]! - ch[i]!) * 0.05 + 0.35 * smooth(20, 200, uplift[i]!)
      ch[i] = (target + k * ch[r]!) / (1 + k)
    }
    const c0 = ch.slice()
    for (let y = 1; y < CN - 1; y++)
      for (let x = 1; x < CN - 1; x++) {
        const i = y * CN + x
        ch[i] = c0[i]! + 0.1 * (c0[i - 1]! + c0[i + 1]! + c0[i - CN]! + c0[i + CN]! - 4 * c0[i]!)
      }
    progress(0.02 + (0.38 * (s + 1)) / STEPS, 'terrain')
  }
  const coarse = drain(ch, CN, CC, isSea)

  const M = MRES
  const h = new Float32Array(M * M)
  for (let y = 0; y < M; y++)
    for (let x = 0; x < M; x++) {
      const X = x * MCELL - HALF, Z = y * MCELL - HALF
      let v = sampleCubic(ch, CN, (X + CH) / CC, (Z + CH) / CC)
      const hi = smooth(90, 220, v)
      const s = Math.abs(sampleCubic(ch, CN, (X + CH) / CC + 0.7, (Z + CH) / CC) - v) + Math.abs(sampleCubic(ch, CN, (X + CH) / CC, (Z + CH) / CC + 0.7) - v)
      const steep = smooth(3, 12, s)
      v += n3.fbm(X / 60, Z / 60, 4) * (0.9 + 2.5 * hi + 5 * steep)
      v += (n1.ridged(X / 85, Z / 85, 4) - 0.45) * (3 * hi + 11 * steep)
      v += smooth(75, 185, v) * (52 * Math.pow(n2.ridged(X / 330 + 0.25 * n3.get(X / 120, Z / 120), Z / 330, 4), 1.4) - 17)
      h[y * M + x] = v
    }
  progress(0.46, 'rivers')

  const fine = drain(h, M, MCELL, (i) => h[i]! < -1)
  const cAcc = (x: number, z: number) => coarse.acc[Math.round((z + CH) / CC) * CN + Math.round((x + CH) / CC)]!
  for (let i = 0; i < M * M; i++) {
    const x = i % M, y = (i / M) | 0
    if (x === 0 || y === 0 || x === M - 1 || y === M - 1) continue
    if (x === 1 || y === 1 || x === M - 2 || y === M - 2) {
      const extra = cAcc(x * MCELL - HALF, y * MCELL - HALF)
      if (extra < 5e5 || fine.recv[i] === i) continue
      let j = i, guard = 0
      while (fine.recv[j] !== j && guard++ < 4000) {
        fine.acc[j]! += extra
        j = fine.recv[j]!
      }
    }
  }

  const water = new Float32Array(M * M).fill(DRY)
  const flow = new Float32Array(M * M * 2)
  const pond = new Float32Array(M * M)
  const label = new Int32Array(M * M)
  let nl = 0
  const stack: number[] = []
  for (let i = 0; i < M * M; i++) {
    if (label[i] || fine.filled[i]! - h[i]! < 0.25) continue
    nl++
    const cells: number[] = []
    let deep = 0
    stack.push(i)
    label[i] = nl
    while (stack.length) {
      const c = stack.pop()!
      cells.push(c)
      deep = Math.max(deep, fine.filled[c]! - h[c]!)
      for (const d of [1, -1, M, -M]) {
        const j = c + d
        if (j < 0 || j >= M * M || label[j] || fine.filled[j]! - h[j]! < 0.25) continue
        label[j] = nl
        stack.push(j)
      }
    }
    const keep = cells.length > 60 && deep > 0.9
    let lv = Infinity
    for (const c of cells) lv = Math.min(lv, fine.filled[c]!)
    for (const c of cells) {
      if (keep) {
        pond[c] = 1
        water[c] = lv - 0.05
      } else h[c] = Math.max(h[c]!, fine.filled[c]! - 0.12)
    }
  }
  for (let i = 0; i < M * M; i++) if (h[i]! < 0) water[i] = Math.max(water[i]!, 0)

  const RIVER = 5.5e5
  const starts: number[] = []
  const inflow = new Uint8Array(M * M)
  for (let i = 0; i < M * M; i++) if (fine.acc[i]! > RIVER && fine.recv[i] !== i) inflow[fine.recv[i]!] = 1
  for (let i = 0; i < M * M; i++) if (fine.acc[i]! > RIVER && !inflow[i] && fine.recv[i] !== i) starts.push(i)
  starts.sort((a, b) => fine.filled[b]! - fine.filled[a]!)
  const used = new Uint8Array(M * M)
  const rivers: { x: number; z: number; w: number; l: number }[][] = []
  for (const s of starts) {
    const path: number[] = []
    let i = s
    while (true) {
      path.push(i)
      if (used[i] || fine.recv[i] === i || h[i]! < -1.5) break
      used[i] = 1
      i = fine.recv[i]!
    }
    if (path.length < 24) continue
    let pts = path.filter((_, k) => k % 3 === 0 || k === path.length - 1).map((c) => ({
      x: (c % M) * MCELL - HALF,
      z: ((c / M) | 0) * MCELL - HALF,
      w: clamp(1.1 + 1.55 * Math.sqrt(fine.acc[c]! / 1e6), 1.6, 9),
      l: Math.max(0, fine.filled[c]!),
    }))
    for (let k = 0; k < 3; k++) {
      const q = pts
      pts = q.map((p, j) => {
        const a = q[Math.max(0, j - 1)]!, b = q[Math.min(q.length - 1, j + 1)]!
        const e = j === 0 || j === q.length - 1
        return e ? p : { x: (a.x + 2 * p.x + b.x) / 4, z: (a.z + 2 * p.z + b.z) / 4, w: p.w, l: (a.l + 2 * p.l + b.l) / 4 }
      })
    }
    let m = Infinity
    for (const p of pts) {
      m = Math.min(m, p.l)
      p.l = m
    }
    rivers.push(pts)
  }
  const rdist = new Float32Array(M * M).fill(1e3)
  const h0 = h.slice()
  for (const pts of rivers)
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k]!, b = pts[k + 1]!
      const R = 26 + a.w * 2.4
      const x0 = Math.floor((Math.min(a.x, b.x) - R + HALF) / MCELL), x1 = Math.ceil((Math.max(a.x, b.x) + R + HALF) / MCELL)
      const y0 = Math.floor((Math.min(a.z, b.z) - R + HALF) / MCELL), y1 = Math.ceil((Math.max(a.z, b.z) + R + HALF) / MCELL)
      const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1, L = Math.sqrt(L2)
      for (let y = Math.max(0, y0); y <= Math.min(M - 1, y1); y++)
        for (let x = Math.max(0, x0); x <= Math.min(M - 1, x1); x++) {
          const X = x * MCELL - HALF, Z = y * MCELL - HALF
          const t = clamp(((X - a.x) * dx + (Z - a.z) * dz) / L2)
          const wob = 1 + 0.35 * n2.get(X / 23, Z / 23)
          const d = Math.hypot(X - a.x - dx * t, Z - a.z - dz * t) / wob
          const i = y * M + x
          if (d > R || d >= rdist[i]!) continue
          rdist[i] = d
          const w = lerp(a.w, b.w, t), l = lerp(a.l, b.l, t) - 0.35
          const depth = 0.5 + w * 0.13
          const bank = d < w ? l - depth * (1 - Math.pow(d / w, 2.2)) : l + Math.pow((d - w) / 9, 1.35) * 2.3
          const old = h0[i]!
          h[i] = pond[i] ? Math.min(old, l - depth) : lerp(bank, Math.min(old, bank + 40), smooth(w * 0.9 + 4, R, d))
          if (h[i]! > old && d > w + 6) h[i] = lerp(h[i]!, old, 0.8)
          if (!pond[i] && d < w + 9) {
            water[i] = Math.max(l, 0)
            const fall = clamp(1 - d / (w + 2))
            flow[i * 2] = (dx / L) * fall
            flow[i * 2 + 1] = (dz / L) * fall
          }
        }
    }
  {
    const w0 = water.slice()
    for (let it = 0; it < 3; it++) {
      const src = water.slice()
      for (let y = 1; y < M - 1; y++)
        for (let x = 1; x < M - 1; x++) {
          const i = y * M + x
          if (src[i]! > DRY) continue
          let m = DRY
          for (let d = 0; d < 8; d++) m = Math.max(m, src[i + DX[d]! + DY[d]! * M]!)
          if (m > DRY) water[i] = m
        }
    }
    for (let i = 0; i < M * M; i++) if (w0[i]! === DRY && water[i]! > h[i]! - 0.02) h[i] = water[i]! + 0.08
  }
  progress(0.6, 'moisture')

  const hand = new Float32Array(M * M)
  const wdist = new Float32Array(M * M).fill(1e4)
  {
    const heap = new Heap(M * M * 9)
    const src = new Int32Array(M * M)
    for (let i = 0; i < M * M; i++)
      if (water[i]! > h[i]!) {
        wdist[i] = 0
        src[i] = i
        heap.push(0, i)
      }
    while (heap.n) {
      const i = heap.pop()
      const x = i % M, y = (i / M) | 0
      const d0 = wdist[i]!
      if (d0 > 500) break
      for (let d = 0; d < 8; d++) {
        const X = x + DX[d]!, Y = y + DY[d]!
        if (X < 0 || Y < 0 || X >= M || Y >= M) continue
        const j = Y * M + X
        const nd = d0 + (d & 1 ? 5.657 : 4)
        if (nd < wdist[j]! - 0.01) {
          wdist[j] = nd
          src[j] = src[i]!
          heap.push(nd, j)
        }
      }
    }
    for (let i = 0; i < M * M; i++) hand[i] = wdist[i]! < 500 ? Math.max(0, h[i]! - water[src[i]!]!) : 40
  }

  const slope = new Float32Array(M * M)
  const forest = new Float32Array(M * M)
  const splat = new Uint8Array(M * M * 4)
  const detail = new Uint8Array(M * M * 4)
  const wetland = new Float32Array(M * M)
  const rockA = new Float32Array(M * M)
  for (let y = 0; y < M; y++)
    for (let x = 0; x < M; x++) {
      const i = y * M + x
      const X = x * MCELL - HALF, Z = y * MCELL - HALF
      const xl = Math.max(0, x - 1), xr = Math.min(M - 1, x + 1), yu = Math.max(0, y - 1), yd = Math.min(M - 1, y + 1)
      const gx = (h[y * M + xr]! - h[y * M + xl]!) / ((xr - xl) * MCELL), gz = (h[yd * M + x]! - h[yu * M + x]!) / ((yd - yu) * MCELL)
      const s = Math.hypot(gx, gz)
      slope[i] = s
      const south = clamp(0.5 - gz * 0.9)
      const big = n2.fbm(X / 420, Z / 420, 3), mid = n3.fbm(X / 95, Z / 95, 3), sm = n1.fbm(X / 26, Z / 26, 2)
      const near = Math.exp(-hand[i]! / 5) * Math.exp(-wdist[i]! / 190)
      const moist = clamp(0.3 + 0.75 * near + 0.05 * Math.log10(fine.acc[i]! / 16) - 0.16 * (south - 0.5) + 0.16 * mid - 0.3 * smooth(0.3, 0.9, s))
      const alt = h[i]! + 26 * mid + 40 * big
      const treeline = 1 - smooth(150, 212, alt)
      const at = (a: number, b: number) => h[clamp(y + b, 0, M - 1) * M + clamp(x + a, 0, M - 1)]!
      const crest = smooth(0.3, 2.6, h[i]! - (at(6, 0) + at(-6, 0) + at(0, 6) + at(0, -6)) / 4 + sm * 1.6) * smooth(135, 185, h[i]!)
      const rock = clamp(0.95 * crest + smooth(0.52, 0.82, s + 0.2 * mid + 0.1 * sm) + 0.95 * smooth(0.16, 0.36, s + sm * 0.3 + mid * 0.12) * (1 - treeline))
      const wet = smooth(0.62, 0.78, moist + 0.1 * mid) * smooth(0.13, 0.05, s) * smooth(0.02, 0.24, big + 0.17 + 0.5 * near * smooth(260, 60, Math.abs(X * 0.6 + Z * 0.8 + 300)))
      let f = smooth(-0.12, 0.13, big * 0.85 + mid * 0.55 + 0.1 * (moist - 0.4) + 0.4 * smooth(0.2, 0.5, s) + 0.075)
      f *= treeline * (1 - rock * 0.8) * (1 - wet * 0.93)
      if (water[i]! > h[i]! - 0.15) f = 0
      f *= smooth(3, 9, wdist[i]!)
      forest[i] = f
      wetland[i] = wet
      rockA[i] = rock
      splat[i * 4 + 1] = moist * 255
      splat[i * 4 + 2] = rock * 255
      splat[i * 4 + 3] = wet * 255
      const heath = smooth(-0.05, 0.25, n1.fbm(X / 140 + 9, Z / 140, 3)) * (1 - wet) * smooth(0.6, 0.3, moist)
      detail[i * 4] = heath * 255
      detail[i * 4 + 1] = clamp(smooth(9, 1, wdist[i]!) * (1 - wet * 0.7)) * 255
    }
  progress(0.72, 'forest')

  const spot = 3.5
  const TN = Math.floor(SIZE / spot)
  const cap = 420000
  const td = new Float32Array(cap * TREE_STRIDE)
  const tk = new Uint8Array(cap)
  let tc = 0
  const canopy = new Float32Array(M * M)
  for (let y = 0; y < TN; y++)
    for (let x = 0; x < TN; x++) {
      const r0 = hash2(x, y, seed)
      const X = (x + 0.12 + 0.76 * hash2(x, y, seed + 1)) * spot - HALF
      const Z = (y + 0.12 + 0.76 * hash2(x, y, seed + 2)) * spot - HALF
      const gi = Math.round((Z + HALF) / MCELL) * M + Math.round((X + HALF) / MCELL)
      const f = forest[gi]!, wt = wetland[gi]!
      const moist = splat[gi * 4 + 1]! / 255
      const near = wdist[gi]!
      if (water[gi]! > h[gi]! - 0.12) continue
      const clump = n2.fbm(X / 17, Z / 17, 2)
      let p = f * f * 0.4 * (0.75 + 0.9 * clump) + f * 0.03
      const lone = (1 - f) * (1 - rockA[gi]!) * (1 - wt)
      p += lone * 0.0035 * (h[gi]! < 190 ? 1 : 0.2)
      p += rockA[gi]! * (1 - f) * smooth(235, 150, h[gi]!) * smooth(1.1, 0.5, slope[gi]!) * smooth(-0.02, 0.2, n3.fbm(X / 70 + 11, Z / 70, 2) + clump * 0.5) * 0.085
      const wil = smooth(24, 5, near) * smooth(2, 5, near) * 0.07 + wt * 0.012
      let kind = -1
      const r1 = hash2(x, y, seed + 3), r2 = hash2(x, y, seed + 4)
      if (r0 < p) {
        const bl = smooth(-0.02, 0.22, n3.fbm(X / 150 + 40, Z / 150, 3) + 0.25 * (moist - 0.4))
        const pn = smooth(-0.05, 0.2, n1.fbm(X / 260 - 20, Z / 260, 2) - 0.6 * (moist - 0.38))
        const edge = 1 - smooth(0.35, 0.8, f)
        if (r1 < 0.022) kind = 10
        else if (r1 < 0.022 + 0.75 * bl * (0.4 + 0.6 * edge) + 0.05) kind = r2 < 0.4 ? 5 : r2 < 0.72 ? 6 : 7
        else if (r2 < pn * 0.85) kind = r1 < 0.6 ? 3 : 4
        else kind = r2 < 0.75 ? (r1 < 0.62 ? 0 : 1) : r1 < 0.85 ? 2 : 9
      } else if (r0 < p + wil) kind = 8
      else if (r0 < p + wil + f * 0.05 + (1 - Math.abs(f - 0.4) * 2) * 0.012) kind = 9
      if (kind < 0 || tc >= cap) continue
      const g = hash2(x, y, seed + 5)
      let sc = 0.72 + 0.5 * g * g + 0.16 * clump
      sc *= 1 - 0.45 * smooth(110, 205, h[gi]!) * (kind < 9 ? 1 : 0.3)
      if (kind === 9) sc = 0.5 + g * 0.9
      if (lone > 0.8) sc *= 1.08
      const o = tc * TREE_STRIDE
      td[o] = X
      td[o + 1] = 0
      td[o + 2] = Z
      td[o + 3] = sc
      td[o + 4] = hash2(x, y, seed + 6) * Math.PI * 2
      tk[tc] = kind
      tc++
      if (kind !== 9 && kind !== 10 && kind !== 8) {
        const cx = Math.round((X + HALF) / MCELL), cy = Math.round((Z + HALF) / MCELL)
        canopy[cy * M + cx]! += kind >= 5 ? 0.9 : 1.15
      }
    }
  blur(canopy, M, 1)
  for (let i = 0; i < M * M; i++) splat[i * 4] = clamp(canopy[i]! * 2.6) * 255

  const height = new Float32Array(HRES * HRES)
  for (let y = 0; y < HRES; y++)
    for (let x = 0; x < HRES; x++) {
      const v = sampleCubic(h, M, x / 2, y / 2)
      const i = (y >> 1) * M + (x >> 1)
      const wt = water[i]!
      const near = clamp((v - wt) / 1.2)
      const X = x * 2 - HALF, Z = y * 2 - HALF
      const r = rockA[i]!
      const bed = 5.5 + 2 * n3.get(X / 310, Z / 310)
      const u = (v + 0.22 * X * ca + 0.13 * Z + 3.4 * n2.fbm(X / 47, Z / 47, 3)) / bed
      const fu = u - Math.floor(u)
      const crag = near * r * smooth(-0.16, 0.12, n3.fbm(X / 70 + 11, Z / 70, 3)) * smooth(0.08, 0.3, slope[i]!)
      height[y * HRES + x] = v + crag * bed * 0.85 * (smooth(0.3, 0.62, fu) - fu) + near * (n1.fbm(X / 11, Z / 11, 3) * (0.42 + 2.3 * r) + r * 2.6 * (n2.ridged(X / 24, Z / 24, 3) - 0.4))
    }

  const cells = TCELLS * TCELLS
  const cellStart = new Uint32Array(cells + 1)
  const cellOf = (i: number) => Math.min(TCELLS - 1, ((td[i * TREE_STRIDE + 2]! + HALF) / TCELL) | 0) * TCELLS + Math.min(TCELLS - 1, ((td[i * TREE_STRIDE]! + HALF) / TCELL) | 0)
  for (let i = 0; i < tc; i++) cellStart[cellOf(i) + 1]!++
  for (let i = 0; i < cells; i++) cellStart[i + 1]! += cellStart[i]!
  const fillp = cellStart.slice()
  const data = new Float32Array(tc * TREE_STRIDE)
  const kind = new Uint8Array(tc)
  for (let i = 0; i < tc; i++) {
    const j = fillp[cellOf(i)]!++
    data.set(td.subarray(i * TREE_STRIDE, i * TREE_STRIDE + TREE_STRIDE), j * TREE_STRIDE)
    data[j * TREE_STRIDE + 1] = sampleCubic(height, HRES, (td[i * TREE_STRIDE]! + HALF) / 2, (td[i * TREE_STRIDE + 2]! + HALF) / 2)
    kind[j] = tk[i]!
  }
  progress(0.86, 'distance')

  const far = new Float32Array(FAR_RES * FAR_RES)
  for (let y = 0; y < FAR_RES; y++)
    for (let x = 0; x < FAR_RES; x++) {
      const X = x * FAR_CELL - FAR_HALF, Z = y * FAR_CELL - FAR_HALF
      const e = Math.max(Math.abs(X), Math.abs(Z))
      const inC = smooth(CH - 40, CH - 700, e)
      let v = 0
      if (inC < 1) {
        const m = macro(X, Z)
        v = m + (n1.ridged(X / 700, Z / 700, 5) - 0.4) * 130 * smooth(20, 200, m) + 10 * n3.fbm(X / 210, Z / 210, 3)
      }
      if (inC > 0) v = lerp(v, sampleGrid(ch, CN, (X + CH) / CC, (Z + CH) / CC), inC)
      if (e < HALF - 8) v = sampleGrid(h, M, (X + HALF) / MCELL, (Z + HALF) / MCELL) - 0.5
      far[y * FAR_RES + x] = v
    }

  progress(0.93, 'wildlife')
  const zones: Zone[] = []
  const tryZone = (k: Zone['kind'], score: (i: number) => number, count: number, gap: number) => {
    const c: { s: number; x: number; z: number; f: number }[] = []
    for (let q = 0; q < 9000; q++) {
      const X = rng.range(-HALF + 160, HALF - 160), Z = rng.range(-HALF + 160, HALF - 160)
      const i = Math.round((Z + HALF) / MCELL) * M + Math.round((X + HALF) / MCELL)
      if (water[i]! > h[i]! - 0.1 || slope[i]! > 0.42) continue
      const s = score(i)
      if (s > 0.2) c.push({ s: s + rng.next() * 0.25, x: X, z: Z, f: forest[i]! })
    }
    c.sort((a, b) => b.s - a.s)
    for (const o of c) {
      if (count <= 0) break
      if (zones.some((z) => z.kind === k && Math.hypot(z.x - o.x, z.z - o.z) < gap)) continue
      zones.push({ kind: k, x: o.x, z: o.z, cover: o.f })
      count--
    }
  }
  tryZone('feed', (i) => (1 - forest[i]!) * (1 - rockA[i]!) * (0.4 + splat[i * 4 + 1]! / 255) * (1 - 0.5 * wetland[i]!), 60, 230)
  tryZone('water', (i) => smooth(26, 7, wdist[i]!) * smooth(0.35, 0.1, slope[i]!), 44, 260)
  tryZone('rest', (i) => forest[i]! * smooth(0.36, 0.1, slope[i]!), 60, 230)

  let spawn = { x: 0, z: 0, yaw: 0 }, bs = -1e9
  for (const a of zones) {
    if (a.kind !== 'feed') continue
    const dW = Math.min(...zones.filter((z) => z.kind === 'water').map((z) => Math.hypot(z.x - a.x, z.z - a.z)))
    const dR = Math.min(...zones.filter((z) => z.kind === 'rest').map((z) => Math.hypot(z.x - a.x, z.z - a.z)))
    const s = -Math.abs(dW - 200) - Math.abs(dR - 160) - 0.25 * Math.hypot(a.x, a.z)
    if (s > bs) {
      bs = s
      spawn = { x: a.x, z: a.z, yaw: 0 }
    }
  }
  progress(1, 'ready')
  return { seed, height, far, water, flow, splat, detail, trees: { count: tc, data, kind, cellStart }, zones, spawn }
}
