import * as THREE from 'three/webgpu'
import { Rng } from '../core/math.ts'

export type V3 = [number, number, number]
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const add = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s]
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
export const mixv = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
export const rotAxis = (v: V3, k: V3, a: number): V3 => {
  const c = Math.cos(a), s = Math.sin(a), d = dot(v, k) * (1 - c), x = cross(k, v)
  return [v[0] * c + x[0] * s + k[0] * d, v[1] * c + x[1] * s + k[1] * d, v[2] * c + x[2] * s + k[2] * d]
}
export const srgb = (r: number, g: number, b: number): V3 => {
  const f = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
  return [f(r / 255), f(g / 255), f(b / 255)]
}

export class MeshBuilder {
  p: number[] = []
  n: number[] = []
  c: number[] = []
  uv: number[] = []
  f: number[] = []
  i: number[] = []
  get count() {
    return this.p.length / 3
  }
  v(p: V3, n: V3, c: V3, u = 0, w = 0, flex: V3 = [0, 0, 0]) {
    this.p.push(p[0], p[1], p[2])
    this.n.push(n[0], n[1], n[2])
    this.c.push(c[0], c[1], c[2])
    this.uv.push(u, w)
    this.f.push(flex[0], flex[1], flex[2])
    return this.count - 1
  }
  tri(a: number, b: number, c: number) {
    this.i.push(a, b, c)
  }
  quad(a: number, b: number, c: number, d: number) {
    this.i.push(a, b, c, a, c, d)
  }
  tube(path: V3[], rad: number[], sides: number, col: (t: number, a: number) => V3, flex?: (t: number) => V3, vScale = 1, uScale = 1) {
    const base = this.count
    let u: V3 = [1, 0, 0]
    let len = 0
    for (let k = 0; k < path.length; k++) {
      const a = path[Math.max(0, k - 1)]!, b = path[Math.min(path.length - 1, k + 1)]!
      const d = norm(sub(b, a))
      if (Math.abs(dot(d, u)) > 0.95) u = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1]
      u = norm(add(u, d, -dot(u, d)))
      const w = cross(d, u)
      if (k) len += Math.hypot(...sub(path[k]!, path[k - 1]!))
      const t = k / (path.length - 1)
      for (let s = 0; s <= sides; s++) {
        const q = (s / sides) * Math.PI * 2
        const nn = add([u[0] * Math.cos(q), u[1] * Math.cos(q), u[2] * Math.cos(q)], w, Math.sin(q))
        this.v(add(path[k]!, nn, rad[k]!), nn, col(t, q), (s / sides) * uScale, len * vScale, flex?.(t))
      }
    }
    for (let k = 0; k + 1 < path.length; k++)
      for (let s = 0; s < sides; s++) {
        const a = base + k * (sides + 1) + s
        this.quad(a, a + 1, a + sides + 2, a + sides + 1)
      }
  }
  leaf(o: V3, dir: V3, up: V3, L: number, W: number, col: V3, curl = 0, tip = 0.5, lobes = 0) {
    const d = norm(dir)
    const s = norm(cross(d, up))
    const u = cross(s, d)
    const N = 7
    const mid: number[] = [], l: number[] = [], r: number[] = []
    for (let k = 0; k < N; k++) {
      const t = k / (N - 1)
      const w = W * Math.pow(Math.sin(Math.PI * Math.pow(t, tip)), 0.85) * (lobes ? 0.72 + 0.28 * Math.abs(Math.cos(t * lobes * Math.PI)) : 1)
      const bend = -curl * t * t * L
      const c = add(add(o, d, t * L), u, bend)
      const nn = norm(add(u, d, curl * t))
      const dk = 0.82 + 0.18 * t
      mid.push(this.v(c, nn, [col[0] * dk * 1.12, col[1] * dk * 1.12, col[2] * dk]))
      l.push(this.v(add(add(c, s, -w), u, w * 0.35), norm(add(nn, s, 0.4)), [col[0] * dk, col[1] * dk, col[2] * dk]))
      r.push(this.v(add(add(c, s, w), u, w * 0.35), norm(add(nn, s, -0.4)), [col[0] * dk, col[1] * dk, col[2] * dk]))
    }
    for (let k = 0; k + 1 < N; k++) {
      this.quad(mid[k]!, mid[k + 1]!, l[k + 1]!, l[k]!)
      this.quad(r[k]!, r[k + 1]!, mid[k + 1]!, mid[k]!)
    }
  }
  needle(o: V3, d: V3, L: number, W: number, col: V3, up: V3 = [0, 1, 0]) {
    const s = norm(cross(d, up))
    const u = cross(s, d)
    const e = add(o, d, L), m = add(o, d, L * 0.6)
    const a = this.v(add(o, s, -W * 0.7), norm(add(u, s, -0.8)), col), b = this.v(add(o, s, W * 0.7), norm(add(u, s, 0.8)), col)
    const c = this.v(add(m, s, W), norm(add(u, s, 0.8)), [col[0] * 1.1, col[1] * 1.1, col[2] * 1.1]), f = this.v(add(m, s, -W), norm(add(u, s, -0.8)), [col[0] * 1.1, col[1] * 1.1, col[2] * 1.1])
    const t = this.v(e, u, [col[0] * 1.25, col[1] * 1.2, col[2] * 1.1])
    this.quad(a, b, c, f)
    this.tri(f, c, t)
  }
  blob(o: V3, r: V3, rng: Rng, col: (n: V3) => V3, rough = 0.2, seg = 8) {
    const base = this.count
    const ph = [rng.next() * 9, rng.next() * 9, rng.next() * 9]
    for (let j = 0; j <= seg; j++)
      for (let i = 0; i <= seg * 2; i++) {
        const a = (i / (seg * 2)) * Math.PI * 2, b = (j / seg) * Math.PI
        const n: V3 = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)]
        const k = 1 + rough * (Math.sin(n[0] * 3 + ph[0]!) * Math.cos(n[1] * 2.7 + ph[1]!) + 0.5 * Math.sin(n[2] * 6 + ph[2]!) * Math.cos(n[0] * 5 + ph[1]!))
        this.v([o[0] + n[0] * r[0] * k, o[1] + n[1] * r[1] * k, o[2] + n[2] * r[2] * k], norm([n[0] / r[0], n[1] / r[1], n[2] / r[2]]), col(n), i / seg, j / seg)
      }
    for (let j = 0; j < seg; j++)
      for (let i = 0; i < seg * 2; i++) {
        const a = base + j * (seg * 2 + 1) + i
        this.quad(a, a + 1, a + seg * 2 + 2, a + seg * 2 + 1)
      }
  }
  build(recompute = false) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('flex', new THREE.Float32BufferAttribute(this.f, 3))
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1))
    if (recompute) g.computeVertexNormals()
    return g
  }
}
