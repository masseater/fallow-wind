import { lerp } from './math.ts'
export type Vec = [number, number, number]
export type Sdf = (x: number, y: number, z: number) => number
const EDGES: [number, number][] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]
export const smin = (a: number, b: number, k: number) => {
  const q = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - q * q * k * 0.25
}
export const cone = (p: readonly number[], a: readonly number[], b: readonly number[], ra: number, rb: number) => {
  const bx = b[0]! - a[0]!, by = b[1]! - a[1]!, bz = b[2]! - a[2]!, px = p[0]! - a[0]!, py = p[1]! - a[1]!, pz = p[2]! - a[2]!
  const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1e-9)))
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - ra - (rb - ra) * t
}
export const nets = (f: Sdf, bb: readonly number[], h: number, project = 1) => {
  const n = [0, 1, 2].map((a) => Math.ceil((bb[a * 2 + 1]! - bb[a * 2]!) / h) + 1) as Vec
  const g = new Float32Array(n[0] * n[1] * n[2]), vid = new Int32Array(g.length).fill(-1)
  const at = (x: number, y: number, z: number) => (z * n[1] + y) * n[0] + x
  for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; ) {
    const d = f(bb[0]! + x * h, bb[2]! + y * h, bb[4]! + z * h)
    const skip = Math.max(1, Math.floor((Math.abs(d) * 0.75) / h))
    for (let k = 0; k < skip && x < n[0]; k++, x++) g[at(x, y, z)] = d
  }
  const pos: number[] = [], nor: number[] = [], idx: number[] = []
  const e = h * 0.25
  for (let z = 0; z < n[2] - 1; z++) for (let y = 0; y < n[1] - 1; y++) for (let x = 0; x < n[0] - 1; x++) {
    const o = at(x, y, z), r = n[0], s = n[0] * n[1]
    const v = [g[o]!, g[o + 1]!, g[o + r]!, g[o + r + 1]!, g[o + s]!, g[o + s + 1]!, g[o + s + r]!, g[o + s + r + 1]!]
    let m = 0
    for (const q of v) if (q < 0) m++
    if (m === 0 || m === 8) continue
    let sx = 0, sy = 0, sz = 0, k = 0
    for (const [a, b] of EDGES) {
      const va = v[a]!, vb = v[b]!
      if (va < 0 === vb < 0) continue
      const t = va / (va - vb)
      sx += lerp(a & 1, b & 1, t)
      sy += lerp((a >> 1) & 1, (b >> 1) & 1, t)
      sz += lerp(a >> 2, b >> 2, t)
      k++
    }
    vid[o] = pos.length / 3
    let X = bb[0]! + (x + sx / k) * h, Y = bb[2]! + (y + sy / k) * h, Z = bb[4]! + (z + sz / k) * h
    let N: Vec = [0, 1, 0]
    for (let it = 0; it <= project; it++) {
      const a = f(X + e, Y, Z) - f(X - e, Y, Z), b = f(X, Y + e, Z) - f(X, Y - e, Z), c = f(X, Y, Z + e) - f(X, Y, Z - e)
      const l = Math.hypot(a, b, c) || 1
      N = [a / l, b / l, c / l]
      if (it < project) {
        const d = Math.max(-h * 0.4, Math.min(h * 0.4, f(X, Y, Z)))
        X -= N[0] * d
        Y -= N[1] * d
        Z -= N[2] * d
      }
    }
    pos.push(X, Y, Z)
    nor.push(...N)
  }
  const q = (b: boolean, i: number, j: number, k: number, l: number) => {
    if (i < 0 || j < 0 || k < 0 || l < 0) return
    if (b) idx.push(i, j, k, i, k, l)
    else idx.push(i, k, j, i, l, k)
  }
  for (let z = 1; z < n[2] - 1; z++) for (let y = 1; y < n[1] - 1; y++) for (let x = 1; x < n[0] - 1; x++) {
    const a = g[at(x, y, z)]! < 0
    if (a !== g[at(x + 1, y, z)]! < 0) q(a, vid[at(x, y - 1, z - 1)]!, vid[at(x, y, z - 1)]!, vid[at(x, y, z)]!, vid[at(x, y - 1, z)]!)
    if (a !== g[at(x, y + 1, z)]! < 0) q(a, vid[at(x - 1, y, z - 1)]!, vid[at(x - 1, y, z)]!, vid[at(x, y, z)]!, vid[at(x, y, z - 1)]!)
    if (a !== g[at(x, y, z + 1)]! < 0) q(a, vid[at(x - 1, y - 1, z)]!, vid[at(x, y - 1, z)]!, vid[at(x, y, z)]!, vid[at(x - 1, y, z)]!)
  }
  return { pos, nor, idx }
}
