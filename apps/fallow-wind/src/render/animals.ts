import * as THREE from 'three/webgpu'
import { clamp } from '../core/math.ts'
import type { Rig } from '../sim/pose.ts'
import { NB, type Indiv } from '../sim/species.ts'
import { buildAntlers } from './antler.ts'
import type { Flesh } from '../sim/flesh.ts'
import { toView } from './foliage.ts'
import { U, type WorldTextures } from './shared.ts'
import { T, type N } from './tsl.ts'

const { Fn, float, vec3, vec4, ivec2, attribute, positionWorld, mix, smoothstep, max, floor, fract, sin, cos, positionPrevious, normalize, dot, normalView, positionViewDirection, varying, textureLoad, texture } = T

export interface Seen {
  id: number
  rig: Rig
  indiv: Indiv
  lid: number
  wound: [number, number, number, number]
}
const MAX = 72
const STRIDE = 12
const FUR = 13

class FurLight extends THREE.LightingModel {
  kind: N
  comb: N
  constructor(kind: N, comb: N) {
    super()
    this.kind = kind
    this.comb = comb
  }
  direct({ lightDirection, lightColor, reflectedLight }: N) {
    const fur = this.kind.lessThan(0.5)
    const nl = dot(normalView, lightDirection)
    const wrap = nl.add(0.22).div(1.22).max(0)
    const d = T.select(fur, wrap.mul(wrap.mul(0.6).add(0.4)), nl.max(0))
    const back = dot(positionViewDirection, lightDirection.negate()).max(0)
    const rim = float(1).sub(dot(normalView, positionViewDirection).max(0)).pow(3).mul(back.pow(2).mul(1.6).add(0.12)).mul(smoothstep(-0.35, 0.3, nl)).mul(T.select(fur, 0.55, 0))
    reflectedLight.directDiffuse.addAssign(T.diffuseColor.rgb.mul(lightColor).mul(d).mul(1 / Math.PI))
    const h = normalize(lightDirection.add(positionViewDirection))
    const th = dot(this.comb, h)
    const st = float(1).sub(th.mul(th)).max(0).sqrt()
    const furSpec = st.pow(mix(18, 50, U.wet)).mul(mix(0.012, 0.03, U.wet)).mul(T.diffuseColor.rgb.mul(6).add(0.35)).mul(wrap)
    const nh = dot(normalView, h).max(0)
    const eye = nh.pow(900).mul(14).add(nh.pow(60).mul(0.08))
    const nose = nh.pow(26).mul(0.045)
    const horn = nh.pow(22).mul(0.012)
    const k = this.kind
    const s = T.select(fur, furSpec, T.select(k.lessThan(1.5), nose, T.select(k.lessThan(2.5), eye, horn))).mul(nl.max(0).add(0.02))
    reflectedLight.directSpecular.addAssign(lightColor.mul(s.add(rim.mul(T.diffuseColor.rgb).mul(0.55))))
  }
  indirect({ context }: N) {
    const r = positionViewDirection.negate().reflect(normalView)
    const up = smoothstep(-0.2, 0.7, dot(r, T.cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz))
    const fr = float(1).sub(dot(normalView, positionViewDirection).max(0)).pow(4)
    const gl = T.select(this.kind.greaterThan(1.5).and(this.kind.lessThan(2.5)), fr.mul(0.6).add(0.045), T.select(this.kind.lessThan(0.5), 0, 0.02))
    context.reflectedLight.indirectDiffuse.addAssign(T.diffuseColor.rgb.mul(T.select(this.kind.lessThan(0.5), 2.6, 1)).mul(context.irradiance).mul(context.ambientOcclusion).mul(1 / Math.PI))
    context.reflectedLight.indirectSpecular.addAssign(U.ambient.mul(1 / Math.PI).mul(up).mul(gl).mul(context.ambientOcclusion))
  }
}
class FurMaterial extends THREE.NodeMaterial {
  kindN: N
  combN: N
  constructor(kind: N, comb: N) {
    super()
    this.lights = true
    this.kindN = kind
    this.combN = comb
  }
  setupLightingModel() {
    return new FurLight(this.kindN, this.combN) as never
  }
}

const hash3 = Fn(([p]: N[]) => fract(T.sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453))).setLayout({ name: 'hash3', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] })
const noise3 = Fn(([p]: N[]) => {
  const i = floor(p).toVar(), f = fract(p).toVar()
  const u = f.mul(f).mul(float(3).sub(f.mul(2)))
  const g = (x: number, y: number, z: number) => hash3(i.add(vec3(x, y, z)))
  return mix(mix(mix(g(0, 0, 0), g(1, 0, 0), u.x), mix(g(0, 1, 0), g(1, 1, 0), u.x), u.y), mix(mix(g(0, 0, 1), g(1, 0, 1), u.x), mix(g(0, 1, 1), g(1, 1, 1), u.x), u.y), u.z)
}).setLayout({ name: 'noise3', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] })

interface Batch {
  geo: THREE.InstancedBufferGeometry
  buf: THREE.InstancedInterleavedBuffer
  n: number
  cap: number
}

export class Herd {
  group = new THREE.Group()
  pal = new Float32Array(NB * 3 * 4 * MAX * 2)
  palTex: THREE.DataTexture
  slots = new Map<number, number>()
  free = Array.from({ length: MAX }, (_, i) => MAX - 1 - i)
  body: Batch[][] = []
  shadow: Batch[] = []
  fur: Batch[] = []
  antlers = new Map<number, Batch>()
  mat: THREE.Material[] = []
  furMat: THREE.Material[] = []
  tex: WorldTextures
  world = new Map<string, Flesh[]>()
  onAdd: (() => void) | null = null
  tris = 0
  private pm = new THREE.Matrix4()
  private fr = new THREE.Frustum()
  private sph = new THREE.Sphere()
  constructor(tex: WorldTextures) {
    this.tex = tex
    this.palTex = new THREE.DataTexture(this.pal as Float32Array<ArrayBuffer>, NB * 3, MAX * 2, THREE.RGBAFormat, THREE.FloatType)
    this.palTex.needsUpdate = true
    for (let s = 0; s < 5; s++) {
      this.mat.push(this.material(s, false))
      this.furMat.push(this.material(s, true))
    }
  }
  static load(progress: (t: number) => void): Promise<Map<string, Flesh[]>> {
    const jobs = [[0, true], [0, false], [1, true], [1, false], [2, true], [3, true], [4, true]] as [number, boolean][]
    const out = new Map<string, Flesh[]>()
    const total = jobs.length
    return new Promise((res, rej) => {
      const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1))
      for (let k = 0; k < n; k++) {
        const w = new Worker(new URL('./flesh.worker.ts', import.meta.url), { type: 'module' })
        const next = () => {
          const j = jobs.shift()
          if (j) w.postMessage({ sid: j[0], male: j[1] })
          else w.terminate()
        }
        w.onerror = (e) => rej(new Error(e.message ? `flesh.worker: ${e.message}` : 'flesh.worker を読み込めない'))
        w.onmessage = (e) => {
          out.set(`${e.data.sid}${e.data.male ? 'm' : 'f'}`, e.data.lods)
          progress(out.size / total)
          if (out.size === total) res(out)
          next()
        }
        next()
      }
    })
  }
  setup(m: Map<string, Flesh[]>) {
    for (let v = 0; v < 10; v++) {
      const sid = v >> 1, male = !(v & 1)
      const l = m.get(`${sid}${male ? 'm' : 'f'}`) ?? m.get(`${sid}m`)!
      const share = v & 1 && sid > 1
      if (share) {
        this.body.push(this.body[v - 1]!)
        this.shadow.push(this.shadow[v - 1]!)
        this.fur.push(this.fur[v - 1]!)
        continue
      }
      this.body.push(l.map((f) => this.batch(f, this.mat[sid]!, 40, false)))
      this.shadow.push(this.batch(l[1]!, this.mat[sid]!, 40, true))
      this.fur.push(this.batch(l[1]!, this.furMat[sid]!, FUR * 8, false))
    }
  }
  private batch(f: Flesh, mat: THREE.Material, cap: number, shadow: boolean): Batch {
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(f.position, 3))
    g.setAttribute('normal', new THREE.BufferAttribute(f.normal, 3))
    g.setAttribute('color', new THREE.BufferAttribute(f.color, 4))
    g.setAttribute('comb', new THREE.BufferAttribute(f.comb, 4))
    g.setAttribute('skinIndex', new THREE.BufferAttribute(f.skinIndex, 4))
    g.setAttribute('skinWeight', new THREE.BufferAttribute(f.skinWeight, 4))
    g.setIndex(new THREE.BufferAttribute(f.index, 1))
    const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * STRIDE), STRIDE)
    buf.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('iA', new THREE.InterleavedBufferAttribute(buf, 4, 0))
    g.setAttribute('iB', new THREE.InterleavedBufferAttribute(buf, 4, 4))
    g.setAttribute('iC', new THREE.InterleavedBufferAttribute(buf, 4, 8))
    g.instanceCount = 0
    const me = new THREE.Mesh(g, mat)
    me.frustumCulled = false
    me.receiveShadow = !shadow
    me.castShadow = shadow
    if (shadow) me.layers.set(1)
    this.group.add(me)
    ;(g as N).owner = me
    return { geo: g, buf, n: 0, cap }
  }
  private material(sid: number, shell: boolean) {
    const vN = varying(vec3(), 'aN'), vC = varying(vec4(), 'aC'), vR = varying(vec3(), 'aR'), vK = varying(vec3(), 'aK'), vI = varying(vec4(), 'aI'), vW = varying(vec4(), 'aW'), vH = varying(vec3(), 'aH')
    const kind = vC.w
    const m = new FurMaterial(kind, toView(vK)) as N
    const pt = texture(this.palTex)
    const cell = [430, 230, 230, 340, 680][sid]!
    m.positionNode = Fn(() => {
      const iA = attribute('iA', 'vec4'), iB = attribute('iB', 'vec4'), iC = attribute('iC', 'vec4')
      const si = attribute('skinIndex', 'uvec4'), sw = attribute('skinWeight', 'vec4')
      const cb = attribute('comb', 'vec4'), n = attribute('normal', 'vec3'), rp = attribute('position', 'vec3')
      const layer = iA.y
      const len = cb.w.mul(iC.y)
      const p = vec3(rp.x.mul(iA.w), rp.yz).add(n.mul(shell ? len.mul(layer) : len.mul(iC.z).mul(0.42))).add(shell ? cb.xyz.mul(len.mul(layer.mul(layer)).mul(0.75)) : vec3(0)).toVar()
      const skin = (off: number) => {
        const rows = [0, 1, 2].map(() => vec4(0).toVar())
        const y = T.int(iA.x).add(off)
        for (const c of ['x', 'y', 'z', 'w']) for (let r = 0; r < 3; r++) rows[r].addAssign(textureLoad(pt, ivec2(T.int(si[c]).mul(3).add(r), y)).mul(sw[c]))
        return rows
      }
      const M = skin(0), P = skin(MAX)
      const x = (R: N[], q: N) => vec3(dot(R[0], q), dot(R[1], q), dot(R[2], q))
      vN.assign(normalize(x(M, vec4(n, 0))))
      vK.assign(normalize(x(M, vec4(cb.xyz, 0))))
      vC.assign(attribute('color', 'vec4'))
      vR.assign(rp)
      vH.assign(cb.xyz)
      vI.assign(vec4(layer, iA.z, iC.x, len))
      vW.assign(iB)
      positionPrevious.assign(x(P, vec4(p, 1)))
      return x(M, vec4(p, 1))
    })()
    const dist = T.cameraPosition.sub(positionWorld).length().div(U.lod)
    const mottle = noise3(vR.mul(float(cell).mul(0.13)))
    const ang = floor(T.atan(vH.y, vH.z).mul(8 / Math.PI).add(mottle.sub(0.5).mul(0.7)).add(0.5)).mul(Math.PI / 8)
    const lay = vec3(vR.x, vR.y.mul(cos(ang)).sub(vR.z.mul(sin(ang))), vR.z.mul(cos(ang)).add(vR.y.mul(sin(ang))))
    const level = max(0, floor(T.log2(dist.div(sid === 4 ? 1.5 : 2.8)).add(mottle.mul(0.6)).add(0.4)))
    const sc = float(cell).div(T.exp2(level.min(4)))
    const wave = noise3(lay.mul(float(cell).mul(vec3(0.06, 0.06, 0.05)))).sub(0.5).mul(5 / cell)
    const hair = lay.add(vec3(0, wave, 0))
    const streak = noise3(hair.mul(sc.mul(vec3(0.6, 0.6, 0.06)))).mul(0.6).add(noise3(hair.mul(sc.mul(vec3(0.22, 0.22, 0.03)))).mul(0.4))
    const clump = noise3(hair.mul(float(cell).mul(vec3(0.1, 0.1, 0.03))))
    const pAo = T.property('float', 'furAo')
    m.colorNode = Fn(() => {
      const isFur = kind.lessThan(0.5)
      const c = vC.rgb.toVar()
      const st = streak.toVar(), cl = clump.toVar()
      const f = st.sub(0.5).mul(smoothstep(30, 3, dist)).mul(0.75).add(cl.sub(0.5).mul(sid === 2 ? 0.6 : sid === 3 ? 0.36 : 0.2)).add(1)
      const tone = vI.y
      c.assign(T.select(isFur, c.mul(f).mul(vec3(tone.mul(0.16).add(1), tone.mul(0.11).add(1), tone.mul(0.04).add(1))), T.select(kind.greaterThan(2.5), c.mul(st.mul(0.5).add(0.75)), c)))
      c.assign(mix(c, vC.rgb.mul(0).add(vec3(0.1, 0.075, 0.05)), T.select(kind.greaterThan(1.5).and(kind.lessThan(2.5)), vI.z, 0)))
      const w = vR.sub(vW.xyz)
      const wr = w.mul(vec3(1, 1, 1)).length().add(st.sub(0.5).mul(vW.w.mul(0.9)))
      const drip = smoothstep(vW.w.mul(0.45), 0, T.abs(w.z.add(st.sub(0.5).mul(0.03)))).mul(smoothstep(0.02, -0.02, w.y)).mul(smoothstep(vW.w.mul(-3.4), 0, w.y))
      const bl = max(smoothstep(vW.w, vW.w.mul(0.35), wr), drip.mul(0.75)).mul(T.step(0.001, vW.w)).mul(smoothstep(0.09, 0.05, w.x.abs().sub(0.03)).max(0.4))
      c.assign(mix(c, vec3(0.055, 0.004, 0.003), bl.mul(0.85)))
      if (shell) {
        const l = vI.x
        c.mulAssign(l.mul(0.75).add(0.42))
        pAo.assign(l.mul(0.65).add(0.35))
      } else pAo.assign(T.select(isFur, mix(0.72, 1, smoothstep(5, 14, dist)), 1))
      c.mulAssign(T.select(isFur, U.wet.mul(-0.32).add(1), 1))
      return vec4(c, 1)
    })()
    const nv = toView(vN)
    const e = T.vec2(streak.dFdx(), streak.dFdy())
    m.normalNode = normalize(nv.sub(vec3(e.x, e.y, 0).mul(T.select(kind.lessThan(0.5), 0.55, T.select(kind.greaterThan(2.5), 0.5, 0)).mul(smoothstep(25, 4, dist)))))
    m.aoNode = pAo.mul(this.tex.canopyAO(positionWorld, 0).mul(0.8).add(0.2)).mul(smoothstep(-0.95, 0.95, normalize(vN).y).mul(0.9).add(0.34))
    if (shell) {
      m.maskNode = Fn(() => {
        const q = hair.mul(sc.mul(vec3(1, 1, 0.16))).toVar()
        const i = floor(q), o = fract(q).sub(0.5)
        const h = hash3(i).toVar()
        const j = vec3(fract(h.mul(17.13)), fract(h.mul(71.7)), fract(h.mul(131.9))).sub(0.5).mul(0.55)
        const r = o.sub(j).length()
        const top = h.mul(0.75).add(0.3).mul(clump.mul(sid === 2 ? 0.7 : 0.4).add(sid === 2 ? 0.6 : 0.72))
        const l = vI.x
        return kind.lessThan(0.5).and(l.lessThan(top)).and(r.lessThan(mix(0.68, 0.2, l.div(top.max(0.05)))))
      })()
      m.maskShadowNode = T.bool(false)
    }
    return m as THREE.Material
  }
  write(slot: number, rig: Rig) {
    const w = NB * 12, a = this.pal
    const o = slot * w, p = (slot + MAX) * w
    a.copyWithin(p, o, o + w)
    const k = rig.k
    for (let b = 0; b < NB; b++) {
      const R = rig.R[b]!, O = rig.O[b]!, r = rig.rest[b]!
      const q = o + b * 12
      for (let i = 0; i < 3; i++) {
        const x = R[i * 3]! * k, y = R[i * 3 + 1]! * k, z = R[i * 3 + 2]! * k
        a[q + i * 4] = x
        a[q + i * 4 + 1] = y
        a[q + i * 4 + 2] = z
        a[q + i * 4 + 3] = O[i]! - (x * r[0] + y * r[1] + z * r[2])
      }
    }
  }
  update(list: Seen[], cam: THREE.PerspectiveCamera, eye: THREE.Vector3) {
    this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    this.fr.setFromProjectionMatrix(this.pm)
    const lod = U.lod.value as number
    for (const v of this.body) for (const b of v) b.n = 0
    for (const b of [...this.shadow, ...this.fur, ...this.antlers.values()]) b.n = 0
    const near = list.map((s) => ({ s, d: Math.hypot(s.rig.x - eye.x, s.rig.y - eye.y, s.rig.z - eye.z) })).sort((a, b) => a.d - b.d).slice(0, MAX)
    const keep = new Set(near.map((n) => n.s.id))
    for (const [id, slot] of this.slots) if (!keep.has(id)) {
      this.slots.delete(id)
      this.free.push(slot)
    }
    let furN = 0
    const put = (b: Batch, s: Seen, slot: number, layer: number, fl: number, base: number) => {
      if (b.n >= b.cap) return
      const a = b.buf.array as Float32Array, o = b.n * STRIDE
      a[o] = slot
      a[o + 1] = layer
      a[o + 2] = s.indiv.tone
      a[o + 3] = s.indiv.bulk
      a.set(s.wound, o + 4)
      a[o + 8] = s.lid
      a[o + 9] = fl
      a[o + 10] = base
      a[o + 11] = 0
      b.n++
    }
    for (const { s, d } of near) {
      let slot = this.slots.get(s.id)
      const fresh = slot === undefined
      if (slot === undefined) {
        slot = this.free.pop()!
        this.slots.set(s.id, slot)
      }
      this.write(slot, s.rig)
      if (fresh) this.write(slot, s.rig)
      const size = s.rig.s.j.head[1] * s.rig.k
      const e = d / lod / (size / 1.18)
      this.sph.center.set(s.rig.x, s.rig.y + size * 0.5, s.rig.z)
      this.sph.radius = size * 1.6
      const v = s.indiv.species * 2 + (s.indiv.male ? 0 : 1)
      if (d < 150) put(this.shadow[v]!, s, slot, 0, 1, 1)
      if (!this.fr.intersectsSphere(this.sph)) continue
      const L = e < 8 ? 0 : e < 38 ? 1 : 2
      const f = clamp((s.indiv.species % 4 === 0 ? 9.5 - e : s.indiv.species === 1 ? 15 - e : 24 - e) / (s.indiv.species % 4 === 0 ? 4 : 7))
      put(this.body[v]![L]!, s, slot, 0, 1, 1 - f)
      if (f > 0 && furN < 8) {
        furN++
        for (let i = 1; i <= FUR; i++) put(this.fur[v]!, s, slot, i / FUR, f, 0)
      }
      if (s.indiv.antler && d < 900) {
        let a = this.antlers.get(s.id)
        if (!a) {
          a = this.batch(buildAntlers(s.indiv), this.mat[s.indiv.species]!, 1, false)
          ;((a.geo as N).owner as THREE.Mesh).castShadow = true
          this.antlers.set(s.id, a)
          this.onAdd?.()
        }
        put(a, s, slot, 0, 1, 0)
      }
    }
    for (const [id, a] of this.antlers) if (!keep.has(id)) {
      this.group.remove((a.geo as N).owner)
      a.geo.dispose()
      this.antlers.delete(id)
    }
    for (const b of new Set([...this.body.flat(), ...this.shadow, ...this.fur, ...this.antlers.values()])) {
      b.geo.instanceCount = b.n
      ;((b.geo as N).owner as THREE.Mesh).visible = b.n > 0
      if (b.n) b.buf.needsUpdate = true
    }
    this.palTex.needsUpdate = true
  }
}
