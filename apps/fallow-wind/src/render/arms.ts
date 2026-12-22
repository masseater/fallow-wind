import * as THREE from 'three/webgpu'
import { clamp, damp, lerp, smooth } from '../core/math.ts'
import { fall } from '../sim/ballistics.ts'
import type { ArmsData, Solid } from './armsdf.ts'
import { MeshBuilder, type V3 } from './geom.ts'
import { U } from './shared.ts'
import { T, type N } from './tsl.ts'

const { Fn, float, vec3, mix, smoothstep, max, positionGeometry, fract, floor, dot, sin } = T

const h3 = Fn(([p]: N[]) => fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453)))
const n3 = Fn(([p]: N[]) => {
  const i = floor(p).toVar(), f = fract(p).toVar(), u = f.mul(f).mul(float(3).sub(f.mul(2)))
  const g = (x: number, y: number, z: number) => h3(i.add(vec3(x, y, z)))
  return mix(mix(mix(g(0, 0, 0), g(1, 0, 0), u.x), mix(g(0, 1, 0), g(1, 1, 0), u.x), u.y), mix(mix(g(0, 0, 1), g(1, 0, 1), u.x), mix(g(0, 1, 1), g(1, 1, 1), u.x), u.y), u.z)
})
const bumped = (h: (p: N, mk: N) => N, q: N, mk: N) => {
  const n = T.normalView, p = T.positionView
  const dx = p.dFdx(), dy = p.dFdy()
  const r1 = dy.cross(n), r2 = n.cross(dx)
  const det = dx.dot(r1)
  const h0 = h(q, mk), gx = h(q.add(q.dFdx()), mk.add(mk.dFdx())).sub(h0), gy = h(q.add(q.dFdy()), mk.add(mk.dFdy())).sub(h0)
  return det.abs().mul(n).sub(r1.mul(gx).add(r2.mul(gy)).mul(det.sign())).normalize()
}
type Mat = 'wood' | 'steel' | 'black' | 'leather' | 'wool' | 'rubber' | 'brass' | 'fletch' | 'limb' | 'riser' | 'glass'
const material = (k: Mat) => {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: k === 'steel' ? 0.3 : k === 'brass' ? 0.8 : 0, side: k === 'fletch' ? THREE.DoubleSide : THREE.FrontSide }) as N
  const p = positionGeometry
  if (k === 'wood' || k === 'limb' || k === 'riser') {
    const p = k === 'wood' ? positionGeometry : positionGeometry.xzy
    const w = n3(p.mul(vec3(40, 40, 5)))
    const g = sin(p.y.mul(k === 'wood' ? 240 : 420).add(p.x.mul(180)).add(w.mul(k === 'wood' ? 7 : 4)).add(p.z.mul(9))).mul(0.5).add(0.5)
    const pore = n3(p.mul(vec3(900, 900, 60)))
    m.colorNode = mix(vec3(0.07, 0.031, 0.013), vec3(0.17, 0.082, 0.034), g.mul(0.65).add(w.mul(0.35))).mul(pore.mul(0.4).add(0.75)).mul(1.35)
    if (k === 'limb') {
      const edge = smoothstep(0.17, 0.08, T.uv().x.mul(2).fract().sub(0.5).abs())
      m.colorNode = mix(m.colorNode, vec3(0.36, 0.24, 0.11).mul(w.mul(0.3).add(0.8)), edge.mul(0.85))
    }
    m.roughnessNode = pore.mul(0.16).add(0.38)
  } else if (k === 'steel') {
    const w = n3(p.mul(vec3(600, 600, 40)))
    m.colorNode = vec3(0.036, 0.0355, 0.035).mul(w.mul(0.3).add(0.85))
    m.roughnessNode = w.mul(0.12).add(0.32)
  } else if (k === 'black') {
    m.colorNode = vec3(0.016, 0.0165, 0.017).mul(n3(p.mul(500)).mul(0.4).add(0.8))
    m.roughnessNode = float(0.52)
  } else if (k === 'leather') {
    const a = n3(p.mul(620)), b = n3(p.mul(70))
    const crease = smoothstep(0.42, 0.5, n3(p.mul(vec3(330, 330, 330)))).mul(0.2).add(0.8)
    const mk = T.attribute('mark', 'vec4')
    const occ = smoothstep(0.25, 0.92, mk.x)
    const seamOf = (mk: N) => smoothstep(0.2, 0.02, mk.z)
    const stitchOf = (mk: N) => smoothstep(0.05, 0.02, mk.z.sub(0.3).abs()).mul(T.step(0.45, fract(mk.y.mul(34))))
    const foldOf = (p: N, mk: N) => sin(mk.y.mul(85).add(n3(p.mul(120)).mul(4))).mul(0.5).add(0.5).pow(3).mul(smoothstep(0.16, 0.02, mk.y.sub(0.36).abs()).max(smoothstep(0.1, 0.02, mk.y.sub(0.72).abs())))
    const worn = smoothstep(0.9, 1, mk.x).mul(smoothstep(0.42, 0.62, n3(p.mul(110))))
    const seam = seamOf(mk), stitch = stitchOf(mk), fold = foldOf(p, mk)
    m.colorNode = mix(mix(vec3(0.1, 0.058, 0.03), vec3(0.17, 0.104, 0.055), b), vec3(0.3, 0.215, 0.135), worn.mul(0.45)).mul(a.mul(0.35).add(0.8)).mul(crease).mul(fold.mul(-0.35).add(1)).mul(seam.mul(-0.75).add(1)).add(stitch.mul(vec3(0.16, 0.13, 0.08))).mul(occ.mul(0.72).add(0.28))
    m.roughnessNode = a.mul(0.2).add(0.52).add(fold.mul(0.15))
    m.aoNode = occ
    m.normalNode = bumped((q, k) => n3(q.mul(260)).mul(0.5).add(n3(q.mul(900)).mul(0.16)).sub(foldOf(q, k).mul(0.9)).sub(seamOf(k).mul(1.3)).add(stitchOf(k).mul(0.5)).mul(0.0005), p, mk)
  } else if (k === 'wool') {
    const wv = sin(p.x.add(p.z).mul(1500)).mul(sin(p.y.add(p.z.mul(0.3)).mul(1500))).mul(smoothstep(1.4, 0.35, p.y.mul(1500).fwidth().max(p.z.mul(1500).fwidth()))).mul(0.5).add(0.5)
    const spot = (f: number, o: number, e: number) => smoothstep(e, e + 0.012, n3(p.mul(f).add(o)).mul(0.62).add(n3(p.mul(f * 2.7).add(o)).mul(0.26)).add(n3(p.mul(f * 7).add(o)).mul(0.12)))
    const rip = (c: N) => smoothstep(0.1, 0.03, fract(c.mul(125)).sub(0.5).abs()).mul(smoothstep(0.7, 0.2, c.mul(125).fwidth()))
    const crumple = (q: N) => n3(q.mul(vec3(64, 52, 30)).add(n3(q.mul(26)).mul(0.9))).sub(0.5).abs().mul(2).oneMinus().pow(3).add(n3(q.mul(vec3(150, 130, 80))).mul(0.35))
    const occ = smoothstep(0.35, 0.95, T.attribute('mark', 'vec4').x)
    m.aoNode = occ
    m.colorNode = mix(mix(mix(vec3(0.075, 0.074, 0.043), vec3(0.036, 0.046, 0.022), spot(30, 0, 0.5)), vec3(0.052, 0.034, 0.019), spot(34, 9, 0.55)), vec3(0.014, 0.014, 0.011), spot(42, 23, 0.6)).mul(max(rip(p.x.add(p.z)), rip(p.y)).mul(0.22).add(0.95)).mul(wv.mul(0.5).add(0.68)).mul(occ.mul(0.65).add(0.35))
    m.roughnessNode = float(0.96)
    m.colorNode = m.colorNode.mul(crumple(p).mul(0.28).add(0.8))
    m.normalNode = bumped((q) => crumple(q).mul(0.0015), p, T.attribute('mark', 'vec4'))
  } else if (k === 'glass') {
    const e = p.xy.length().div(0.02)
    m.colorNode = vec3(0.004, 0.006, 0.01)
    m.roughnessNode = float(0.08)
    m.emissiveNode = U.horizon.mul(vec3(0.35, 0.5, 0.75)).mul(smoothstep(1.1, 0.2, p.sub(vec3(-0.006, 0.007, 0)).xy.length().div(0.02)).mul(0.5).add(0.12)).mul(smoothstep(1, 0.86, e))
  } else {
    m.colorNode = k === 'rubber' ? vec3(0.02, 0.019, 0.018) : k === 'brass' ? vec3(0.42, 0.27, 0.09) : k === 'fletch' ? vec3(0.34, 0.3, 0.24) : vec3(0.02)
    m.roughnessNode = float(k === 'brass' ? 0.3 : 0.8)
  }
  m.colorNode = m.colorNode.mul(U.wet.mul(-0.18).add(1))
  return m as THREE.Material
}
const lathe = (pts: [number, number][], seg = 28) => {
  const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), seg)
  if (pts[0]![1] > pts[pts.length - 1]![1]) {
    const a = g.index!.array
    for (let i = 0; i < a.length; i += 3) [a[i], a[i + 1]] = [a[i + 1]!, a[i]!]
  }
  g.rotateX(-Math.PI / 2)
  g.computeVertexNormals()
  return g
}

export interface ArmsState {
  weapon: 'rifle' | 'bow'
  aim: number
  scope: number
  bolt: number
  draw: number
  nocked: boolean
  lower: number
  sway: [number, number]
  bob: [number, number]
  recoil: number
  turn: [number, number]
  shade: number
}
export class Arms {
  root = new THREE.Group()
  rifle = new THREE.Group()
  bow = new THREE.Group()
  boltG = new THREE.Group()
  pullG = new THREE.Group()
  arrow = new THREE.Group()
  string: THREE.Mesh
  limbs: { mesh: THREE.Mesh; base: Float32Array; sign: number }[] = []
  sun = new THREE.DirectionalLight(0xffffff, 1)
  hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1)
  mats = new Map<Mat, THREE.Material>()
  pins: THREE.Mesh[] = []
  t = 0
  up = 0
  constructor(d: ArmsData, scene: THREE.Scene) {
    const M = (k: Mat) => {
      let m = this.mats.get(k)
      if (!m) this.mats.set(k, (m = material(k)))
      return m
    }
    const geo = (s: Solid) => {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(s.pos, 3))
      g.setAttribute('normal', new THREE.BufferAttribute(s.nor, 3))
      g.setAttribute('mark', new THREE.BufferAttribute(s.mark, 4))
      g.setIndex(new THREE.BufferAttribute(s.idx, 1))
      return g
    }
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry, k: Mat) => {
      const m = new THREE.Mesh(g, M(k))
      m.frustumCulled = false
      to.add(m)
      return m
    }
    const R = this.rifle
    add(R, geo(d.stock), 'wood')
    add(R, geo(d.right), 'leather')
    add(R, geo(d.left), 'leather')
    add(R, geo(d.sR), 'wool')
    add(R, geo(d.sL), 'wool')
    add(R, lathe([[0, 0.7], [0.0062, 0.7], [0.0082, 0.698], [0.0082, 0.5], [0.0092, 0.3], [0.0122, 0.15], [0.0132, 0.1], [0.0132, 0.06]]), 'steel')
    add(R, lathe([[0.0138, 0.12], [0.0152, 0.118], [0.0152, -0.095], [0.0125, -0.115], [0, -0.118]]), 'steel')
    const butt = new THREE.Mesh(new THREE.BoxGeometry(0.037, 0.122, 0.014), M('rubber'))
    butt.position.set(0, -0.091, 0.428)
    R.add(butt)
    const sc = new THREE.Group()
    sc.position.y = 0.052
    R.add(sc)
    add(sc, lathe([[0.0185, 0.2], [0.0225, 0.198], [0.0225, 0.155], [0.0132, 0.115], [0.0132, -0.055], [0.0185, -0.08], [0.0195, -0.13], [0.0178, -0.133], [0.0165, -0.12]], 48), 'black')
    for (const [r, z, s] of [[0.0205, 0.19, 1], [0.0176, -0.124, -1]] as const) {
      const l = add(sc, new THREE.CircleGeometry(r, 32), 'glass')
      l.position.z = z
      if (s < 0) l.rotation.y = Math.PI
    }
    const tur = lathe([[0, 0.0145], [0.0085, 0.0145], [0.0092, 0.0125], [0.0092, 0.002], [0.0075, 0]], 20)
    const t1 = add(sc, tur, 'black')
    t1.rotation.x = Math.PI / 2
    t1.position.set(0, 0.012, 0.0)
    const t2 = add(sc, tur, 'black')
    t2.rotation.y = -Math.PI / 2
    t2.position.set(0.012, 0, 0.0)
    for (const z of [0.045, -0.062]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0148, 0.0032, 10, 26), M('steel'))
      ring.position.z = -z
      ring.scale.z = 2
      sc.add(ring)
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.026, 0.013), M('steel'))
      foot.position.set(0, -0.025, -z)
      sc.add(foot)
    }
    const guard = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.0019, 8, 24, Math.PI * 1.1), M('steel'))
    guard.rotation.set(0, Math.PI / 2, Math.PI)
    guard.position.set(0, -0.036, 0.022)
    guard.scale.set(1.25, 1, 1)
    R.add(guard)
    const trg = new MeshBuilder()
    trg.tube([[0, -0.034, 0.02], [0, -0.044, 0.0235], [0, -0.053, 0.019]], [0.0022, 0.002, 0.0015], 8, () => [0, 0, 0])
    add(R, trg.build(), 'steel')
    add(this.boltG, lathe([[0.0085, 0.02], [0.0085, -0.12], [0.012, -0.122], [0.012, -0.145], [0.008, -0.152], [0, -0.152]], 18), 'steel')
    const hb = new MeshBuilder()
    hb.tube([[0, 0, 0.095], [0.022, -0.012, 0.097], [0.044, -0.032, 0.104]], [0.0046, 0.004, 0.0036], 10, () => [0, 0, 0])
    add(this.boltG, hb.build(), 'steel')
    const kb = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 16, 12), M('steel'))
    kb.position.set(0.048, -0.036, 0.105)
    this.boltG.add(kb)
    R.add(this.boltG)

    const B = this.bow
    const ris = new MeshBuilder()
    const rp: V3[] = []
    const rr: number[] = []
    for (let i = 0; i <= 26; i++) {
      const y = lerp(-0.24, 0.24, i / 26)
      const s = Math.abs(y)
      rp.push([0.012 * smooth(0.03, 0.08, y) * smooth(0.2, 0.1, y) * -1, y, 0.012 * Math.cos(y * 9) - 0.02 * smooth(0.06, 0.24, s) - 0.012 * Math.exp(-((y * 26) ** 2))])
      rr.push(0.0145 + 0.0065 * smooth(0.05, 0.1, s) - 0.007 * smooth(0.14, 0.24, s))
    }
    ris.tube(rp, rr, 16, () => [0, 0, 0])
    add(B, ris.build(), 'riser')
    for (const s of [1, -1]) {
      const g = new MeshBuilder()
      const N1 = 22, pth: V3[] = [], rad: number[] = []
      for (let i = 0; i <= N1; i++) {
        const t = i / N1
        pth.push([0, s * (0.2 + 0.62 * t), -0.018 + 0.0 * t - 0.03 * Math.sin(t * 2.4) + 0.23 * t * t - 0.09 * Math.pow(t, 6)])
        rad.push(lerp(0.0155, 0.0075, t))
      }
      g.tube(pth, rad, 10, () => [0, 0, 0])
      const ge = g.build()
      const a = ge.getAttribute('position') as THREE.BufferAttribute
      for (let i = 0; i < a.count; i++) {
        const k = Math.floor(i / 11)
        a.setZ(i, pth[k]![2] + (a.getZ(i) - pth[k]![2]) * 0.36)
      }
      ge.computeVertexNormals()
      const me = add(B, ge, 'limb')
      this.limbs.push({ mesh: me, base: (a.array as Float32Array).slice(), sign: s })
    }
    const sg = new THREE.BufferGeometry()
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 5 * 3), 3))
    sg.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(3 * 5 * 3).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3))
    const si: number[] = []
    for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) si.push(r * 5 + c, r * 5 + c + 1, r * 5 + 6 + c, r * 5 + c, r * 5 + 6 + c, r * 5 + 5 + c)
    sg.setIndex(si)
    this.string = add(B, sg, 'fletch')
    add(B, geo(d.grip), 'leather')
    add(B, geo(d.sG), 'wool')
    add(this.pullG, geo(d.pull), 'leather')
    add(this.pullG, geo(d.sP), 'wool')
    B.add(this.pullG)
    this.arrow.add(...arrowMesh(M('black'), M('steel'), M('fletch')))
    B.add(this.arrow)
    const pm = new THREE.MeshBasicNodeMaterial() as N
    pm.colorNode = T.attribute('color', 'vec3')
    for (const [i, c] of [[0, [0.02, 0.5, 0.05]], [1, [0.6, 0.35, 0.02]], [2, [0.6, 0.03, 0.02]]] as const) {
      const g = new THREE.SphereGeometry(0.0016, 10, 8)
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).map((_, q) => c[q % 3]!), 3))
      const s = new THREE.Mesh(g, pm)
      s.userData.i = i
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0006, 0.0006, 0.03, 6).rotateZ(Math.PI / 2).translate(-0.0165, 0, 0), M('black'))
      s.add(rod)
      this.root.add(s)
      this.pins.push(s)
    }
    this.root.add(R, B)
    scene.add(this.root, this.sun, this.sun.target, this.hemi)
  }
  update(dt: number, s: ArmsState, q: THREE.Quaternion) {
    this.t += dt
    const iq = q.clone().invert()
    this.sun.position.copy(U.sunDir.value as THREE.Vector3).applyQuaternion(iq)
    this.sun.color.copy(U.sunColor.value as THREE.Color).multiplyScalar(s.shade)
    this.hemi.position.set(0, 1, 0).applyQuaternion(iq)
    this.hemi.color.copy(U.ambient.value as THREE.Color).multiplyScalar(0.45 + 0.55 * s.shade)
    this.hemi.groundColor.copy(U.bounce.value as THREE.Color).multiplyScalar(0.45 + 0.55 * s.shade)
    const rifle = s.weapon === 'rifle'
    this.rifle.visible = rifle && s.scope < 0.85 && s.lower < 0.98
    this.bow.visible = !rifle && s.lower < 0.98
    this.up = damp(this.up, rifle && s.bolt > 0.01 ? 1 : 0, 9, dt)
    const a = smooth(0, 1, s.aim) * (rifle ? 0.6 - 0.25 * this.up : 1), lo = smooth(0, 1, s.lower)
    const bx = s.bob[0] * (1 - 0.85 * a), by = s.bob[1] * (1 - 0.85 * a)
    const breathe = Math.sin(this.t * 1.5) * 0.0022 * (1 - a)
    if (rifle) {
      const g = this.rifle
      g.position.set(lerp(0.135, 0, a) + bx - s.turn[0] * 0.03, lerp(-0.165, -0.0525, a) + by + breathe - lo * 0.42 - s.turn[1] * 0.02, lerp(-0.33, -0.215, a) + s.recoil * 0.055)
      g.rotation.set(lerp(0.02, 0, a) + s.recoil * 0.1 - lo * 0.75, lerp(0.09, 0, a) - s.turn[0] * 0.12, lerp(0.05, 0, a) + bx * 1.4)
      const b = s.bolt
      const lift = smooth(0, 0.18, b) * smooth(1, 0.84, b), back = smooth(0.18, 0.45, b) * smooth(0.82, 0.56, b)
      this.boltG.rotation.z = lift * 1.15
      this.boltG.position.z = back * 0.075
      g.rotation.z += Math.sin(Math.PI * clamp(b)) * -0.13 * (1 - a * 0.5)
      g.position.y += Math.sin(Math.PI * clamp(b)) * -0.012
    } else {
      const g = this.bow
      const dr = s.draw
      g.position.set(lerp(-0.13, -0.035, a) + bx, lerp(-0.27, -0.075, a) + by + breathe - lo * 0.5, lerp(-0.52, -0.66, a))
      g.rotation.set(lerp(0.15, 0, a) - lo * 0.4, lerp(0.35, 0.02, a), lerp(-0.62, -0.12, a) + bx)
      const nock = -0.02
      const rest = 0.145, zn = rest + 0.42 * dr
      for (const l of this.limbs) {
        const p = l.mesh.geometry.getAttribute('position') as THREE.BufferAttribute
        for (let i = 0; i < p.count; i++) {
          const y = l.base[i * 3 + 1]!, z = l.base[i * 3 + 2]!
          const t = clamp((Math.abs(y) - 0.2) / 0.62)
          p.setY(i, y - l.sign * dr * 0.09 * t * t)
          p.setZ(i, z + dr * 0.155 * t * t)
        }
        p.needsUpdate = true
      }
      const tipY = 0.82 - 0.09 * dr, tipZ = -0.018 - 0.0203 + 0.23 - 0.09 + 0.155 * dr
      const p = this.string.geometry.getAttribute('position') as THREE.BufferAttribute
      const pts: V3[] = [[0, tipY, tipZ], [0, nock, zn], [0, -tipY, tipZ]]
      pts.forEach((c, r) => {
        for (let k = 0; k < 5; k++) {
          const an = (k / 4) * Math.PI * 2
          p.setXYZ(r * 5 + k, c[0] + Math.cos(an) * (r === 1 ? 0.0004 : 0.0011), c[1], c[2] + Math.sin(an) * (r === 1 ? 0.0004 : 0.0011))
        }
      })
      p.needsUpdate = true
      const reach = smooth(0, 0.3, a)
      this.pullG.position.set(lerp(0.22, 0, reach), lerp(-0.2, nock + 0.012, reach), lerp(0.18, zn - 0.004, reach))
      this.pullG.rotation.set(0, 0, 0)
      this.arrow.visible = s.nocked
      this.arrow.position.set(0.001, nock, zn)
      this.arrow.rotation.set(-0.028 * (1 - dr), 0.0, 0)
    }
    this.pins.forEach((m, i) => {
      m.visible = !rifle && a > 0.8 && s.draw > 0.5
      const d = [20, 32, 45][i]!
      m.position.set(0.0, -(fall('bow', d) / d) * 0.7, -0.7)
      m.position.y = -Math.tan(fall('bow', d) / d) * 0.7
    })
    this.root.position.set(s.sway[0], s.sway[1], 0)
  }
}
export const arrowMesh = (shaft: THREE.Material, head: THREE.Material, fl: THREE.Material) => {
  const a = new THREE.Mesh(new THREE.CylinderGeometry(0.0029, 0.0029, 0.72, 10).rotateX(Math.PI / 2).translate(0, 0, -0.36), shaft)
  const b = new MeshBuilder()
  for (let k = 0; k < 3; k++) {
    const an = (k / 3) * Math.PI * 2, c = Math.cos(an), s = Math.sin(an)
    const v = [[0.002, -0.72], [0.002, -0.758], [0.0135, -0.724]].map(([r, z]) => b.v([c * r!, s * r!, z!], [-s, c, 0], [0, 0, 0]))
    b.tri(v[0]!, v[1]!, v[2]!)
    b.tri(v[0]!, v[2]!, v[1]!)
  }
  b.tube([[0, 0, -0.71], [0, 0, -0.74], [0, 0, -0.772]], [0.0036, 0.003, 0.0004], 8, () => [0, 0, 0])
  const f = new MeshBuilder()
  for (let k = 0; k < 3; k++) {
    const an = (k / 3) * Math.PI * 2 + 0.5, c = Math.cos(an), s = Math.sin(an)
    const v = [[0.0029, -0.095], [0.011, -0.03], [0.0125, -0.018], [0.0029, -0.014]].map(([r, z]) => f.v([c * r!, s * r!, z!], [-s, c, 0], [0, 0, 0]))
    f.quad(v[0]!, v[1]!, v[2]!, v[3]!)
  }
  return [a, new THREE.Mesh(b.build(), head), new THREE.Mesh(f.build(), fl)].map((m) => {
    m.frustumCulled = false
    return m
  })
}
