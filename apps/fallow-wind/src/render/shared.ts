import * as THREE from 'three/webgpu'
import { FAR_CELL, FAR_HALF, FAR_RES, HALF, HRES, MCELL, MRES, DRY } from '../world/worldgen.ts'
import type { World } from '../world/world.ts'
import { T, type N } from './tsl.ts'

const { Fn, float, vec3, ivec2, uniform, texture, textureLoad, sin, floor, fract, clamp, mix, max } = T

export const U = {
  time: uniform(0),
  dt: uniform(1 / 60),
  wind: uniform(new THREE.Vector2(2, 0)),
  adv: uniform(new THREE.Vector2()),
  advPrev: uniform(new THREE.Vector2()),
  phase: uniform(0),
  phasePrev: uniform(0),
  part: uniform(0),
  fwd: uniform(new THREE.Vector3(0, 0, -1)),
  eye: uniform(new THREE.Vector3()),
  lod: uniform(1),
  wet: uniform(0),
  rain: uniform(0),
  sunDir: uniform(new THREE.Vector3(0, 1, 0)),
  sunColor: uniform(new THREE.Color(1, 1, 1)),
  ambient: uniform(new THREE.Color(0.2, 0.2, 0.2)),
  bounce: uniform(new THREE.Color(0.05, 0.05, 0.05)),
  horizon: uniform(new THREE.Color(0.2, 0.2, 0.2)),
  frame: uniform(0),
}

export const floatTex = (d: Float32Array, w: number, h: number) => {
  const t = new THREE.DataTexture(d as Float32Array<ArrayBuffer>, w, h, THREE.RedFormat, THREE.FloatType)
  t.needsUpdate = true
  return t
}
export const byteTex = (d: Uint8Array, w: number, h: number, mips = true, srgb = false) => {
  const t = new THREE.DataTexture(d as Uint8Array<ArrayBuffer>, w, h, THREE.RGBAFormat, THREE.UnsignedByteType)
  t.magFilter = THREE.LinearFilter
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter
  t.generateMipmaps = mips
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.needsUpdate = true
  return t
}

const buildNormals = (g: Float32Array, n: number, cell: number, cub: boolean) => {
  const o = new Uint8Array(n * n * 4)
  for (let y = 0; y < n; y++) {
    const u = Math.max(0, y - 1) * n, d = Math.min(n - 1, y + 1) * n, r = y * n
    for (let x = 0; x < n; x++) {
      const l = Math.max(0, x - 1), R = Math.min(n - 1, x + 1)
      let gx = g[r + R]! - g[r + l]!, gz = g[d + x]! - g[u + x]!
      if (cub) {
        gx = gx * 0.66 + 0.17 * (g[u + R]! - g[u + l]! + g[d + R]! - g[d + l]!)
        gz = gz * 0.66 + 0.17 * (g[d + l]! - g[u + l]! + g[d + R]! - g[u + R]!)
      }
      gx /= 2 * cell
      gz /= 2 * cell
      const k = 1 / Math.hypot(gx, 1, gz)
      const i = (r + x) * 4
      o[i] = (-gx * k * 0.5 + 0.5) * 255
      o[i + 1] = (-gz * k * 0.5 + 0.5) * 255
      o[i + 2] = Math.min(255, Math.max(0, (g[r + x]! + 40) / 2))
      o[i + 3] = 255
    }
  }
  return o
}

export const TREAD = 256
export const TREAD_M = 0.25
export class WorldTextures {
  height: THREE.DataTexture
  far: THREE.DataTexture
  water: THREE.DataTexture
  flow: THREE.DataTexture
  splat: THREE.DataTexture
  detail: THREE.DataTexture
  normal: THREE.DataTexture
  farNormal: THREE.DataTexture
  basin: THREE.DataTexture
  sunmap: THREE.DataTexture
  tread: THREE.DataTexture
  treadData = new Uint8Array(TREAD * TREAD * 4)
  treadO = T.uniform(new THREE.Vector2(1e6, 0))
  treadAt: N
  sunData = new Uint8Array(512 * 512 * 4).fill(255)
  groundH: N
  farH: N
  splatAt: N
  detailAt: N
  normalAt: N
  waterH: N
  gust: N
  sunVis: N
  canopyAO: N
  constructor(w: World) {
    const d = w.d
    this.height = floatTex(d.height, HRES, HRES)
    this.far = floatTex(d.far, FAR_RES, FAR_RES)
    this.water = floatTex(d.water, MRES, MRES)
    const fl = new Uint8Array(MRES * MRES * 4)
    for (let i = 0; i < MRES * MRES; i++) {
      fl[i * 4] = d.flow[i * 2]! * 127 + 128
      fl[i * 4 + 1] = d.flow[i * 2 + 1]! * 127 + 128
      const dep = d.water[i]! > DRY ? d.water[i]! - d.height[(i % MRES) * 2 + ((i / MRES) | 0) * 2 * HRES]! : 0
      fl[i * 4 + 2] = Math.min(255, Math.max(0, dep * 60 + 60))
      fl[i * 4 + 3] = 255
    }
    this.flow = byteTex(fl, MRES, MRES, false)
    this.splat = byteTex(d.splat, MRES, MRES)
    this.detail = byteTex(d.detail, MRES, MRES)
    this.normal = byteTex(buildNormals(d.height, HRES, 2, true), HRES, HRES)
    this.normal.anisotropy = 8
    this.farNormal = byteTex(buildNormals(d.far, FAR_RES, FAR_CELL, false), FAR_RES, FAR_RES)
    const B = 256
    const bs = new Float32Array(B * B)
    for (let y = 0; y < B; y++)
      for (let x = 0; x < B; x++) {
        let m = 1e9
        for (let j = -4; j <= 4; j += 2) for (let i = -4; i <= 4; i += 2) m = Math.min(m, d.far[Math.min(FAR_RES - 1, Math.max(0, y * 4 + j)) * FAR_RES + Math.min(FAR_RES - 1, Math.max(0, x * 4 + i))]!)
        bs[y * B + x] = Math.max(0, m)
      }
    const half = new Uint16Array(B * B)
    for (let y = 0; y < B; y++)
      for (let x = 0; x < B; x++) {
        let s = 0, n = 0
        for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
          s += bs[Math.min(B - 1, Math.max(0, y + j)) * B + Math.min(B - 1, Math.max(0, x + i))]!
          n++
        }
        half[y * B + x] = THREE.DataUtils.toHalfFloat(s / n)
      }
    this.basin = new THREE.DataTexture(half, B, B, THREE.RedFormat, THREE.HalfFloatType)
    this.basin.magFilter = this.basin.minFilter = THREE.LinearFilter
    this.basin.needsUpdate = true
    this.sunmap = byteTex(this.sunData, 512, 512, false)
    this.tread = byteTex(this.treadData, TREAD, TREAD, false)
    this.tread.wrapS = this.tread.wrapT = THREE.ClampToEdgeWrapping
    this.treadAt = (p: N) => {
      const u = p.sub(this.treadO).div(TREAD * TREAD_M).toVar()
      const e = max(u.x.sub(0.5).abs(), u.y.sub(0.5).abs())
      return texture(this.tread, u).level(0).mul(T.step(e, 0.495))
    }

    const H = texture(this.height), F = texture(this.far), W = texture(this.water)
    this.farH = Fn(([p]: N[]) => {
      const f = clamp(p.add(FAR_HALF).div(FAR_CELL), 0, FAR_RES - 1.01).toVar()
      const i = ivec2(floor(f)).toVar(), u = fract(f)
      const a = textureLoad(F, i).r, b = textureLoad(F, i.add(ivec2(1, 0))).r, c = textureLoad(F, i.add(ivec2(0, 1))).r, e = textureLoad(F, i.add(ivec2(1, 1))).r
      return mix(mix(a, b, u.x), mix(c, e, u.x), u.y)
    }).setLayout({ name: 'farH', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })
    const near = Fn(([p]: N[]) => {
      const f = clamp(p.add(HALF).div(2), 1, HRES - 2.001).toVar()
      const i = ivec2(floor(f)).toVar(), t = fract(f).toVar()
      const w = (x: N) => {
        const x2 = x.mul(x), x3 = x2.mul(x)
        return [x.oneMinus().pow(3).div(6), x3.mul(3).sub(x2.mul(6)).add(4).div(6), x2.mul(3).add(x.mul(3)).sub(x3.mul(3)).add(1).div(6), x3.div(6)].map((v: N) => v.toVar())
      }
      const a = w(t.x), b = w(t.y)
      const s = float(0).toVar()
      for (let j = 0; j < 4; j++) {
        const r = float(0).toVar()
        for (let k = 0; k < 4; k++) r.addAssign(textureLoad(H, i.add(ivec2(k - 1, j - 1))).r.mul(a[k]))
        s.addAssign(r.mul(b[j]))
      }
      return s
    }).setLayout({ name: 'nearH', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })
    this.groundH = Fn(([p]: N[]) => {
      const e = max(p.x.abs(), p.y.abs())
      const r = float(0).toVar()
      T.If(e.lessThan(HALF - 4), () => { r.assign(near(p)) }).Else(() => { r.assign(this.farH(p)) })
      return r
    }).setLayout({ name: 'groundH', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })
    this.waterH = Fn(([p]: N[]) => {
      const i = ivec2(clamp(p.add(HALF).div(MCELL).add(0.5), 0, MRES - 1)).toVar()
      return textureLoad(W, i).r
    })
    const uvM = (p: N) => p.add(HALF).div(MCELL).add(0.5).div(MRES)
    this.splatAt = (p: N, lod?: N) => (lod === undefined ? texture(this.splat, uvM(p)) : texture(this.splat, uvM(p)).level(lod))
    this.detailAt = (p: N, lod?: N) => (lod === undefined ? texture(this.detail, uvM(p)) : texture(this.detail, uvM(p)).level(lod))
    this.normalAt = (p: N, lod?: N) => {
      const u = p.add(HALF).div(2).add(0.5).div(HRES), v = p.add(FAR_HALF).div(FAR_CELL).add(0.5).div(FAR_RES)
      const a = lod === undefined ? texture(this.normal, u) : texture(this.normal, u).level(lod)
      const b = lod === undefined ? texture(this.farNormal, v) : texture(this.farNormal, v).level(lod)
      const m = mix(a, b, T.smoothstep(HALF - 40, HALF - 8, max(p.x.abs(), p.y.abs()))).xy.mul(2).sub(1).toVar()
      return vec3(m.x, m.dot(m).oneMinus().max(0.02).sqrt(), m.y)
    }
    const gustFn = Fn(([p]: N[]) => {
      const q = p.div(34).toVar()
      const a = sin(q.x.mul(1.1).add(q.y.mul(0.6)).add(sin(q.y.mul(0.9).sub(q.x.mul(0.35))).mul(1.7)))
      const b = sin(q.y.mul(2.3).sub(q.x.mul(1.3)).add(sin(q.x.mul(1.9).add(2)).mul(1.3)))
      return a.mul(0.32).add(b.mul(0.18)).add(0.5)
    }).setLayout({ name: 'gustF', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })
    this.gust = (p: N, prev = false) => gustFn(p.sub(prev ? U.advPrev : U.adv))
    this.sunVis = (p: N) => {
      const s = texture(this.sunmap, p.xz.add(FAR_HALF / 2).div(FAR_HALF)).level(0)
      return T.smoothstep(-6, 10, p.y.sub(s.r.mul(2).sub(0.25).mul(255)))
    }
    this.canopyAO = (p: N, h: N) => {
      const c = this.splatAt(p.xz, 1).r
      return float(1).sub(c.mul(0.74).mul(T.smoothstep(19, 3, h)))
    }
  }
}
