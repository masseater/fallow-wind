import * as THREE from 'three/webgpu'
import { Noise, Rng, hash2, smooth } from '../core/math.ts'
import type { World } from '../world/world.ts'
import type { Cards } from './foliage.ts'
import { LeafMaterial, cardStrip, dither, sway, toView } from './foliage.ts'
import { MeshBuilder, norm, rotAxis, type V3 } from './geom.ts'
import { U, type WorldTextures } from './shared.ts'
import { fracture, hashN, rockDetail, vnoise } from './terrain.ts'
import { T, type N } from './tsl.ts'

const { Fn, float, vec2, vec3, vec4, attribute, positionWorld, mix, smoothstep, texture, positionPrevious, normalize, uv, sin, cos, varying } = T

interface Def {
  name: string
  geo: () => MeshBuilder
  mat: 'card' | 'rock' | 'log'
  card?: keyof Cards
  cell: number
  per: number
  range: number
  p: (f: number, moist: number, rock: number, wet: number, slope: number, n: number, n2: number, wd: number) => number
  s: [number, number]
  trans?: number
}
const fernGeo = (r: Rng) => {
  const m = new MeshBuilder()
  const n = 9
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 6.28 + r.range(-0.25, 0.25), el = r.range(0.75, 1.15)
    const d: V3 = [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)]
    cardStrip(m, [d[0] * 0.02, 0, d[2] * 0.02], d, [0, 1, 0], r.range(0.6, 0.85), 0.46, r.range(0.9, 1.5), 4, 1.6, r.next(), [0, -0.3, 0], 0.12, r.range(0.75, 1))
  }
  return m
}
const bushGeo = (r: Rng, h: number, n: number) => {
  const m = new MeshBuilder()
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 6.28 + r.range(-0.4, 0.4), el = k % 3 ? r.range(0.8, 1.45) : r.range(0.3, 0.6), o = r.range(0, 0.22) * h
    const d: V3 = [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)]
    cardStrip(m, [Math.cos(a) * o, (k % 3 ? -0.2 : -0.06) * h, Math.sin(a) * o], d, norm(rotAxis([0, 1, 0], d, r.range(-1, 1))), h * r.range(0.8, 1.1), h, 0.25, 2, 1.1, r.next(), [0, -0.2 * h, 0], 0.1, r.range(0.75, 1))
  }
  return m
}
const rockGeo = (r: Rng, seed: number, flat: number, slab = 0, det = 9) => {
  const n = new Noise(seed)
  const g = new THREE.IcosahedronGeometry(1, det)
  const p = g.attributes.position!
  const m = new MeshBuilder()
  const cuts: { n: V3; d: number }[] = Array.from({ length: 11 }, () => ({ n: norm([r.gauss(), r.gauss() * 0.8, r.gauss()]), d: r.range(0.55, 0.9) }))
  if (slab) for (const [i, c] of cuts.entries()) if (i < 7) { const a = i * 0.9 + r.range(-0.12, 0.12); c.n = i > 5 ? norm([0.22, 1, 0.13]) : norm([Math.cos(a) * 1, i % 2 ? 0.16 : -0.05, Math.sin(a)]); c.d = i > 5 ? 0.62 : r.range(0.5, 0.78) }
  const map = new Map<string, number>()
  for (let i = 0; i < p.count; i++) {
    const v: V3 = [p.getX(i), p.getY(i), p.getZ(i)]
    const key = v.map((q) => q.toFixed(4)).join()
    let k = map.get(key)
    if (k === undefined) {
      let l = 1
      for (const c of cuts) {
        const q = v[0] * c.n[0] + v[1] * c.n[1] + v[2] * c.n[2]
        if (q > 0.01) l = Math.min(l, c.d / q + 0.02)
      }
      l *= 1 + 0.07 * n.fbm(v[0] * 2.5 + 5, v[1] * 2.5 + v[2] * 2.1, 4) + 0.03 * n.fbm(v[0] * 9, v[2] * 9 + v[1] * 7, 2)
      k = m.v([v[0] * l, v[1] * l * flat, v[2] * l], v, [1, 1, 1], 0, 0)
      map.set(key, k)
    }
    m.i.push(k)
  }
  return m
}
const logGeo = (r: Rng) => {
  const m = new MeshBuilder()
  const K = 30, S = 22, L = 5.6
  const nz = new Noise(77)
  const ax = (t: number): V3 => [(t - 0.5) * L, 0.075 + 0.035 * Math.sin(t * 5), 0.15 * Math.sin(t * 2.7) + 0.03 * Math.sin(t * 9)]
  const rad = (t: number, q: number) => {
    const flare = 0.5 * Math.exp(-t * 26) * (0.55 + 0.45 * Math.cos(q * 4 + 1))
    return 0.19 * (1 - 0.5 * t) * (1 + flare + 0.12 * nz.fbm(Math.cos(q) * 1.3 + t * 3, Math.sin(q) * 1.3 + t * 5, 2) + 0.05 * nz.get(Math.cos(q) * 4 + 9, Math.sin(q) * 4 + t * 34))
  }
  const base = m.count
  for (let k = 0; k <= K; k++) for (let i = 0; i <= S; i++) {
    const q = ((i % S) / S) * 6.2832, t = k / K
    const o = ax(t), c = Math.cos(q), n = Math.sin(q)
    const R = rad(t, q)
    const jag = k === K ? 0.28 * hash2(i % S, 3, 9) - 0.1 : 0
    m.v([o[0] + jag, o[1] + c * R, o[2] + n * R], [0, c, n], [t, 0, 0], i / S, t * L)
    if (k && i) m.quad(base + (k - 1) * (S + 1) + i - 1, base + (k - 1) * (S + 1) + i, base + k * (S + 1) + i, base + k * (S + 1) + i - 1)
  }
  for (const [t, d] of [[0, -1], [1, 1]] as const) {
    const o = ax(t), c = m.v([o[0] - d * 0.03, o[1], o[2]], [d, 0, 0], [0.5, 1, 0])
    for (let i = 0; i <= S; i++) {
      const q = ((i % S) / S) * 6.2832, R = rad(t, q)
      const e = m.v([o[0] + (d > 0 ? 0.28 * hash2(i % S, 3, 9) - 0.1 : 0), o[1] + Math.cos(q) * R, o[2] + Math.sin(q) * R], [d, 0, 0], [0.5, 1, 1])
      if (i) d > 0 ? m.tri(c, e - 1, e) : m.tri(c, e, e - 1)
    }
  }
  for (let k = 0; k < 11; k++) {
    const t = r.range(0.22, 0.97), q = r.range(-1.7, 1.7), o = ax(t), R = rad(t, q) * 0.8
    const c = Math.cos(q), n = Math.sin(q), len = r.range(0.06, 1) ** 2 * 0.85 + 0.05, w = r.range(0.012, 0.024)
    const at = (u: number, s: number): V3 => [o[0] + u * len * 0.45, o[1] + c * (R + u * len) + s * len * 0.12, o[2] + n * (R + u * len)]
    m.tube([at(0, 0), at(0.35, 0.1), at(0.7, -0.3), at(1, 0.2)], [w * 1.5, w, w * 0.8, w * 0.5], 7, () => [1, 0, 0], undefined, 1, 0.2)
  }
  return m
}

const twigGeo = (r: Rng) => {
  const m = new MeshBuilder()
  for (let k = 0; k < 9; k++) {
    const a = r.next() * 6.28, L = r.range(0.15, 0.7), x = r.range(-0.55, 0.55), z = r.range(-0.55, 0.55), y = r.range(0.004, 0.03), w = r.range(0.003, 0.009)
    const d: V3 = [Math.cos(a), r.range(-0.03, 0.1), Math.sin(a)]
    const p = (t: number, b: number): V3 => [x + d[0] * L * t - d[2] * b, y + d[1] * L * t, z + d[2] * L * t + d[0] * b]
    m.tube([p(0, 0), p(0.5, L * r.range(-0.1, 0.1)), p(1, 0)], [w, w * 0.8, w * 0.35], 4, () => [1, 0, 0], undefined, 0.5, 1)
    if (k % 3 === 0) m.tube([p(0.5, 0), p(0.8, L * 0.3)], [w * 0.6, w * 0.25], 3, () => [1, 0, 0], undefined, 0.5, 1)
  }
  return m
}
const stumpGeo = (r: Rng) => {
  const m = new MeshBuilder()
  const h = r.range(0.4, 0.6), S = 18
  const at = (q: number, y: number, k = 1): V3 => {
    const lobe = Math.pow(0.5 + 0.5 * Math.cos(q * 5 + 1 + 0.7 * Math.sin(q)), 1.5)
    const rad = (0.2 + 0.015 * Math.sin(q * 9)) * (1 + (0.1 + 1.2 * lobe) * Math.exp(-Math.max(0, y) * 7)) * k
    return [Math.cos(q) * rad, y + (y > 0.3 ? 0.05 * Math.sin(q + 1) + 0.03 * Math.sin(q * 4) : 0), Math.sin(q) * rad]
  }
  const ys = [-0.2, 0, 0.08, 0.2, 0.34, h]
  for (const [j, y] of ys.entries()) for (let i = 0; i <= S; i++) {
    const q = (i / S) * 6.2832
    m.v(at(q, y), norm([Math.cos(q), 0.5 * Math.exp(-Math.max(0, y) * 7), Math.sin(q)]), [1, 0, 0], (i / S) * 2, y)
    if (j && i) m.quad((j - 1) * (S + 1) + i - 1, (j - 1) * (S + 1) + i, j * (S + 1) + i, j * (S + 1) + i - 1)
  }
  const c = m.v([0, h - 0.015, 0], [0, 1, 0], [0.5, 1, 0])
  for (let i = 0; i <= S; i++) {
    m.v(at((i / S) * 6.2832, h), [0, 1, 0], [0.5, 1, 1])
    if (i) m.tri(c, c + i + 1, c + i)
  }
  return m
}

export class Props {
  group = new THREE.Group()
  world: World
  tex: WorldTextures
  layers: { d: Def; g: THREE.InstancedBufferGeometry; a: THREE.InstancedBufferAttribute; cap: number; key: string; rnd: number }[] = []
  constructor(world: World, tex: WorldTextures, cards: Cards, rock: THREE.DataArrayTexture, rockN: THREE.DataArrayTexture) {
    this.world = world
    this.tex = tex
    const r = new Rng(world.seed + 404)
    const defs: Def[] = [
      { name: 'fern', geo: () => fernGeo(r), mat: 'card', card: 'fern', cell: 8, per: 14, range: 62, s: [0.45, 1.2], trans: 0.8, p: (f, m, ro, w, _s, n) => f * (1 - ro) * (1 - w) * smooth(0.2, 0.5, m) * (0.3 + 0.7 * smooth(-0.15, 0.15, n)) * 0.95 },
      { name: 'berry', geo: () => bushGeo(r, 0.42, 9), mat: 'card', card: 'bush', cell: 8, per: 24, range: 58, s: [0.6, 1.25], trans: 0.6, p: (f, m, ro, w, _s, n, n2) => (0.25 + 0.75 * smooth(0.12, 0.6, f)) * (1 - ro * 0.6) * (1 - w) * (0.16 + 0.84 * smooth(-0.1, 0.18, n2)) * (n > 0.1 ? 0.6 : 1) * (m > 0.8 ? 0.4 : 1) },
      { name: 'shrub', geo: () => bushGeo(r, 1.25, 13), mat: 'card', card: 'birch2', cell: 16, per: 5, range: 120, s: [0.7, 1.3], trans: 0.7, p: (f, m, ro, _w, _s, n, n2) => smooth(0.05, 0.3, f) * smooth(0.95, 0.5, f) * (1 - ro) * smooth(0.0, 0.2, n - n2 * 0.4) * smooth(0.25, 0.5, m) * 0.6 },
      { name: 'stone', geo: () => rockGeo(r, 5, 0.62), mat: 'rock', cell: 8, per: 6, range: 75, s: [0.06, 0.42], p: (f, _m, ro, w, s, n) => (0.05 + 0.5 * ro + 0.25 * smooth(0.2, 0.5, s) + 0.08 * f * (n > 0 ? 1 : 0)) * (1 - w) },
      { name: 'stone2', geo: () => rockGeo(r, 9, 0.75), mat: 'rock', cell: 8, per: 5, range: 60, s: [0.05, 0.3], p: (_f, _m, ro, w, _s, _n, _n2, wd) => smooth(9, 3, wd) * 0.55 * (1 - w * 0.6) + ro * 0.3 },
      { name: 'boulder', geo: () => rockGeo(r, 13, 0.72), mat: 'rock', cell: 32, per: 12, range: 330, s: [0.35, 2.5], p: (f, _m, ro, w, s, n) => (0.02 + 0.6 * ro * smooth(-0.25, 0.25, n) + 0.12 * smooth(0.3, 0.6, s) + 0.06 * f * smooth(0, 0.2, n)) * (1 - w) },
      { name: 'crag', geo: () => rockGeo(r, 21, 1.3, 1), mat: 'rock', cell: 64, per: 44, range: 560, s: [0.7, 5], p: (f, _m, ro, w, s, n, n2) => Math.max(ro, smooth(0.45, 0.8, s) * 0.8) * smooth(-0.02, 0.22, n + n2 * 0.7) * (0.4 + 0.5 * smooth(0.15, 0.45, s)) * (1 - w) * (1 - f * 0.6) },
      { name: 'heath', geo: () => bushGeo(r, 0.34, 9), mat: 'card', card: 'spruce', cell: 8, per: 9, range: 105, s: [0.7, 2.1], trans: 0.4, p: (f, _m, ro, w, s, n, n2) => smooth(0.12, 0.4, ro + s * 0.6) * (1 - f) * (1 - w) * smooth(-0.05, 0.2, n2 + n * 0.3) * 0.7 },
      { name: 'heath2', geo: () => bushGeo(r, 0.3, 9), mat: 'card', card: 'bush', cell: 8, per: 10, range: 90, s: [0.7, 1.7], trans: 0.5, p: (f, _m, ro, w, s, n, n2) => smooth(0.1, 0.35, ro + s * 0.5) * (1 - f) * (1 - w) * smooth(0, 0.22, n - n2 * 0.5) * 0.75 },
      { name: 'sapling', geo: () => bushGeo(r, 1.1, 15), mat: 'card', card: 'spruce', cell: 16, per: 9, range: 130, s: [0.45, 1.6], trans: 0.5, p: (f, _m, ro, w, _s, n, n2) => smooth(0.15, 0.4, f) * (1 - ro) * (1 - w) * (0.08 + smooth(0.02, 0.24, n2 - n * 0.3)) * 0.6 },
      { name: 'twigs', geo: () => twigGeo(r), mat: 'log', cell: 4, per: 5, range: 34, s: [0.6, 1.5], p: (f, _m, ro, w) => smooth(0.2, 0.6, f) * (1 - ro) * (1 - w) * 0.8 },
      { name: 'stump', geo: () => stumpGeo(r), mat: 'log', cell: 32, per: 2, range: 120, s: [0.7, 1.3], p: (f, _m, ro, w) => f * 0.45 * (1 - ro) * (1 - w) },
      { name: 'scree', geo: () => rockGeo(r, 33, 0.6, 1, 4), mat: 'rock', cell: 4, per: 13, range: 40, s: [0.025, 0.2], p: (f, _m, ro, w, s, n) => (ro * (0.3 + 0.7 * smooth(-0.1, 0.2, n)) + 0.3 * smooth(0.25, 0.5, s)) * (1 - w) * (1 - f) },
      { name: 'log', geo: () => logGeo(r), mat: 'log', cell: 16, per: 1, range: 110, s: [0.65, 1.25], p: (f, _m, ro, w, s) => f * 0.36 * (1 - ro) * (1 - w) * smooth(0.5, 0.25, s) },
    ]
    for (const [i, d] of defs.entries()) {
      const g = new THREE.InstancedBufferGeometry().copy(d.geo().build(d.mat === 'rock') as never) as THREE.InstancedBufferGeometry
      const cap = Math.ceil((((d.range * 2) / d.cell + 2) ** 2) * d.per * 0.8)
      const inst = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 8), 8)
      inst.setUsage(THREE.DynamicDrawUsage)
      g.setAttribute('iPos', new THREE.InterleavedBufferAttribute(inst, 4, 0))
      g.setAttribute('iRot', new THREE.InterleavedBufferAttribute(inst, 1, 4))
      g.setAttribute('iUp', new THREE.InterleavedBufferAttribute(inst, 3, 5))
      g.instanceCount = 0
      const m = new THREE.Mesh(g, d.mat === 'card' ? this.cardMat(cards[d.card!], d) : this.solidMat(d, rock, rockN))
      m.frustumCulled = false
      m.receiveShadow = true
      m.castShadow = !['stone2', 'twigs', 'scree'].includes(d.name)
      this.group.add(m)
      this.layers.push({ d, g, a: inst as never, cap, key: '', rnd: 1000 + i * 17 })
    }
  }
  private place(n: N, rng: number, tilt: boolean, wind: boolean) {
    const ip = attribute('iPos', 'vec4'), ir = attribute('iRot', 'float'), up = attribute('iUp', 'vec3')
    const c = cos(ir), s = sin(ir)
    const rot = (v: N) => {
      const q = vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)))
      if (!tilt) return q
      const tx = normalize(vec3(up.y, up.x.negate(), 0)), tz = normalize(T.cross(tx, up))
      return tx.mul(q.x).add(up.mul(q.y)).add(tz.mul(q.z))
    }
    n.assign(rot(attribute('normal', 'vec3')))
    const d = ip.xz.sub(U.eye.xz).length().div(U.lod.min(5))
    const k = smoothstep(rng, rng * 0.8, d.add(hashN(ip.xz).mul(rng * 0.12)))
    const lp = rot(attribute('position', 'vec3')).mul(ip.w).mul(k)
    const p = ip.xyz.add(lp).toVar()
    if (!wind) {
      positionPrevious.assign(p)
      return p
    }
    const fx = attribute('flex', 'vec3').mul(vec3(1.4, 4, 1))
    positionPrevious.assign(p.add(sway(this.tex, ip.xyz, lp.y, fx, true).mul(k)))
    return p.add(sway(this.tex, ip.xyz, lp.y, fx, false).mul(k))
  }
  private cardMat(card: Cards['fern'], d: Def) {
    const m = new LeafMaterial() as N
    const n = varying(vec3(), 'vTn')
    m.positionNode = Fn(() => this.place(n, d.range, false, true))()
    const map = texture(card.map), nm = texture(card.normal), vc = attribute('color', 'vec3')
    const h = varying(hashN(attribute('iPos', 'vec4').xz))
    const green = varying(vnoise(attribute('iPos', 'vec4').xz.div(6)))
    m.colorNode = Fn(() => {
      const c = map.sample(uv()).rgb.mul(vc.x.mul(0.6).add(0.45)).mul(h.mul(0.45).add(0.75))
      const g = c.mul(vec3(0.62, 1.05, 0.62))
      return vec4(mix(c, g, smoothstep(0.35, 0.7, green).mul(d.name === 'shrub' ? 0.2 : 0.75)).mul(U.wet.mul(-0.25).add(1)), 1)
    })()
    m.maskNode = map.sample(uv()).a.greaterThan(dither().mul(0.7).add(0.14))
    m.maskShadowNode = map.sample(uv()).a.greaterThan(0.35)
    const tn = nm.sample(uv()).xyz.mul(2).sub(1)
    m.normalNode = normalize(toView(n).add(vec3(tn.x, tn.y.negate(), 0).mul(0.6)))
    m.trans = vec3(1.1, 1.05, 0.5).mul(d.trans ?? 0.6)
    m.gloss = 0.04
    m.aoNode = this.tex.canopyAO(positionWorld, 0).mul(vc.y.mul(0.65).add(0.35))
    return m as THREE.Material
  }
  private solidMat(d: Def, rock: THREE.DataArrayTexture, rockN: THREE.DataArrayTexture) {
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 }) as N
    const n = varying(vec3(), 'vTn')
    m.positionNode = Fn(() => this.place(n, d.range, d.mat === 'log', false))()
    const A = texture(rock), B = texture(rockN)
    const pN = T.property('vec3', 'pN'), pR = T.property('float', 'pR'), pA = T.property('float', 'pA')
    m.colorNode = Fn(() => {
      const p = positionWorld
      const nn = normalize(n).toVar()
      const w = nn.abs().pow(4).toVar()
      w.divAssign(w.x.add(w.y).add(w.z))
      const id = hashN(attribute('iPos', 'vec4').xz)
      if (d.mat === 'log') {
        const u = uv(), vc = attribute('color', 'vec3')
        const at = d.name === 'log' ? vec2(u.x.mul(22), u.y.mul(5.5)) : vec2(u.x.mul(9), u.y.mul(11))
        const skin = (at: N) => {
          const warp = vnoise(at.mul(0.7)).sub(0.5).mul(1.4)
          const q = at.add(vec2(warp, warp.mul(0.6)))
          const row = q.y.floor()
          const pl = vec2(q.x.add(hashN(vec2(row, 3)).mul(5)).fract(), q.y.fract()).sub(0.5).abs()
          const plate = smoothstep(0.5, 0.36, pl.x.max(pl.y.mul(0.94)))
          return { h: plate.mul(0.55).add(vnoise(at.mul(vec2(3, 1.3))).mul(0.3)).add(vnoise(at.mul(vec2(9, 5))).mul(0.25)), id: hashN(vec2(q.x.floor(), row)) }
        }
        const sk = skin(at), h = sk.h.toVar()
        const bark = mix(vec3(0.022, 0.017, 0.013), vec3(0.115, 0.088, 0.067), h.mul(0.75).add(sk.id.mul(0.18)))
        const ring = mix(vec3(0.24, 0.155, 0.08), vec3(0.11, 0.07, 0.04), sin(vc.z.mul(70)).mul(0.5).add(0.5)).mul(vnoise(p.zy.mul(90)).mul(0.6).add(0.6))
        const c = T.select(vc.y.greaterThan(0.5), ring, bark)
        const patch = vnoise(p.xz.mul(2.3)).mul(0.42).add(vnoise(p.xz.mul(7.1)).mul(0.33)).add(vnoise(p.xz.mul(29)).mul(0.25))
        const fuzz = vnoise(p.xz.mul(150)).mul(0.5).add(vnoise(p.xz.add(p.y).mul(70)).mul(0.5))
        const mo = smoothstep(0.7, 0.8, nn.y.mul(0.34).add(patch).add(id.mul(0.12)).sub(h.mul(0.12))).mul(d.name === 'twigs' ? 0 : 1).toVar()
        const mc = mix(vec3(0.016, 0.024, 0.006), vec3(0.085, 0.1, 0.022), fuzz.mul(0.75).add(patch.mul(0.35)))
        const lump = mo.mul(0.018).add(fuzz.mul(mo).mul(0.006)).mul(d.name === 'twigs' ? 0.1 : 1)
        const dx = p.dFdx(), dy = p.dFdy(), r1 = dy.cross(nn), r2 = nn.cross(dx), det = dx.dot(r1)
        const kb = mo.oneMinus().mul(d.name === 'twigs' ? 0.0011 : 0.013)
        const gx = skin(at.add(at.dFdx())).h.sub(h).mul(kb).add(lump.dFdx()), gy = skin(at.add(at.dFdy())).h.sub(h).mul(kb).add(lump.dFdy())
        pN.assign(normalize(det.abs().mul(nn).sub(r1.mul(gx).add(r2.mul(gy)).mul(det.sign()))))
        pR.assign(0.93)
        pA.assign(smoothstep(-0.9, 0.3, nn.y).mul(0.8).add(0.2))
        return vec4(mix(c, mc, mo).mul(U.wet.mul(-0.4).add(1)), 1)
      }
      const s = 0.55, big = d.name === 'crag' || d.name === 'boulder'
      const far = T.cameraPosition.sub(p).length().div(U.lod)
      const tx = A.sample(p.zy.mul(s)).depth(4), ty = A.sample(p.xz.mul(s)).depth(4), tz = A.sample(p.xy.mul(s)).depth(4)
      const c = tx.mul(w.x).add(ty.mul(w.y)).add(tz.mul(w.z)).toVar()
      const nx = B.sample(p.zy.mul(s)).depth(4).xy.mul(2).sub(1), ny = B.sample(p.xz.mul(s)).depth(4).xy.mul(2).sub(1), nz = B.sample(p.xy.mul(s)).depth(4).xy.mul(2).sub(1)
      const N2 = normalize(nn.add(vec3(0, nx.y, nx.x).mul(w.x)).add(vec3(ny.x, 0, ny.y).mul(w.y)).add(vec3(nz.x, nz.y, 0).mul(w.z)))
      const mo = smoothstep(0.45, 0.72, nn.y.mul(0.4).add(vnoise(p.xz.mul(3.1)).mul(0.4)).add(this.tex.splatAt(p.xz, 0).r.mul(0.32)).sub(id.mul(0.1)))
      const mt = A.sample(p.xz.div(1.4)).depth(2).rgb
      const rd = rockDetail(p, far.mul(mix(1, 3, smoothstep(0.5, 0.15, attribute('iPos', 'vec4').w)))).toVar()
      const fr = big ? fracture(p, far, float(1.5)).toVar() : vec4(0, 0, 0, 1)
      const cw = d.name === 'crag' || d.name === 'boulder' ? 1 : 0.6
      pN.assign(normalize(N2.sub(rd.xyz.mul(cw)).sub(fr.xyz.mul(0.75))))
      pR.assign(mix(0.88, 0.5, U.wet.mul(0.8)))
      const gd = p.y.sub(this.tex.groundH(attribute('iPos', 'vec4').xz))
      pA.assign(smoothstep(-0.25, 0.35, gd).mul(0.7).add(0.3).mul(this.tex.canopyAO(vec3(p.x, 0, p.z), 0)))
      return vec4(mix(c.rgb.mul(id.mul(0.3).add(0.58)).mul(rd.w).mul(fr.w), mt, mo).mul(U.wet.mul(-0.4).add(1)), 1)
    })()
    m.normalNode = toView(pN)
    m.roughnessNode = pR
    m.aoNode = pA
    return m as THREE.Material
  }
  update(eye: THREE.Vector3, force = false) {
    const w = this.world, L = Math.min(U.lod.value as number, 5)
    const nz = this.noise ??= new Noise(w.seed + 61)
    const nrm = { x: 0, y: 1, z: 0 }
    for (const l of this.layers) {
      const c = l.d.cell
      const R = l.d.range * Math.min(L, l.d.range > 100 ? 2.2 : 3.2)
      const cx = Math.floor(eye.x / c), cz = Math.floor(eye.z / c)
      const key = `${cx},${cz},${Math.round(R / 20)}`
      if (!force && key === l.key) continue
      l.key = key
      let n = 0
      const a = l.a.array as Float32Array
      const k = Math.ceil(R / c)
      const cells: [number, number, number][] = []
      for (let z = cz - k; z <= cz + k; z++) for (let x = cx - k; x <= cx + k; x++) {
        const d = Math.hypot((x + 0.5) * c - eye.x, (z + 0.5) * c - eye.z)
        if (d < R + c) cells.push([d, x, z])
      }
      if (L > 1.2) cells.sort((p, q) => p[0] - q[0])
      for (const [, x, z] of cells) {
        for (let i = 0; i < l.d.per && n < l.cap; i++) {
          const X = (x + hash2(x, z, l.rnd + i * 5)) * c, Z = (z + hash2(x, z, l.rnd + i * 5 + 1)) * c
          if (Math.abs(X) > 2040 || Math.abs(Z) > 2040) continue
          const q = w.idx(X, Z), s = w.d.splat
          const sl = Math.min(1, Math.hypot(w.heightAt(X + 1.5, Z) - w.heightAt(X - 1.5, Z), w.heightAt(X, Z + 1.5) - w.heightAt(X, Z - 1.5)) / 3)
          const wd = w.d.detail[q * 4 + 1]! / 255
          const p = l.d.p(w.splat(X, Z, 0), s[q * 4 + 1]! / 255, w.splat(X, Z, 2), s[q * 4 + 3]! / 255, sl, nz.fbm(X / 13, Z / 13, 2), nz.fbm(X / 21 + 50, Z / 21, 2), wd > 0.3 ? 4 : 20)
          if (hash2(x, z, l.rnd + i * 5 + 2) > p) continue
          if (w.waterDepth(X, Z) > (l.d.mat === 'rock' ? 0.35 : 0)) continue
          const g = hash2(x, z, l.rnd + i * 5 + 3)
          const sc = l.d.s[0] + (l.d.s[1] - l.d.s[0]) * (l.d.mat === 'rock' ? (l.d.name === 'crag' ? g * g * 0.8 + 0.12 * g : l.d.name === 'boulder' ? g * g * g * 0.8 + 0.2 * g : g * g * g) : g)
          const o = n * 8
          a[o] = X
          a[o + 1] = w.heightAt(X, Z) - (l.d.mat === 'rock' ? sc * (l.d.name === 'crag' ? 0.34 : 0.22) : 0.01)
          a[o + 2] = Z
          a[o + 3] = sc
          a[o + 4] = hash2(x, z, l.rnd + i * 5 + 4) * 6.28
          w.normalAt(X, Z, nrm, Math.max(1.2, sc * 0.8))
          if (l.d.mat === 'rock' && sc > 0.35) {
            let gap = 0
            const h0 = w.heightAt(X, Z), rr = sc * 0.85
            for (let k = 0; k < 8; k++) {
              const dx = Math.cos(k * 0.7854) * rr, dz = Math.sin(k * 0.7854) * rr
              gap = Math.max(gap, h0 - (nrm.x * dx + nrm.z * dz) / nrm.y - w.heightAt(X + dx, Z + dz))
            }
            a[o + 1]! -= Math.min(gap, sc * 0.6)
          }
          a[o + 5] = nrm.x
          a[o + 6] = nrm.y
          a[o + 7] = nrm.z
          n++
        }
      }
      l.g.instanceCount = n
      l.a.needsUpdate = true
    }
  }
  private noise?: Noise
}
