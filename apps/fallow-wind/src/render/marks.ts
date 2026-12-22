import * as THREE from 'three/webgpu'
import { Rng, clamp } from '../core/math.ts'
import type { Shot } from '../sim/ballistics.ts'
import { TRACE, type Traces } from '../sim/traces.ts'
import type { Rig } from '../sim/pose.ts'
import { arrowMesh } from './arms.ts'
import { toView } from './foliage.ts'
import { TREAD, TREAD_M, U, type WorldTextures } from './shared.ts'
import { T, type N } from './tsl.ts'
import { vnoise } from './terrain.ts'

const { Fn, float, vec2, vec3, vec4, attribute, mix, smoothstep, max, min, varying, positionPrevious, fract, sin, cos, normalize, uv, length, abs, floor } = T
const CAP = 700

export class Marks {
  group = new THREE.Group()
  geo: THREE.InstancedBufferGeometry
  a: THREE.InstancedBufferAttribute
  b: THREE.InstancedBufferAttribute
  last = { v: -1, x: 1e9, z: 0, t: 0 }
  traces: Traces
  tex: WorldTextures
  constructor(tr: Traces, tex: WorldTextures) {
    this.traces = tr
    this.tex = tex
    const S = 9
    const p: number[] = [], idx: number[] = []
    for (let y = 0; y <= S; y++) for (let x = 0; x <= S; x++) p.push(x / S - 0.5, 0, y / S - 0.5)
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const q = y * (S + 1) + x
      idx.push(q, q + S + 1, q + 1, q + 1, q + S + 1, q + S + 2)
    }
    const g = (this.geo = new THREE.InstancedBufferGeometry())
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(p.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
    g.setIndex(idx)
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4)
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4)
    this.a.setUsage(THREE.DynamicDrawUsage)
    this.b.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('iA', this.a)
    g.setAttribute('iB', this.b)
    g.instanceCount = 0
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, transparent: true, depthWrite: false }) as N
    const vL = varying(vec2(), 'mL'), vB = varying(vec4(), 'mB'), vN = varying(vec3(), 'mN'), vP = varying(vec2(), 'mP'), vR = varying(vec3(), 'mR')
    m.positionNode = Fn(() => {
      const A = attribute('iA', 'vec4'), B = attribute('iB', 'vec4')
      const q = attribute('position', 'vec3').xz.toVar()
      const c = cos(A.z), s = sin(A.z)
      const l = q.mul(A.w)
      const w = A.xy.add(vec2(l.x.mul(c).sub(l.y.mul(s)), l.x.mul(s).add(l.y.mul(c)))).toVar()
      vL.assign(l)
      vB.assign(B)
      vN.assign(tex.normalAt(w, 0))
      vP.assign(w)
      vR.assign(vec3(c, s, fract(sin(A.x.mul(12.9898).add(A.y.mul(78.233))).mul(437.585))))
      const o = vec3(w.x, tex.groundH(w).add(0.006), w.y).toVar()
      const t = normalize(T.cameraPosition.sub(o))
      const r = o.add(t.mul(T.cameraPosition.sub(o).length().mul(0.004).min(0.05)))
      positionPrevious.assign(r)
      return r
    })()
    const pR = T.property('float', 'mkR'), pA = T.property('float', 'mkA'), pG = T.property('vec2', 'mkG'), pT = T.property('vec2', 'mkT')
    const drop = (p: N, w: N, h: N, k: number) => {
      const y = p.y.div(h)
      const ww = w.mul(mix(1, k, smoothstep(0.6, -1, y)))
      return length(vec2(p.x.div(ww), y)).sub(1).mul(min(w, h))
    }
    const print = Fn(([p, sp]: N[]) => {
      const d = float(1).toVar()
      T.If(sp.lessThan(2.5), () => {
        const L = T.select(sp.lessThan(0.5), 0.036, T.select(sp.lessThan(1.5), 0.075, 0.033)), W = T.select(sp.lessThan(0.5), 0.0125, T.select(sp.lessThan(1.5), 0.029, 0.0155))
        const splay = p.y.mul(-0.12)
        const x = abs(p.x).sub(W.mul(1.12)).add(splay)
        d.assign(drop(vec2(x, p.y), W, L, 0.5))
        const dew = length(vec2(abs(p.x).sub(W.mul(1.5)), p.y.sub(L.mul(1.5)))).sub(W.mul(0.42))
        d.assign(T.select(sp.greaterThan(0.5), min(d, dew), d))
      }).ElseIf(sp.lessThan(3.5), () => {
        d.assign(length(vec2(p.x.mul(0.85), p.y.sub(0.018))).sub(0.021))
        for (const [x, y] of [[-0.028, -0.012], [-0.0105, -0.034], [0.0105, -0.034], [0.028, -0.012]] as const) {
          d.assign(min(d, length(vec2(p.x.sub(x), p.y.sub(y).mul(0.72))).sub(0.0095)))
          d.assign(min(d, length(vec2(p.x.sub(x * 1.05), p.y.sub(y - 0.02).mul(0.6))).sub(0.0028)))
        }
      }).Else(() => {
        d.assign(length(vec2(p.x.mul(1.9), p.y)).sub(0.022))
        for (const x of [-0.006, 0.0, 0.007]) d.assign(min(d, length(vec2(p.x.sub(x), p.y.add(0.022))).sub(0.004)))
      })
      return d.add(vnoise(p.mul(330)).sub(0.5).mul(0.003))
    }).setLayout({ name: 'hoofprint', type: 'float', inputs: [{ name: 'p', type: 'vec2' }, { name: 'sp', type: 'float' }] })
    const DEEP = 0.03
    const pit = (d: N) => smoothstep(0.0025, -0.0055, d)
    const turned = (p: N, w: N, sp: N) => {
      const k = T.select(sp.lessThan(0.5), 1, T.select(sp.lessThan(1.5), 1.95, T.select(sp.lessThan(3.5), 0.92, 0.5)))
      const a = vnoise(w.mul(27)).sub(0.5), b = vnoise(w.mul(88)).sub(0.5)
      return length(p.mul(vec2(1.12, 0.86))).div(k).add(a.mul(0.062)).add(b.mul(0.03))
    }
    m.colorNode = Fn(() => {
      const kind = floor(vB.x.add(0.05)), on = fract(vB.x.add(0.05)).mul(10).floor(), sp = vB.y, vis = vB.z, sz = vB.w
      const p = vL.div(sz.max(0.01)).toVar()
      const n = vnoise(vP.mul(160)).sub(0.5).toVar(), n2 = vnoise(vP.mul(38)).sub(0.5).toVar()
      const col = vec3(0.03, 0.022, 0.014).toVar(), al = float(0).toVar(), h = float(0).toVar()
      pR.assign(0.95)
      pT.assign(vec2(0))
      T.If(kind.lessThan(0.5), () => {
        const V = normalize(vec3(T.cameraPosition.x.sub(vP.x), T.cameraPosition.y.sub(tex.groundH(vP)), T.cameraPosition.z.sub(vP.y))).toVar()
        const local = (v: N) => vec2(v.x.mul(vR.x).add(v.z.mul(vR.y)), v.z.mul(vR.x).sub(v.x.mul(vR.y)))
        const lean = local(V).div(V.y.max(0.3)).mul(DEEP).div(sz.max(0.01)).toVar()
        const q = p.toVar(), t = float(0).toVar(), found = float(0).toVar()
        for (let i = 0; i < 9; i++) {
          const at = p.sub(lean.mul(i / 9))
          const k = pit(print(at, sp)).toVar()
          T.If(found.lessThan(0.5).and(k.lessThanEqual(i / 9 + 0.02)), () => {
            found.assign(1)
            q.assign(at)
            t.assign(k)
          })
        }
        T.If(found.lessThan(0.5), () => {
          q.assign(p.sub(lean))
          t.assign(1)
        })
        const d = print(q, sp).toVar()
        const L = local(U.sunDir).div(U.sunDir.y.max(0.16)).mul(DEEP).div(sz.max(0.01)).toVar()
        const dark = float(0).toVar()
        for (const f of [0.25, 0.5, 0.8]) dark.assign(max(dark, smoothstep(0.04, 0.3, t.mul(1 - f).sub(pit(print(q.add(L.mul(t).mul(f)), sp))))))
        const rim = smoothstep(0.022, 0.005, d).mul(smoothstep(-0.003, 0.004, d)).toVar()
        const e = turned(p, vP, sp).toVar()
        const soil = smoothstep(0.092, 0.055, e).toVar()
        const crumb = vnoise(vP.mul(210)).mul(0.55).add(vnoise(vP.mul(95)).mul(0.45)).toVar()
        const mossy = smoothstep(0.6, 0.4, on.sub(1).abs()).toVar(), stony = smoothstep(0.6, 0.4, on.sub(2).abs()).toVar()
        const bare = soil.mul(mix(1, 0.4, mossy)).mul(mix(1, 0.55, stony))
        al.assign(max(max(bare.mul(0.95), pit(d)), rim.mul(0.9)).mul(smoothstep(0, 0.2, vis)))
        col.assign(mix(vec3(0.021, 0.0155, 0.008), vec3(0.08, 0.063, 0.036), crumb.mul(0.75).add(rim.mul(0.35))))
        col.assign(mix(col, mix(vec3(0.02, 0.024, 0.009), vec3(0.06, 0.07, 0.024), crumb), mossy.mul(t.mul(0.75).oneMinus())))
        col.assign(mix(col, vec3(0.052, 0.042, 0.027).mul(crumb.mul(0.3).add(0.85)), stony.mul(0.8)))
        col.mulAssign(mix(1, mix(0.4, 0.13, stony), t).mul(mix(1, 0.32, dark)).mul(mix(1, 0.7, smoothstep(0.06, 0.092, e))))
        const w = float(0.0024), high = (o: N) => {
          const k = print(o, sp).toVar()
          return pit(k).mul(-DEEP).add(smoothstep(0.022, 0.006, k).mul(smoothstep(-0.004, 0.005, k)).mul(0.0085))
        }
        const h0 = high(q).toVar()
        const g = vec2(high(q.add(vec2(w, 0))).sub(h0), high(q.add(vec2(0, w))).sub(h0)).div(w.mul(sz.max(0.01))).clamp(-1.6, 1.6).toVar()
        pT.assign(vec2(g.x.mul(vR.x).sub(g.y.mul(vR.y)), g.x.mul(vR.y).add(g.y.mul(vR.x))).div(0.0105))
        h.assign(crumb.mul(soil).mul(mix(0.42, 0.06, stony)).add(soil.mul(-0.7)))
        pR.assign(mix(0.92, 0.6, t))
      }).ElseIf(kind.lessThan(1.5), () => {
        const d = float(1).toVar()
        for (let i = 0; i < 14; i++) {
          const a = i * 2.4, r = 0.011 * Math.sqrt(i) + 0.004
          d.assign(min(d, length(p.sub(vec2(Math.cos(a) * r * 1.3, Math.sin(a) * r)).mul(vec2(1, 0.75))).sub(0.0085)))
        }
        const in_ = smoothstep(0.0015, -0.0015, d)
        al.assign(in_.mul(vis.add(0.35).min(1)))
        col.assign(vec3(0.03, 0.021, 0.012).mul(n.add(1)))
        h.assign(smoothstep(0.002, -0.009, d).mul(1.6))
        pR.assign(mix(0.85, 0.42, vis))
      }).ElseIf(kind.lessThan(2.5), () => {
        const c = fract(p.mul(26)).sub(0.5), id = floor(p.mul(26))
        const q = fract(sin(T.dot(id, vec2(12.98, 78.2))).mul(43758.5))
        const stub = smoothstep(0.19, 0.1, length(c.add(q.sub(0.5).mul(0.5)))).mul(T.step(0.35, q))
        const area = smoothstep(0.34, 0.12, length(p).add(n2.mul(0.24)))
        al.assign(max(stub.mul(0.85), 0.34).mul(area).mul(vis.add(0.25).min(1)))
        col.assign(mix(vec3(0.07, 0.056, 0.03), vec3(0.3, 0.29, 0.14), stub))
      }).ElseIf(kind.lessThan(3.5), () => {
        const e = length(p.mul(vec2(1.9, 1.05))).add(n2.mul(0.16))
        const a = smoothstep(0.52, 0.34, e)
        al.assign(a.mul(0.62).mul(vis))
        const st = vnoise(vec2(p.x.mul(20).add(p.y.mul(6)), p.y.mul(110)))
        col.assign(mix(vec3(0.075, 0.058, 0.03), vec3(0.155, 0.12, 0.062), st))
        h.assign(smoothstep(0.55, 0.3, e).mul(-7).add(st.mul(0.2)))
      }).Else(() => {
        const d = float(1).toVar()
        const tn = vR.z.mul(6.283).toVar(), cs = cos(tn).toVar(), sn = sin(tn).toVar()
        const o = vec2(p.x.mul(cs).sub(p.y.mul(sn)), p.x.mul(sn).add(p.y.mul(cs))).toVar()
        for (let i = 0; i < 7; i++) {
          const a = i * 2.4 + 0.7, r = i === 0 ? 0 : 0.02 + 0.017 * i
          d.assign(min(d, length(o.sub(vec2(Math.cos(a) * r, Math.sin(a) * r)).mul(vec2(1, i % 2 ? 0.7 : 1.2))).sub(i === 0 ? 0.034 : 0.019 * (1 - i * 0.09))))
        }
        d.addAssign(n.mul(0.016).add(n2.mul(0.02)))
        const far = length(p.mul(vec2(1.35, 0.8)))
        for (const [f, big, keep] of [[17, 0.0105, 0.62], [34, 0.0058, 0.75], [61, 0.0033, 0.8]] as const) {
          const u = vP.mul(f).toVar(), id = floor(u).toVar()
          const r1 = fract(sin(T.dot(id, vec2(12.98, 78.2))).mul(43758.5)).toVar(), r2 = fract(r1.mul(91.7)).toVar(), r3 = fract(r1.mul(337.3)).toVar()
          const c = fract(u).sub(0.5).sub(vec2(r2, r3).sub(0.5).mul(0.55)).div(f)
          const rad = r3.mul(0.7).add(0.45).mul(big)
          const on = T.step(r1, float(keep).mul(smoothstep(0.34, 0.03, far)).mul(sz.mul(0.5).add(0.5)))
          d.assign(min(d, T.select(on.greaterThan(0.5), length(c).sub(rad), 1)))
        }
        al.assign(smoothstep(0.0012, -0.0012, d).mul(0.95))
        col.assign(mix(vec3(0.026, 0.009, 0.006), vec3(0.115, 0.006, 0.0012), vis).mul(smoothstep(-0.018, 0, d).mul(0.55).add(0.45)))
        h.assign(smoothstep(0.001, -0.005, d).mul(0.5))
        pR.assign(mix(0.85, 0.4, vis))
      })
      pA.assign(al)
      const ux = vP.dFdx(), uy = vP.dFdy(), hx = h.dFdx(), hy = h.dFdy()
      const det = ux.x.mul(uy.y).sub(ux.y.mul(uy.x)).toVar()
      const inv = T.select(det.abs().greaterThan(1e-9), float(1).div(det), 0)
      pG.assign(vec2(hx.mul(uy.y).sub(hy.mul(ux.y)), hy.mul(ux.x).sub(hx.mul(uy.x))).mul(inv).clamp(-160, 160).add(pT))
      return vec4(col, 1)
    })()
    m.opacityNode = pA
    m.roughnessNode = pR
    m.setupSpecular = () => {
      const f = mix(0.22, 0.2, smoothstep(3.4, 3.6, vB.x)).toVar()
      T.specularColor.assign(vec3(f.mul(0.04)))
      T.specularColorBlended.assign(vec3(f.mul(0.04)))
      T.specularF90.assign(f)
    }
    m.normalNode = toView(normalize(vN.sub(vec3(pG.x, 0, pG.y).mul(0.0105))))
    m.aoNode = tex.canopyAO(vec3(vP.x, 0, vP.y), 0).mul(0.85).add(0.15)
    const me = new THREE.Mesh(g, m)
    me.frustumCulled = false
    me.receiveShadow = true
    me.renderOrder = 3
    this.group.add(me)
  }
  update(eye: THREE.Vector3, dt: number, lod: number) {
    const l = this.last
    l.t += dt
    if (l.v === this.traces.version && Math.hypot(eye.x - l.x, eye.z - l.z) < 1.5 && l.t < 2) return
    if (l.t < 0.12 && Math.hypot(eye.x - l.x, eye.z - l.z) < 3) return
    l.v = this.traces.version
    l.x = eye.x
    l.z = eye.z
    l.t = 0
    const R = Math.min(34 * Math.sqrt(lod), 90)
    const list: { t: Parameters<Parameters<Traces['near']>[3]>[0]; d: number }[] = []
    this.traces.near(eye.x, eye.z, R, (t, d) => list.push({ t, d }))
    list.sort((a, b) => a.d - b.d)
    this.stamp(eye)
    const n = Math.min(CAP, list.length)
    const A = this.a.array as Float32Array, B = this.b.array as Float32Array
    for (let i = 0; i < n; i++) {
      const t = list[i]!.t
      const k = TRACE.indexOf(t.kind)
      const span = (k === 0 ? (t.species === 1 ? 0.6 : t.species === 4 ? 0.17 : 0.31) : k === 1 ? 0.14 : k === 2 ? 0.9 : k === 3 ? (t.species === 1 ? 2.7 : t.species === 4 ? 0.5 : 1.7) : 0.8) * Math.max(0.55, t.size)
      A.set([t.x, t.z, t.yaw, span], i * 4)
      const w = this.traces.world
      const on = k !== 0 ? 0 : w.d.detail[w.idx(t.x, t.z) * 4 + 1]! > 70 ? 0.2 : ({ moss: 0.1, gravel: 0.2, rock: 0.2 } as Record<string, number>)[w.groundAt(t.x, t.z)] ?? 0
      B.set([k + on, t.species, k === 4 ? clamp(1 - this.traces.age(t) / 1.2) : clamp(this.traces.visible(t) * 1.15), k === 3 ? span : Math.max(0.55, t.size) * (k === 0 ? 1.25 : 1)], i * 4)
    }
    this.geo.instanceCount = n
    this.a.needsUpdate = this.b.needsUpdate = true
  }
  stamp(eye: THREE.Vector3) {
    const D = this.tex.treadData, half = (TREAD * TREAD_M) / 2
    const ox = Math.round((eye.x - half) / TREAD_M) * TREAD_M, oz = Math.round((eye.z - half) / TREAD_M) * TREAD_M
    this.tex.treadO.value.set(ox, oz)
    for (let i = 0; i < D.length; i += 4) {
      D[i] = D[i + 1] = 0
      D[i + 2] = D[i + 3] = 128
    }
    this.traces.near(eye.x, eye.z, half * 1.42, (t) => {
      const blood = t.kind === 'blood'
      const vis = blood ? 1 - clamp(this.traces.age(t) / 14) : clamp(1 - this.traces.age(t) / (t.kind === 'bed' ? 30 : 9))
      const big = t.species === 1 ? 1.35 : t.species === 4 ? 0.5 : 1
      const r = t.kind === 'bed' ? 1.05 * big : t.kind === 'browse' ? 0.7 : t.kind === 'scat' ? 0.4 : blood ? 0.55 : 0.42 * big
      const c = r / TREAD_M, cx = (t.x - ox) / TREAD_M - 0.5, cz = (t.z - oz) / TREAD_M - 0.5
      const fx = Math.sin(t.yaw) * 0.5 + 0.5, fz = -Math.cos(t.yaw) * 0.5 + 0.5
      const p = (t.kind === 'bed' ? 1 : blood ? 0.3 : t.kind === 'track' ? 0.8 : 0.6) * vis * 255
      for (let y = Math.max(0, Math.ceil(cz - c)); y <= Math.min(TREAD - 1, cz + c); y++)
        for (let x = Math.max(0, Math.ceil(cx - c)); x <= Math.min(TREAD - 1, cx + c); x++) {
          const q = 1 - Math.hypot(x - cx, y - cz) / c
          if (q <= 0) continue
          const i = (y * TREAD + x) * 4, k = Math.min(1, q * 1.8)
          if (p * k > D[i]!) {
            D[i] = p * k
            D[i + 2] = fx * 255
            D[i + 3] = fz * 255
          }
          if (blood) D[i + 1] = Math.max(D[i + 1]!, vis * k * 255)
        }
    })
    this.tex.tread.needsUpdate = true
  }
}

interface Mote { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; life: number; r0: number; r1: number; a: number; k: number; drag: number }
export class Air {
  group = new THREE.Group()
  motes: Mote[] = []
  geo: THREE.InstancedBufferGeometry
  a: THREE.InstancedBufferAttribute
  b: THREE.InstancedBufferAttribute
  rain: THREE.Mesh
  leaves: THREE.Mesh
  rng = new Rng(88)
  tmp = { x: 0, z: 0 }
  constructor(tex: WorldTextures) {
    const quad = (n: number) => {
      const g = new THREE.InstancedBufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3))
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
      g.setIndex([0, 1, 2, 0, 2, 3])
      g.instanceCount = n
      return g
    }
    const g = (this.geo = quad(0))
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(400 * 4), 4)
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(400 * 4), 4)
    g.setAttribute('iA', this.a)
    g.setAttribute('iB', this.b)
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }) as N
    const vB = varying(vec4(), 'pB')
    m.positionNode = Fn(() => {
      const A = attribute('iA', 'vec4'), q = attribute('position', 'vec3')
      vB.assign(attribute('iB', 'vec4'))
      const rt = vec3(T.cameraViewMatrix[0].x, T.cameraViewMatrix[1].x, T.cameraViewMatrix[2].x), up = vec3(T.cameraViewMatrix[0].y, T.cameraViewMatrix[1].y, T.cameraViewMatrix[2].y)
      const p = A.xyz.add(rt.mul(q.x.mul(A.w))).add(up.mul(q.y.mul(A.w)))
      positionPrevious.assign(p)
      return p
    })()
    const lum = U.ambient.mul(0.3).add(U.sunColor.mul(0.1))
    m.colorNode = Fn(() => {
      const c = uv().sub(0.5)
      const n = vnoise(c.mul(5).add(vB.y.mul(17))).mul(0.6).add(vnoise(c.mul(11).add(vB.y.mul(31))).mul(0.4))
      const d = smoothstep(0.5, 0.08, length(c).add(n.sub(0.5).mul(0.35)))
      const tint = T.select(vB.z.lessThan(0.5), vec3(1), T.select(vB.z.lessThan(1.5), vec3(0.28, 0.21, 0.13), vec3(0.16, 0.01, 0.006)))
      return vec4(lum.mul(tint), d.mul(vB.x))
    })()
    const me = new THREE.Mesh(g, m)
    me.frustumCulled = false
    me.renderOrder = 6
    this.group.add(me)

    const rnd = (n: number, seed: number) => {
      const r = new Rng(seed)
      return new THREE.InstancedBufferAttribute(new Float32Array(n * 4).map(() => r.next()), 4)
    }
    const rg = quad(5200)
    rg.setAttribute('iR', rnd(5200, 5))
    const rm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }) as N
    const vF = varying(float(), 'rF')
    rm.positionNode = Fn(() => {
      const R = attribute('iR', 'vec4'), q = attribute('position', 'vec3')
      const box = mix(9, 46, R.w.mul(R.w)).toVar()
      const vel = vec3(U.wind.x.mul(0.85), float(-8.6).sub(R.w.mul(1.4)), U.wind.y.mul(0.85)).toVar()
      const at = (t: N) => {
        const w = vec3(R.x, R.y, R.z).mul(box).add(vel.mul(t))
        return fract(w.sub(U.eye).div(box).add(0.5)).sub(0.5).mul(box).add(U.eye)
      }
      const c = at(U.time).toVar()
      const to = normalize(T.cameraPosition.sub(c))
      const dir = normalize(vel)
      const sd = normalize(T.cross(dir, to))
      const d = T.cameraPosition.sub(c).length()
      const show = T.step(R.x.mul(0.93).add(R.z.mul(0.05)), U.rain).mul(T.step(tex.groundH(c.xz), c.y)).mul(float(1).sub(tex.splatAt(c.xz, 1).r.mul(0.55)))
      vF.assign(show.mul(smoothstep(0.7, 2.4, d)).mul(smoothstep(27, 12, d).mul(0.75).add(0.25)))
      const p = c.add(sd.mul(q.x.mul(d.mul(0.0008).add(0.0016)))).add(dir.mul(q.y.mul(0.46))).toVar()
      positionPrevious.assign(p)
      return p
    })()
    rm.colorNode = Fn(() => {
      const u = uv()
      const e = smoothstep(0, 0.3, u.y).mul(smoothstep(1, 0.6, u.y))
      return vec4(U.ambient.mul(0.42).add(U.horizon.mul(0.35)), e.mul(vF).mul(0.52))
    })()
    this.rain = new THREE.Mesh(rg, rm)
    this.rain.frustumCulled = false
    this.rain.renderOrder = 7
    const lg = quad(170)
    lg.setAttribute('iR', rnd(170, 9))
    const lm = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.7 }) as N
    lm.positionNode = Fn(() => {
      const R = attribute('iR', 'vec4'), q = attribute('position', 'vec3')
      const B = 44
      const f = (prev: boolean) => {
        const adv = prev ? U.advPrev : U.adv
        const t = U.time.sub(prev ? U.dt : 0)
        const w = vec3(R.x.mul(B).add(adv.x.mul(R.w.mul(0.4).add(0.5))).add(sin(t.mul(1.7).add(R.y.mul(40))).mul(0.5)), R.y.mul(17).sub(t.mul(R.w.mul(0.5).add(0.75))), R.z.mul(B).add(adv.y.mul(R.w.mul(0.4).add(0.5))).add(cos(t.mul(1.3).add(R.x.mul(40))).mul(0.5)))
        const o = vec3(fract(w.x.sub(U.eye.x).div(B).add(0.5)).sub(0.5).mul(B).add(U.eye.x), fract(w.y.div(17)).mul(17), fract(w.z.sub(U.eye.z).div(B).add(0.5)).sub(0.5).mul(B).add(U.eye.z)).toVar()
        const c = tex.splatAt(o.xz, 2).r
        const k = smoothstep(0.15, 0.4, c).mul(0.055)
        const a = t.mul(R.w.mul(3).add(2)).add(R.x.mul(30)), b = t.mul(2.3).add(R.z.mul(50))
        const x = q.x.mul(k), y = q.y.mul(k).mul(0.62)
        const v = vec3(x.mul(cos(a)), y.mul(cos(b)).add(x.mul(sin(a))), y.mul(sin(b)))
        return vec3(o.x, tex.groundH(o.xz).add(o.y), o.z).add(v)
      }
      positionPrevious.assign(f(true))
      return f(false)
    })()
    lm.colorNode = Fn(() => {
      const u = uv().sub(0.5)
      return vec4(mix(vec3(0.36, 0.2, 0.05), vec3(0.42, 0.3, 0.08), vnoise(u.mul(9))), 1)
    })()
    lm.maskNode = length(uv().sub(0.5).mul(vec2(1, 1.35))).lessThan(0.45)
    this.leaves = new THREE.Mesh(lg, lm)
    this.leaves.frustumCulled = false
    this.group.add(this.rain, this.leaves)
  }
  puff(x: number, y: number, z: number, v: [number, number, number], o: { life: number; r0: number; r1: number; a: number; k?: number; drag?: number }) {
    if (this.motes.length > 380) this.motes.shift()
    this.motes.push({ x, y, z, vx: v[0], vy: v[1], vz: v[2], t: 0, life: o.life, r0: o.r0, r1: o.r1, a: o.a, k: o.k ?? 0, drag: o.drag ?? 2 })
  }
  update(dt: number, wind: (x: number, z: number, o: { x: number; z: number }) => { x: number; z: number }) {
    let n = 0
    const A = this.a.array as Float32Array, B = this.b.array as Float32Array
    for (const m of this.motes) {
      m.t += dt
      if (m.t >= m.life) continue
      wind(m.x, m.z, this.tmp)
      const d = 1 - Math.exp(-m.drag * dt)
      m.vx += (this.tmp.x - m.vx) * d
      m.vz += (this.tmp.z - m.vz) * d
      m.vy += (0.05 - m.vy) * d
      m.x += m.vx * dt
      m.y += m.vy * dt
      m.z += m.vz * dt
      const q = m.t / m.life
      A.set([m.x, m.y, m.z, m.r0 + (m.r1 - m.r0) * Math.sqrt(q)], n * 4)
      B.set([m.a * (1 - q) * Math.min(1, q * 14), (m.life * 7.13) % 1, m.k, 0], n * 4)
      this.motes[n++] = m
    }
    this.motes.length = n
    this.geo.instanceCount = n
    this.a.needsUpdate = this.b.needsUpdate = true
    this.rain.visible = (U.rain.value as number) > 0.02
  }
}

export class Arrows {
  group = new THREE.Group()
  pool: THREE.Group[] = []
  constructor(sh: THREE.Material, hd: THREE.Material, fl: THREE.Material) {
    for (let i = 0; i < 14; i++) {
      const g = new THREE.Group()
      for (const m of arrowMesh(sh, hd, fl)) {
        m.castShadow = true
        g.add(m)
      }
      g.visible = false
      this.pool.push(g)
      this.group.add(g)
    }
  }
  update(shots: Shot[], rigOf: (id: number) => Rig | null) {
    const list = shots.filter((s) => s.weapon === 'bow' && (s.alive || s.stuck)).slice(-14)
    this.pool.forEach((g, i) => {
      const s = list[i]
      g.visible = !!s
      if (!s) return
      let x = s.x, y = s.y, z = s.z
      const d = new THREE.Vector3(s.vx, s.vy, s.vz)
      if (d.length() < 0.001) d.set(0, -1, 0)
      d.normalize()
      const back = s.stuck ? 0.52 : 0.72
      if (s.stuck?.animal) {
        const r = rigOf(s.stuck.animal.id)
        if (r) [x, y, z] = r.boneWorld(s.stuck.bone, s.stuck.at)
      }
      g.position.set(x - d.x * back, y - d.y * back, z - d.z * back)
      g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), d)
    })
  }
}
