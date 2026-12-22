import * as THREE from 'three/webgpu'
import { HALF } from '../world/worldgen.ts'
import { T, type N } from './tsl.ts'
import { U, type WorldTextures } from './shared.ts'

const { Fn, float, vec2, vec3, vec4, attribute, positionWorld, mix, smoothstep, texture, max, abs, floor, fract, uniform, positionPrevious, cameraPosition, normalize, cameraViewMatrix } = T

export const hashN = Fn(([p]: N[]) => fract(T.sin(p.dot(vec2(127.1, 311.7))).mul(43758.5453))).setLayout({ name: 'hashN', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })
export const vnoise = Fn(([p]: N[]) => {
  const i = floor(p).toVar(), f = fract(p).toVar()
  const u = f.mul(f).mul(float(3).sub(f.mul(2)))
  return mix(mix(hashN(i), hashN(i.add(vec2(1, 0))), u.x), mix(hashN(i.add(vec2(0, 1))), hashN(i.add(vec2(1, 1))), u.x), u.y)
}).setLayout({ name: 'vnoise', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })
const hash3 = Fn(([p]: N[]) => fract(T.sin(p.dot(vec3(127.1, 311.7, 74.7))).mul(43758.5453))).setLayout({ name: 'hash3', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] })
const vnoise3 = Fn(([p]: N[]) => {
  const i = floor(p).toVar(), f = fract(p).toVar()
  const u = f.mul(f).mul(float(3).sub(f.mul(2))).toVar()
  const at = (x: number, y: number, z: number) => hash3(i.add(vec3(x, y, z)))
  const row = (y: number, z: number) => mix(at(0, y, z), at(1, y, z), u.x)
  return mix(mix(row(0, 0), row(1, 0), u.y), mix(row(0, 1), row(1, 1), u.y), u.z)
}).setLayout({ name: 'vnoise3', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] })

const cell3 = Fn(([p]: N[]) => {
  const b = floor(p.sub(0.5)).toVar()
  const d1 = float(9).toVar(), d2 = float(9).toVar(), id = vec3(0).toVar()
  for (let i = 0; i < 8; i++) {
    const c = b.add(vec3(i & 1, (i >> 1) & 1, i >> 2)).toVar()
    const h = fract(T.sin(vec3(c.dot(vec3(127.1, 311.7, 74.7)), c.dot(vec3(269.5, 183.3, 246.1)), c.dot(vec3(113.5, 271.9, 124.6)))).mul(43758.5453)).toVar()
    const e = c.add(0.5).add(h.sub(0.5).mul(0.62)).sub(p).abs().toVar()
    const d = max(e.x, max(e.y, e.z)).mul(0.55).add(e.length().mul(0.45)).toVar()
    T.If(d.lessThan(d1), () => {
      d2.assign(d1)
      d1.assign(d)
      id.assign(h)
    }).Else(() => {
      d2.assign(T.min(d2, d))
    })
  }
  return vec4(id, d2.sub(d1))
}).setLayout({ name: 'cell3', type: 'vec4', inputs: [{ name: 'p', type: 'vec3' }] })
export const fracture = Fn(([p, dist, size]: N[]) => {
  const w = vnoise3(p.div(size.mul(2.2))).sub(0.5).mul(size.mul(1.5)).toVar()
  const open = smoothstep(0.35, 0.7, vnoise3(p.div(size.mul(0.9)).add(31))).toVar()
  const q = vec3(p.x.mul(0.86).add(p.z.mul(0.5)).add(w), p.y.mul(2.7).add(p.x.mul(0.5)).add(p.z.mul(0.3)).add(w), p.z.mul(0.55).sub(p.x.mul(0.32)).sub(w)).div(size).toVar()
  const g = vec3(0).toVar(), s = float(1).toVar()
  for (const [f, reach, amp] of [[0.42, 110, 1], [1.15, 70, 0.85], [3.9, 34, 0.55]] as const) {
    const k = smoothstep(size.mul(reach), size.mul(reach * 0.35), dist).toVar()
    T.If(k.greaterThan(0.01), () => {
      const c = cell3(q.mul(f).add(f * 7)).toVar()
      const e = dist.mul(0.0012).mul(f).div(size).toVar()
      const crack = smoothstep(e.add(0.032), e.mul(0.4), c.w).mul(open.mul(0.85).add(0.15))
      g.addAssign(c.xyz.sub(0.5).mul(vec3(1, 1.3, 1)).mul(k.mul(amp)))
      s.mulAssign(crack.mul(k).mul(0.55).oneMinus().mul(mix(1, c.x.mul(0.34).add(0.83), k)))
    })
  }
  return vec4(g, s)
}).setLayout({ name: 'fracture', type: 'vec4', inputs: [{ name: 'p', type: 'vec3' }, { name: 'dist', type: 'float' }, { name: 'size', type: 'float' }] })
export const rockDetail = Fn(([p, dist]: N[]) => {
  const r = vec4(0, 0, 0, 1).toVar()
  T.If(dist.lessThan(38), () => {
    const q = vec3(p.x, p.y.mul(1.7).add(p.x.mul(0.4)), p.z).toVar()
    const wp = vec3(vnoise3(q.mul(0.8)), vnoise3(q.mul(0.8).add(19)), vnoise3(q.mul(0.8).add(47))).sub(0.5).mul(0.5).toVar()
    const m0 = smoothstep(0.42, 0.56, vnoise3(q.mul(0.75).add(3))).toVar(), m1 = smoothstep(0.44, 0.58, vnoise3(q.mul(0.9).add(23))).toVar(), m2 = smoothstep(0.4, 0.55, vnoise3(q.mul(0.6).add(61))).toVar()
    const f = (v: N) => {
      const w = v.add(wp)
      const h = vnoise3(v.mul(7.5)).mul(0.035).add(vnoise3(v.mul(23)).mul(0.016)).toVar()
      for (const [n, fr, m, o] of [[[0.94, 0.1, 0.33], 0.62, m0, 3.1], [[-0.38, 0.16, 0.91], 0.75, m1, 9.7], [[0.12, 0.98, -0.16], 1.35, m2, 5.3]] as const) {
        const c = w.dot(vec3(...n)).mul(fr).toVar()
        const d = fract(c).sub(0.5).abs().oneMinus().sub(0.5).div(fr)
        h.addAssign(fract(T.sin(floor(c).mul(12.9898).add(o)).mul(43758.5)).mul(0.03).add(smoothstep(0, 0.022, d).mul(0.05)).mul(m))
      }
      return h
    }
    const e = dist.mul(0.0025).add(0.008).toVar()
    const a = f(q).toVar(), k = smoothstep(38, 9, dist).toVar()
    const g = vec3(f(q.add(vec3(e, 0, 0))).sub(a), f(q.add(vec3(0, e, 0))).sub(a), f(q.add(vec3(0, 0, e))).sub(a)).div(e)
    const sp = vnoise3(p.mul(6.3).add(40)).toVar(), sp2 = vnoise3(p.mul(41)).toVar()
    const jn = float(1).toVar()
    for (const [n, fr, m] of [[[0.94, 0.1, 0.33], 0.62, m0], [[-0.38, 0.16, 0.91], 0.75, m1], [[0.12, 0.98, -0.16], 1.35, m2]] as const) jn.mulAssign(mix(1, smoothstep(-0.004, 0.03, fract(q.add(wp).dot(vec3(...n)).mul(fr)).sub(0.5).abs().oneMinus().sub(0.5).div(fr)).mul(0.65).add(0.35), m))
    const shade = jn.mul(smoothstep(0.32, 0.68, vnoise3(q.mul(3.3))).mul(0.4).add(0.8)).mul(sp2.mul(0.5).add(0.76)).mul(mix(1, 1.45, smoothstep(0.66, 0.76, sp))).mul(mix(1, 0.6, smoothstep(0.32, 0.22, sp)))
    r.assign(vec4(g.mul(k.mul(0.85)), mix(1, shade, k)))
  })
  return r
}).setLayout({ name: 'rockDetail', type: 'vec4', inputs: [{ name: 'p', type: 'vec3' }, { name: 'dist', type: 'float' }] })
export const groundTint = (p: N, sp: N, dt: N) => {
  const n = vnoise(p.div(37)).mul(0.6).add(vnoise(p.div(9.3)).mul(0.4)).toVar()
  const dry = mix(vec3(0.168, 0.138, 0.043), vec3(0.112, 0.116, 0.032), smoothstep(0.25, 0.6, sp.g.add(n.mul(0.3))))
  const heath = mix(vec3(0.098, 0.05, 0.03), vec3(0.075, 0.066, 0.024), n)
  const wet = mix(vec3(0.115, 0.098, 0.036), vec3(0.078, 0.083, 0.026), n)
  return mix(mix(dry, heath, dt.r.mul(0.65)), wet, sp.a).mul(n.mul(0.5).add(0.75))
}

export class Terrain {
  group = new THREE.Group()
  center = uniform(new THREE.Vector2())
  material: THREE.MeshStandardNodeMaterial
  constructor(tex: WorldTextures, ground: { albedo: THREE.DataArrayTexture; normal: THREE.DataArrayTexture }) {
    const M = 48
    const pos: number[] = [], idx: number[] = [], idxRing: number[] = []
    for (let y = 0; y <= M * 2; y++) for (let x = 0; x <= M * 2; x++) pos.push(x - M, 0, y - M)
    const w = M * 2 + 1
    for (let y = 0; y < M * 2; y++)
      for (let x = 0; x < M * 2; x++) {
        const a = y * w + x
        const q = (x + y) & 1 ? [a, a + w, a + 1, a + 1, a + w, a + w + 1] : [a, a + w, a + w + 1, a, a + w + 1, a + 1]
        idx.push(...q)
        const inner = x >= M / 2 + 1 && x < M * 1.5 - 1 && y >= M / 2 + 1 && y < M * 1.5 - 1
        if (!inner) idxRing.push(...q)
      }
    const mk = (index: number[]) => {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.setIndex(index)
      return g
    }
    const gi = mk(idx), gr = mk(idxRing)

    const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0 }) as N
    this.material = mat
    const lv = uniform(0).onObjectUpdate(({ object }: N) => object.userData.cell)
    mat.positionNode = Fn(() => {
      const g = attribute('position', 'vec3').xz.toVar()
      const snap = floor(this.center.div(lv.mul(2)).add(0.5)).mul(lv.mul(2))
      const wpos = g.mul(lv).add(snap).toVar()
      const e = max(abs(wpos.x.sub(this.center.x)), abs(wpos.y.sub(this.center.y))).div(lv.mul(M))
      const k = smoothstep(0.72, 0.94, e)
      const odd = fract(g.mul(0.5).add(M)).mul(2)
      wpos.subAssign(odd.mul(lv).mul(k))
      const p = vec3(wpos.x, tex.groundH(wpos), wpos.y).toVar()
      positionPrevious.assign(p)
      return p
    })()

    const A = texture(ground.albedo), B = texture(ground.normal)
    const lay = (uvn: N, l: number) => ({ a: A.sample(uvn).depth(l), n: B.sample(uvn).depth(l) })
    const mat2r = (a: number) => T.mat2(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a))
    const pN = T.property('vec3', 'terrN'), pR = T.property('float', 'terrR'), pA = T.property('float', 'terrA'), pS = T.property('float', 'terrS')
    mat.colorNode = Fn(() => {
      const p = positionWorld.xz.toVar()
      const dist = cameraPosition.sub(positionWorld).length().div(U.lod).toVar()
      const inside = smoothstep(HALF - 4, HALF - 60, max(p.x.abs(), p.y.abs())).toVar()
      const N0 = tex.normalAt(p).toVar()
      const slope = float(1).sub(N0.y).toVar()
      const sp = tex.splatAt(p).toVar(), dt = tex.detailAt(p).toVar()
      const farF = smoothstep(0.35, 0.6, vnoise(p.div(210)).mul(0.65).add(vnoise(p.div(60)).mul(0.35)).add(slope.mul(1.4))).mul(smoothstep(205, 150, positionWorld.y))
      sp.assign(mix(vec4(farF.mul(0.85), 0.4, smoothstep(0.16, 0.3, slope).max(smoothstep(190, 240, positionWorld.y).mul(0.55)), 0), sp, inside))
      const n1 = vnoise(p.div(1.7)).toVar(), n2 = vnoise(p.div(0.43)).toVar(), n3 = vnoise(p.div(7.1)).toVar()
      const brk = n1.sub(0.5).mul(0.5).add(n2.sub(0.5).mul(0.3)).add(n3.sub(0.5).mul(0.4)).toVar()
      const forest = smoothstep(0.24, 0.55, sp.r.add(brk.mul(0.7))).toVar()
      const rock = smoothstep(0.38, 0.62, sp.b.add(brk.mul(0.75)).add(smoothstep(0.16, 0.34, slope).mul(0.5))).toVar()
      const pocket = smoothstep(0.42, 0.6, n3.mul(0.55).add(n1.mul(0.3)).add(n2.mul(0.15))).mul(smoothstep(0.17, 0.05, slope))
      rock.mulAssign(pocket.mul(0.92).oneMinus())
      const wetl = smoothstep(0.3, 0.7, sp.a.add(brk.mul(0.6))).toVar()
      const bank = smoothstep(0.3, 0.75, dt.g.add(brk.mul(0.5))).toVar()
      const moss = smoothstep(0.42, 0.68, sp.g.mul(0.62).add(n3.mul(0.34)).add(brk.mul(0.5)).add(sp.r.mul(0.12))).mul(forest.mul(0.9).add(0.1)).toVar()
      const s0 = p.div(2), s1 = p.mul(mat2r(0.8)).div(2.7)
      const L = [lay(s0, 0), lay(s0, 1), lay(s1, 2), lay(s0, 3), lay(s1.mul(0.42), 4), lay(s0, 5)]
      const xz = positionWorld
      const ax = N0.x.abs().greaterThan(N0.z.abs())
      const side = T.select(ax, xz.zy, xz.xy).div(3.1)
      const RS = lay(side, 4)
      const st = smoothstep(0.25, 0.5, slope)
      const w0 = [
        forest.mul(moss.oneMinus()).mul(rock.oneMinus()).mul(wetl.oneMinus()),
        forest.oneMinus().mul(rock.oneMinus()).mul(wetl.mul(0.7).oneMinus()),
        moss.mul(rock.oneMinus()).mul(wetl.mul(0.5).oneMinus()).add(wetl.mul(n3).mul(0.7)),
        wetl.mul(n3.oneMinus()).mul(1.2).mul(rock.oneMinus()),
        rock,
        bank.mul(rock.oneMinus()).mul(1.4),
      ].map((v: N) => v.toVar())
      const top = float(0).toVar()
      for (let i = 0; i < 6; i++) {
        w0[i].assign(T.select(w0[i].greaterThan(0.01), w0[i].add(L[i]!.a.a.mul(0.55)), 0))
        top.assign(max(top, w0[i]))
      }
      const al = vec3(0).toVar(), nn = vec4(0).toVar(), sum = float(0).toVar()
      for (let i = 0; i < 6; i++) {
        const k = w0[i].sub(top.sub(0.22)).max(0).toVar()
        const a = i === 4 ? mix(L[i]!.a, RS.a, st) : L[i]!.a, n = i === 4 ? mix(L[i]!.n, RS.n, st) : L[i]!.n
        al.addAssign(a.rgb.mul(k))
        nn.addAssign(n.mul(k))
        sum.addAssign(k)
      }
      al.divAssign(sum)
      nn.divAssign(sum)
      const tint = groundTint(p, sp, dt).toVar()
      const open = forest.oneMinus().mul(rock.oneMinus()).mul(bank.oneMinus())
      const gf = smoothstep(4, 26, dist)
      al.assign(mix(al, tint.mul(vec3(1.08, 1, 0.82)).mul(T.dot(al, vec3(3.4)).mul(0.8).add(0.5)), open.mul(gf.mul(0.18).add(0.8))))
      al.mulAssign(mix(1, mix(0.36, 1, smoothstep(24, 150, dist)), open.mul(dt.g.mul(0.9).oneMinus())))
      const mot = vnoise(p.mul(0.9)).mul(0.45).add(vnoise(p.mul(2.7)).mul(0.35)).add(vnoise(p.mul(7.3)).mul(0.2)).toVar()
      al.mulAssign(mix(vec3(1), mix(vec3(0.5, 0.56, 0.5), vec3(1.5, 1.4, 1.2), smoothstep(0.3, 0.7, mot)), open.mul(smoothstep(9, 28, dist)).mul(smoothstep(420, 120, dist).mul(0.8).add(0.2))))
      const cano = mix(vec3(0.017, 0.026, 0.0115), vec3(0.036, 0.042, 0.014), vnoise(p.div(13)))
      const birch = smoothstep(0.55, 0.75, vnoise(p.div(95).add(7))).mul(0.4)
      al.assign(mix(al, mix(cano, vec3(0.12, 0.085, 0.018), birch).mul(n1.mul(0.7).add(0.6)).mul(mix(1, mix(0.45, 1.5, vnoise(p.div(4.3))), inside.oneMinus())), sp.r.mul(smoothstep(500, 1700, dist).max(inside.oneMinus())).mul(0.92)))
      const high = smoothstep(70, 150, positionWorld.y).mul(forest.oneMinus())
      const hp = smoothstep(0.46, 0.66, vnoise(p.div(61)).mul(0.5).add(vnoise(p.div(17)).mul(0.5))).toVar()
      al.assign(mix(al, mix(vec3(0.098, 0.045, 0.026), vec3(0.052, 0.05, 0.022), n3), high.mul(hp).mul(rock.oneMinus()).mul(0.65).mul(smoothstep(8, 50, dist))))
      al.mulAssign(mix(1, 0.62, smoothstep(0.6, 0.74, vnoise(p.div(5.1)).mul(0.6).add(vnoise(p.div(1.9)).mul(0.4))).mul(smoothstep(45, 130, dist)).mul(forest.oneMinus()).mul(wetl.oneMinus())))
      al.mulAssign(mix(0.8, 1.2, vnoise(p.div(23)).mul(0.6).add(vnoise(p.div(140)).mul(0.4))))
      const band = vnoise(vec2(positionWorld.y.add(p.x.mul(0.22)).add(p.y.mul(0.13)).mul(0.9), vnoise(p.div(19)).mul(3))).toVar()
      const lichen = smoothstep(0.52, 0.7, vnoise(p.div(2.9)).mul(0.5).add(vnoise(p.div(0.8)).mul(0.3)).add(vnoise(p.div(31)).mul(0.25)))
      const fine = A.sample(T.select(slope.greaterThan(0.36), side.mul(3.7), s0.mul(1.9))).depth(4)
      const fineN = B.sample(T.select(slope.greaterThan(0.36), side.mul(3.7), s0.mul(1.9))).depth(4).xy.mul(2).sub(1).mul(smoothstep(45, 5, dist)).mul(rock).toVar()
      const crease = float(0).toVar(), cg = vec3(0).toVar(), grit = float(1).toVar()
      T.If(rock.greaterThan(0.02), () => {
        const fr = fracture(positionWorld, dist, float(3.2)).toVar()
        cg.assign(fr.xyz.mul(mix(0.5, 1.25, smoothstep(0.05, 0.3, slope))))
        grit.assign(fr.w)
        const rd = rockDetail(positionWorld, dist).toVar()
        cg.addAssign(rd.xyz.mul(0.6))
        grit.mulAssign(mix(1, fine.a.mul(1.5).add(0.25), smoothstep(55, 8, dist)).mul(rd.w))
      })
      const rc = mix(vec3(0.56, 0.56, 0.545), vec3(1.06, 1.06, 1.02), band.mul(0.65).add(n1.mul(0.35))).toVar()
      const strata = vnoise(vec2(positionWorld.y.mul(0.2).add(vnoise(p.div(38)).mul(3.5)), vnoise(p.div(130)).mul(5))), blot = vnoise(p.div(64)).mul(0.6).add(vnoise(p.div(23)).mul(0.4))
      rc.mulAssign(mix(1, smoothstep(0.3, 0.68, strata).mul(0.5).add(0.68), smoothstep(0.08, 0.3, slope)).mul(smoothstep(0.3, 0.7, blot).mul(0.42).add(0.78)))
      al.assign(mix(al, mix(al.mul(rc), vec3(0.105, 0.108, 0.062), lichen.mul(0.55)).mul(crease.mul(0.55).oneMinus()).mul(grit), rock))
      T.If(rock.greaterThan(0.02).and(dist.greaterThan(40)), () => {
        const fq = positionWorld.mul(vec3(0.075, 0.16, 0.075)).toVar(), fe = 0.05
        const rel = (o: N) => vnoise3(o).mul(1).add(vnoise3(o.mul(2.9).add(11)).mul(0.42)).add(vnoise3(o.mul(8.3).add(5)).mul(0.17))
        const r0 = rel(fq).toVar(), kf = smoothstep(60, 330, dist).toVar()
        cg.addAssign(vec3(rel(fq.add(vec3(fe, 0, 0))).sub(r0), rel(fq.add(vec3(0, fe, 0))).sub(r0), rel(fq.add(vec3(0, 0, fe))).sub(r0)).div(fe).mul(kf.mul(0.42)))
        const scrub = smoothstep(0.5, 0.58, vnoise(p.div(8.3)).mul(0.36).add(vnoise(p.div(3.1)).mul(0.24)).add(vnoise(p.div(37)).mul(0.44)).sub(slope.mul(0.12)).add(r0.sub(0.8).mul(-0.12)))
        al.mulAssign(mix(1, smoothstep(0.45, 1.05, r0).mul(0.75).add(0.5), kf))
        al.assign(mix(al, mix(vec3(0.021, 0.026, 0.011), vec3(0.062, 0.05, 0.02), vnoise(p.div(5.7))), scrub.mul(smoothstep(50, 170, dist)).mul(rock).mul(0.82)))
      })
      const wl = tex.waterH(p)
      const shore = smoothstep(0.45, -0.05, positionWorld.y.sub(wl)).mul(inside).mul(smoothstep(-900, -800, wl))
      const wet = max(shore, U.wet.mul(0.85)).toVar()
      const pud = smoothstep(0.56, 0.82, U.wet.mul(0.6).add(n3.mul(0.42)).add(sp.a.mul(0.16)).sub(L[1]!.a.a.mul(0.5)).sub(slope.mul(4))).mul(rock.oneMinus()).mul(U.wet).mul(smoothstep(110, 18, dist).mul(0.75).add(0.25)).toVar()
      const sub = smoothstep(0.05, -0.08, positionWorld.y.sub(wl)).mul(inside).mul(smoothstep(-900, -800, wl)).toVar()
      al.mulAssign(mix(1, 0.42, wet.mul(0.9)).mul(smoothstep(0.02, -0.5, positionWorld.y.sub(wl)).mul(inside).mul(smoothstep(-900, -800, wl)).mul(-0.5).add(1)))
      const rough = mix(nn.b, nn.b.mul(0.52), wet).toVar()
      pud.mulAssign(sub.oneMinus())
      rough.assign(mix(mix(rough, mix(0.24, 0.36, sp.a), pud), 1, sub))
      const nf = smoothstep(90, 15, dist).mul(0.85).add(0.15).mul(pud.oneMinus())
      const t = nn.xy.mul(2).sub(1).mul(nf).add(fineN.mul(1.1)).toVar()
      const Nw = normalize(vec3(N0.x.add(t.x.mul(0.9)), N0.y, N0.z.add(t.y.mul(0.9)))).toVar()
      const Ns = T.select(ax, normalize(N0.add(vec3(0, t.y, t.x))), normalize(N0.add(vec3(t.x, t.y, 0))))
      const Nf = normalize(mix(Nw, Ns, st.mul(rock)).sub(cg.mul(rock.mul(0.95))))
      const ao = mix(1, nn.a, smoothstep(60, 10, dist)).mul(tex.canopyAO(vec3(p.x, 0, p.y), 0).mul(0.85).add(0.15))
      pN.assign(Nf)
      pR.assign(rough)
      pS.assign(mix(0.22, 1, max(rock, wet.max(pud))))
      pA.assign(ao.mul(crease.mul(rock).mul(0.55).oneMinus()).mul(pud.max(shore).mul(sp.a).mul(0.8).oneMinus()))
      return vec4(al, 1)
    })()
    mat.roughnessNode = pR
    mat.setupSpecular = () => {
      T.specularColor.assign(vec3(pS.mul(0.04)))
      T.specularColorBlended.assign(vec3(pS.mul(0.04)))
      T.specularF90.assign(pS)
    }
    mat.aoNode = pA
    mat.normalNode = normalize(cameraViewMatrix.mul(vec4(pN, 0)).xyz)

    for (let k = 0; k < 9; k++) {
      const m = new THREE.Mesh(k ? gr : gi, mat)
      m.userData.cell = 0.42 * 2 ** k
      m.frustumCulled = false
      m.receiveShadow = true
      m.castShadow = k < 4
      this.group.add(m)
    }
  }
  update(eye: THREE.Vector3) {
    this.center.value.set(eye.x, eye.z)
  }
}
