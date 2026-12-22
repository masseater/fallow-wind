import * as THREE from 'three/webgpu'
import { Rng, clamp, hash2, smooth } from '../core/math.ts'
import type { World } from '../world/world.ts'
import { HALF, TCELL, TCELLS, TREE_STRIDE } from '../world/worldgen.ts'
import type { Baker, Card } from './bake.ts'
import { MeshBuilder, add, cross, norm, rotAxis, srgb, type V3 } from './geom.ts'
import { U, type WorldTextures } from './shared.ts'
import { T, type N } from './tsl.ts'
import { groundTint, hashN, vnoise } from './terrain.ts'

const { Fn, float, vec2, vec3, vec4, attribute, positionWorld, mix, smoothstep, texture, max, abs, floor, fract, positionPrevious, cameraPosition, normalize, cameraViewMatrix, uv, sin, cos, dot, normalView, positionViewDirection, frontFacing, select, interleavedGradientNoise, screenCoordinate, varying, instanceIndex } = T

class LeafLight extends THREE.LightingModel {
  trans: N
  gloss: number
  constructor(trans: N, gloss: number) {
    super()
    this.trans = trans
    this.gloss = gloss
  }
  direct({ lightDirection, lightColor, reflectedLight }: N) {
    const nl = dot(normalView, lightDirection)
    const back = dot(positionViewDirection, lightDirection.negate()).max(0)
    const d = nl.mul(0.72).add(0.28).max(0).mul(nl.add(1).mul(0.5))
    const t = this.trans.mul(nl.negate().mul(0.55).add(0.45).max(0)).mul(back.pow(3).mul(1.7).add(0.42))
    reflectedLight.directDiffuse.addAssign(T.diffuseColor.rgb.mul(lightColor).mul(vec3(d).add(t)).mul(1 / Math.PI))
    const h = normalize(lightDirection.add(positionViewDirection))
    const s = dot(normalView, h).max(0).pow(34).mul(this.gloss).mul(nl.max(0)).mul(U.wet.mul(1.6).add(1))
    reflectedLight.directSpecular.addAssign(lightColor.mul(s))
  }
  indirect({ context }: N) {
    context.reflectedLight.indirectDiffuse.addAssign(T.diffuseColor.rgb.mul(context.irradiance).mul(context.ambientOcclusion).mul(1 / Math.PI))
  }
}
export class LeafMaterial extends THREE.NodeMaterial {
  trans: N = vec3(0.5)
  gloss = 0.03
  constructor() {
    super()
    this.lights = true
    this.side = THREE.DoubleSide
  }
  setupLightingModel() {
    return new LeafLight(this.trans, this.gloss) as never
  }
}

export const dither = () => fract(interleavedGradientNoise(screenCoordinate.xy).add(U.frame.mul(0.61803398)))
export const toView = (n: N) => normalize(cameraViewMatrix.mul(vec4(n, 0)).xyz)

export const sway = (tex: WorldTextures, base: N, h: N, flex: N, prev: boolean) => {
  const ph = prev ? U.phasePrev : U.phase
  const g = tex.gust(base.xz, prev).toVar()
  const sp = U.wind.length().toVar()
  const d = U.wind.div(sp.max(0.01))
  const lean = h.mul(h).mul(0.00022).mul(sp).mul(g.mul(1.5).add(sin(ph.mul(1.1).add(base.x)).mul(0.35)).add(0.1))
  const br = flex.x.mul(sp).mul(0.016).mul(sin(ph.mul(2.3).add(flex.z.mul(6.28)).add(base.z)).mul(0.6).add(g.mul(1.2)))
  const fl = flex.y.mul(sp).mul(0.0045).mul(sin(ph.mul(7.7).add(flex.z.mul(40)).add(h.mul(3))))
  return vec3(d.x.mul(lean.add(br)), br.mul(-0.35).add(fl), d.y.mul(lean.add(br)))
}

interface TreeModel {
  wood: MeshBuilder
  leaf: MeshBuilder
  wood1: MeshBuilder
  leaf1: MeshBuilder
  height: number
  radius: number
}

export const cardStrip = (m: MeshBuilder, o: V3, d: V3, up: V3, L: number, W: number, droop: number, seg: number, flex: number, ph: number, center: V3, fold: number, shade: number, u0 = 0, u1 = 1) => {
  let p = o, dir = norm(d)
  const side = norm(cross(dir, up))
  const rows: number[][] = []
  for (let k = 0; k <= seg; k++) {
    const t = k / seg
    const u = cross(side, dir)
    const out = (q: V3): V3 => {
      const r = norm([q[0] - center[0], (q[1] - center[1]) * 0.5 + 0.35, q[2] - center[2]])
      return norm(add(add([0, 0, 0], r, 0.75), u, 0.5))
    }
    const c: V3 = [shade * (0.62 + 0.38 * t), t, ph]
    const w = W * 0.5
    const l = add(add(p, side, -w), u, -fold * w), r = add(add(p, side, w), u, -fold * w)
    const fx: V3 = [flex * t * t, flex * t, ph]
    rows.push([m.v(l, out(l), c, u0, 1 - t, fx), m.v(p, out(p), c, (u0 + u1) / 2, 1 - t, fx), m.v(r, out(r), c, u1, 1 - t, fx)])
    if (k < seg) {
      p = add(p, dir, L / seg)
      dir = norm(rotAxis(dir, side, -droop / seg))
    }
  }
  for (let k = 0; k < seg; k++) {
    const a = rows[k]!, b = rows[k + 1]!
    m.quad(a[0]!, a[1]!, b[1]!, b[0]!)
    m.quad(a[1]!, a[2]!, b[2]!, b[1]!)
  }
}

const trunk = (m: MeshBuilder, H: number, R: number, r: Rng, seg: number, sides: number, bend: number): V3[] => {
  const p: V3[] = []
  const a = r.next() * 6.28
  const ys = [-0.35, ...(seg > 5 ? [-0.08, 0.06, 0.16, 0.3, 0.5, 0.85] : [0.2]), ...Array.from({ length: seg }, (_, k) => Math.pow((k + 1) / seg, 1.25) * H)]
  for (const y of ys) {
    const t = Math.max(0, y / H)
    p.push([Math.cos(a) * bend * t * t + 0.05 * Math.sin(t * 5 + a), y, Math.sin(a) * bend * t * t + 0.05 * Math.cos(t * 4 + a)])
  }
  const rad = ys.map((y) => {
    const t = Math.max(0, y / H)
    return R * (Math.pow(1 - t, 0.8) * 0.97 + 0.03) * (1 + 0.32 * Math.exp(-t * H * 0.9))
  })
  const n0 = m.count
  m.tube(p, rad, sides, (t) => [t, 0, 0], (t) => [0, 0, t], 0.5, 2)
  const roots = 4 + Math.floor(a), f0 = a * 3
  for (let i = n0; i < m.count; i++) {
    const y = m.p[i * 3 + 1]!
    m.c[i * 3] = clamp(y / H)
    if (y > 1.6) continue
    const x = m.p[i * 3]! - p[0]![0], z = m.p[i * 3 + 2]! - p[0]![2], q = Math.atan2(z, x)
    const lobe = Math.pow(0.5 + 0.5 * Math.cos(q * (roots > 7 ? 5 : roots) + f0 + 0.8 * Math.sin(q + a)), 1.15)
    const f = Math.exp(-Math.max(0, y + 0.1) * 4.2)
    const k = 1 + (0.12 + (0.52 + 0.22 * Math.sin(q * 2 + a * 5)) * lobe) * f + 0.05 * Math.sin(q * 9 + a * 7 + y * 3) * f
    m.p[i * 3] = p[0]![0] + x * k
    m.p[i * 3 + 2] = p[0]![2] + z * k
    const b = 0.6 * lobe * Math.exp(-Math.max(0, y) * 3)
    const nx = m.n[i * 3]!, nz = m.n[i * 3 + 2]!, l = Math.hypot(nx, b, nz)
    m.n[i * 3] = nx / l
    m.n[i * 3 + 1] = b / l
    m.n[i * 3 + 2] = nz / l
  }
  return p
}
const along = (p: V3[], y: number): V3 => {
  for (let k = 1; k < p.length; k++) if (p[k]![1] >= y) {
    const a = p[k - 1]!, b = p[k]!, t = (y - a[1]) / (b[1] - a[1])
    return [a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t]
  }
  return p[p.length - 1]!
}
const limb = (m: MeshBuilder, o: V3, d: V3, L: number, R: number, droop: number, seg = 3): V3[] => {
  const p: V3[] = [o]
  let dir = norm(d)
  const s = norm(cross(dir, [0, 1, 0]))
  for (let k = 0; k < seg; k++) {
    p.push(add(p[k]!, dir, L / seg))
    dir = norm(rotAxis(dir, s, -droop / seg))
  }
  m.tube(p, p.map((_, k) => R * (1 - (0.85 * k) / seg)), 4, (t) => [0.5 + t * 0.5, 0, 0], (t) => [0.4 * t * t, 0, 0.3], 0.5, 1)
  return p
}

const conifer = (r: Rng, H: number, crown: number, R: number, dens: number, base: number): TreeModel => {
  const wood = new MeshBuilder(), leaf = new MeshBuilder(), wood1 = new MeshBuilder(), leaf1 = new MeshBuilder()
  const s = r.s
  const p = trunk(wood, H, R, r, 9, 26, H * 0.014)
  r.s = s
  trunk(wood1, H, R, r, 4, 5, H * 0.014)
  const n = Math.round(430 * dens * (0.45 + H * 0.028))
  const lean = r.next() * 6.28, lop = r.range(0.06, 0.2)
  const gaps = Array.from({ length: 5 }, () => [r.range(0, 0.75), r.next() * 6.28, r.range(0.45, 0.85)] as const)
  for (let k = 0; k < n; k++) {
    const t = Math.pow((k + r.next()) / n, 1.12)
    const y = H * (base + (0.992 - base) * t) + r.gauss() * 0.05
    const a = k * 2.39996 + r.gauss() * 0.3
    let prof = Math.pow(1 - t, 0.82) * (0.5 + 0.5 * smooth(0, 0.14, t)) * (1 + lop * Math.cos(a - lean))
    for (const [gt, ga, gw] of gaps) {
      const da = Math.abs(Math.atan2(Math.sin(a - ga), Math.cos(a - ga)))
      if (Math.abs(t - gt) < 0.05 && da < 0.7) prof *= gw
    }
    const L = Math.max(0.24, crown * prof * (0.62 + 0.52 * Math.pow(r.next(), 0.7)) * (r.next() < 0.06 ? 1.14 : 1))
    const el = lerp3(-0.3, 0.7, Math.pow(t, 1.7)) + r.gauss() * 0.13
    const d: V3 = [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)]
    const o = along(p, y), c: V3 = [0, y - 0.3 * L, 0]
    const sh = 0.5 + 0.5 * t
    const roll = rotAxis([0, 1, 0], d, r.gauss() * 0.32)
    const ph = r.next()
    cardStrip(leaf, add(o, d, 0.03), d, roll, L, Math.max(0.3, L * 0.62), 0.28 - 0.6 * (1 - t), 3, L, ph, c, 0.42, sh)
    if (L > 0.55) {
      const q = rotAxis(d, [0, 1, 0], r.range(-0.55, 0.55))
      cardStrip(leaf, add(o, d, L * r.range(0.2, 0.42)), [q[0], q[1] - 0.42, q[2]], rotAxis([0, 1, 0], d, 1.25 * (k & 1 ? 1 : -1)), L * 0.62, L * 0.46, 0.4, 2, L, ph, c, 0.12, sh * 0.82)
    }
    if (k % 3 === 0) cardStrip(leaf1, o, d, roll, L * 1.04, L * 1.05, 0.12 - 0.4 * (1 - t), 1, L, ph, c, 0.5, sh)
    if (k % 3 === 1 && L > 0.5) cardStrip(leaf1, add(o, d, L * 0.12), [d[0], d[1] - 0.3, d[2]], rotAxis([0, 1, 0], d, 1.2 * (k & 1 ? 1 : -1)), L * 0.95, L * 0.8, 0.2, 1, L, ph, c, 0.12, sh * 0.85)
  }
  return { wood, leaf, wood1, leaf1, height: H, radius: crown }
}
const lerp3 = (a: number, b: number, t: number) => a + (b - a) * t

const leaf0Twig = (m: MeshBuilder, a: V3, b: V3, w: number) => m.tube([a, b], [w, w * 0.35], 3, () => [0.9, 0, 0], () => [0.3, 0, 0.3], 0.5, 1)

const branched = (r: Rng, o: { H: number; R: number; base: number; crown: number; limbs: number; spray: number; size: number; up: number; droop: number; flat?: boolean; stems?: number }): TreeModel => {
  const wood = new MeshBuilder(), leaf = new MeshBuilder(), wood1 = new MeshBuilder(), leaf1 = new MeshBuilder()
  const { H } = o
  const stems = o.stems ?? 1
  for (let st = 0; st < stems; st++) {
    const s = r.s
    const bend = stems > 1 ? H * r.range(0.25, 0.5) : H * 0.05
    const p = trunk(wood, H * (stems > 1 ? r.range(0.7, 1) : 1), o.R, r, 9, stems > 1 ? 6 : 26, bend)
    const after = r.s
    r.s = s
    trunk(wood1, H * (stems > 1 ? r.range(0.7, 1) : 1), o.R, r, 4, 5, bend)
    r.s = after
    const top = p[p.length - 1]!
    let a = r.next() * 6.28
    const nl = Math.round(o.limbs / stems)
    for (let k = 0; k < nl; k++) {
      const t = (k + r.next() * 0.8) / nl
      const y = top[1] * (o.base + (1 - o.base) * t * 0.97)
      a += 2.4 + r.range(-0.4, 0.4)
      const prof = o.flat ? 0.55 + 0.45 * Math.sin(Math.PI * (0.2 + 0.75 * t)) : Math.pow(Math.sin(Math.PI * (0.16 + 0.8 * t)), 0.8)
      const L = o.crown * prof * r.range(0.72, 1.12)
      const el = o.up + 0.5 * t + r.range(-0.15, 0.15)
      const d: V3 = [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)]
      const b = along(p, y)
      const path = limb(wood, b, d, L, o.R * 0.3 * (1 - 0.6 * t) + 0.008, o.droop)
      if (k % 2 === 0) limb(wood1, b, d, L, o.R * 0.3, o.droop, 1)
      const c: V3 = [b[0], y + H * 0.02, b[2]]
      const n = Math.max(3, Math.round(o.spray * (0.45 + 0.55 * prof)))
      if (o.spray) for (let q = 0; q < n; q++) {
        const u = 0.24 + 0.76 * ((q + r.next()) / n)
        const e = path[Math.min(path.length - 1, Math.max(1, Math.round(u * 3)))]!
        const f = path[Math.max(0, Math.round(u * 3) - 1)]!
        const pt: V3 = add(f, [e[0] - f[0], e[1] - f[1], e[2] - f[2]], r.next())
        const sd = norm(add(add([0, 0, 0], d, 0.7), rotAxis([0, 0, 1], [0, 1, 0], r.next() * 6.28)))
        const tw = L * 0.34 * (1.15 - u * 0.6) * r.range(0.6, 1.2)
        const td = norm([sd[0], sd[1] + r.range(-0.1, 0.55), sd[2]])
        const te = add(pt, td, tw)
        leaf0Twig(wood, pt, te, o.R * 0.05 + 0.003)
        const m = 3
        for (let v = 0; v < m; v++) {
          const at = add(pt, td, tw * ((v + 0.4 + r.next() * 0.5) / m))
          const dd = norm(add(norm(add(td, rotAxis([0, 0, 1], [0, 1, 0], r.next() * 6.28), 1)), [0, 1, 0], r.range(-0.45, 0.45) - o.droop * 0.45))
          const S = o.size * r.range(0.72, 1.25)
          cardStrip(leaf, at, dd, rotAxis([0, 1, 0], dd, r.range(-1.4, 1.4)), S, S, o.droop, 1, S * 1.4, r.next(), c, 0.3, 0.58 + 0.42 * u)
        }
        if (q % 2 === 0) {
          const dd = norm(add(td, [0, 1, 0], -0.3 * o.droop))
          cardStrip(leaf1, pt, dd, rotAxis([0, 1, 0], dd, r.range(-1.3, 1.3)), o.size * 1.7, o.size * 1.7, o.droop, 1, o.size, r.next(), c, 0.3, 0.8)
          cardStrip(leaf1, te, rotAxis(dd, [0, 1, 0], 1.7), rotAxis([0, 1, 0], dd, r.range(-1.3, 1.3)), o.size * 1.5, o.size * 1.5, o.droop, 1, o.size, r.next(), c, 0.3, 0.9)
        }
      }
    }
  }
  return { wood, leaf, wood1, leaf1, height: H, radius: o.crown }
}

const bakeCards = async (b: Baker, r: Rng) => {
  const spruce = new MeshBuilder()
  {
    const twig = (o: V3, d: V3, L: number, W: number, dep: number) => {
      const c: V3 = srgb(96, 70, 48)
      const e = add(o, d, L)
      spruce.tube([o, add(add(o, d, L * 0.5), [0, 0.012, 0]), e], [W, W * 0.7, W * 0.3], 5, () => c)
      const n = Math.round(L * 560)
      for (let k = 0; k < n; k++) {
        const t = k / n
        const a = k * 2.4
        const s = norm(cross(d, [0, 1, 0]))
        const rad = add(add([0, 0, 0], s, Math.cos(a)), [0, 1, 0], Math.sin(a) * 0.75)
        const nd = norm(add(d, rad, 1.05))
        const g = r.range(0.72, 1.2) * (0.75 + 0.4 * t)
        const col: V3 = [srgb(76, 92, 50)[0] * g, srgb(76, 94, 50)[1] * g, srgb(70, 80, 46)[2] * g]
        spruce.needle(add(o, d, L * t), nd, r.range(0.026, 0.038), 0.0027, col)
      }
      if (dep > 0) {
        const m = Math.round(L * 21)
        for (let k = 1; k <= m; k++) {
          const t = 0.1 + (0.86 * k) / m
          const sg = k % 2 ? 1 : -1
          const q = rotAxis(d, [0, 1, 0], sg * r.range(0.72, 1))
          twig(add(add(o, d, L * t), [0, r.range(-0.03, 0.02), 0]), [q[0], q[1] - 0.05, q[2]], L * (dep > 1 ? 0.46 : 0.42) * (1.08 - t * 0.85) * r.range(0.75, 1.1), W * 0.5, dep - 1)
        }
      }
    }
    twig([0, 0, 0.5], [0, 0, -1], 0.98, 0.009, 2)
  }
  const pine = new MeshBuilder()
  {
    const brush = (o: V3, d: V3, L: number) => {
      const n = Math.round(L * 470)
      for (let k = 0; k < n; k++) {
        const t = Math.sqrt(r.range(0.12, 1))
        const a = r.next() * 6.28
        const nd = norm(add(d, [Math.cos(a), Math.sin(a) * 0.6, Math.sin(a + 1)], r.range(0.35, 0.95)))
        const g = r.range(0.62, 1.2) * (0.7 + 0.4 * t), c = srgb(78, 102, 60)
        pine.needle(add(o, d, L * t), nd, r.range(0.065, 0.115), 0.0027, [c[0] * g, c[1] * g, c[2] * g])
      }
    }
    const br = (o: V3, d: V3, L: number, W: number, dep: number) => {
      const c = srgb(118, 84, 58)
      const e = add(o, d, L)
      pine.tube([o, add(add(o, d, L * 0.5), [0, 0.02, 0]), e], [W, W * 0.75, W * 0.4], 5, () => c)
      if (dep < 2) brush(dep ? add(o, d, L * 0.2) : o, d, dep ? L * 0.8 : L)
      else brush(add(o, d, L * 0.78), d, L * 0.22)
      if (dep) {
        const m = dep > 1 ? 11 : 3
        for (let k = 0; k < m; k++) {
          const t = dep > 1 ? 0.2 + (0.72 * k) / m : 0.35 + 0.2 * k
          const q = rotAxis(d, [0, 1, 0], (k % 2 ? 1 : -1) * r.range(0.55, 0.95))
          br(add(o, d, L * t), q, L * (dep > 1 ? 0.46 : 0.5) * (1.2 - t * 0.75), W * 0.5, dep - 1)
        }
      }
    }
    br([0, 0, 0.5], [0, 0, -1], 0.9, 0.0105, 2)
  }
  const spray = (cols: V3[], L0: number, W0: number, n: number, tip: number, weep: number) => {
    const m = new MeshBuilder()
    const br = (o: V3, d: V3, L: number, W: number, dep: number) => {
      const c = srgb(92, 62, 48)
      m.tube([o, add(o, d, L * 0.5), add(o, d, L)], [W, W * 0.7, W * 0.3], 4, () => c)
      const k0 = Math.round(L * n)
      for (let k = 0; k < k0; k++) {
        const t = 0.12 + (0.88 * k) / k0
        const q = rotAxis(d, [0, 1, 0], (k % 2 ? 1 : -1) * r.range(0.35, 1.25))
        const col = r.pick(cols), g = r.range(0.72, 1.22)
        const p = add(add(o, d, L * t), [0, r.range(-0.12, 0.12), 0])
        if (r.next() < 0.18) continue
        m.leaf(p, [q[0], r.range(-0.5, 0.35) - weep, q[2]], norm([r.range(-0.5, 0.5), 1, r.range(-0.5, 0.5)]), L0 * r.range(0.75, 1.15), W0 * r.range(0.8, 1.15), [col[0] * g, col[1] * g, col[2] * g], r.range(-0.2, 0.5), tip)
      }
      if (dep) for (let k = 0; k < 6; k++) {
        const t = 0.14 + (0.8 * (k + r.next() * 0.6)) / 6
        const q = rotAxis(d, [0, 1, 0], (k % 2 ? 1 : -1) * r.range(0.45, 0.95))
        br(add(o, d, L * t), q, L * 0.5 * (1.15 - t * 0.6), W * 0.5, dep - 1)
      }
    }
    br([0, 0, 0.49], [0, 0, -1], 0.84, 0.007, 2)
    return m
  }
  const gold = [srgb(204, 170, 66), srgb(186, 148, 56), srgb(168, 158, 66), srgb(210, 182, 88), srgb(140, 140, 60)]
  const green = [srgb(118, 128, 54), srgb(138, 138, 56), srgb(98, 112, 48), srgb(176, 152, 58), srgb(108, 120, 52)]
  const asp = [srgb(212, 172, 62), srgb(198, 150, 52), srgb(216, 186, 86), srgb(176, 128, 50)]
  const wil = [srgb(122, 128, 74), srgb(140, 138, 74), srgb(104, 114, 66), srgb(164, 146, 68)]
  const fern = new MeshBuilder()
  {
    const cs = [srgb(146, 112, 48), srgb(120, 116, 48), srgb(168, 124, 58)]
    fern.tube([[0, 0, 0.5], [0, 0.02, 0], [0, 0, -0.48]], [0.006, 0.004, 0.001], 5, () => srgb(110, 84, 48))
    for (let k = 0; k < 21; k++) {
      const t = k / 21
      const L = 0.34 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.26 + t * 0.76)), 0.85) * r.range(0.9, 1.05) + 0.01
      for (const sg of [-1, 1]) {
        const d = norm([sg, r.range(-0.1, 0.1), -0.42])
        const o: V3 = [0, 0.01, 0.42 - t * 0.9]
        const c = r.pick(cs), g = r.range(0.75, 1.15)
        const m = Math.max(3, Math.round(L * 58))
        for (let q = 0; q < m; q++) {
          const u = (q + 0.5) / m
          for (const s2 of [-1, 1]) {
            const e = norm(add(d, [0, 0, s2], 1.3))
            fern.leaf(add(o, d, L * u), e, [0, 1, 0], 0.03 * (1.05 - u) + 0.005, 0.0062 * (1.1 - u * 0.6), [c[0] * g, c[1] * g, c[2] * g], 0.3, 0.7)
          }
        }
      }
    }
  }
  const bush = new MeshBuilder()
  {
    const cs = [srgb(148, 62, 38), srgb(122, 98, 42), srgb(98, 104, 46), srgb(168, 84, 40), srgb(112, 46, 36)]
    const st = (o: V3, d: V3, L: number, dep: number) => {
      const e = add(o, d, L)
      bush.tube([o, e], [0.004 * (dep + 1) * 0.5, 0.0015], 4, () => srgb(98, 72, 50))
      for (let k = 0; k < L * 46; k++) {
        const t = r.range(0.15, 1), c = r.pick(cs), g = r.range(0.7, 1.2)
        const a = r.next() * 6.28
        bush.leaf(add(o, d, L * t), norm([Math.cos(a), r.range(-0.3, 0.6), Math.sin(a) - 0.4]), norm([r.range(-0.6, 0.6), 1, r.range(-0.6, 0.6)]), r.range(0.036, 0.056), 0.014, [c[0] * g, c[1] * g, c[2] * g], 0.2, 0.75)
      }
      if (dep) for (let k = 0; k < 4; k++) st(add(o, d, L * r.range(0.25, 0.85)), norm(rotAxis(d, [0, 1, 0], r.range(-0.95, 0.95))), L * r.range(0.4, 0.62), dep - 1)
    }
    for (let k = 0; k < 8; k++) st([r.range(-0.16, 0.16), 0, 0.5], norm([r.range(-0.55, 0.55), 0, -1]), r.range(0.45, 0.72), 2)
  }
  const box: [number, number, number, number] = [-0.5, 0.5, -0.5, 0.5]
  return {
    spruce: await b.card(spruce.build(), 512, 512, [-0.34, 0.34, -0.5, 0.5]),
    pine: await b.card(pine.build(), 512, 512, box),
    birch: await b.card(spray(gold, 0.078, 0.027, 21, 0.72, 0).build(), 512, 512, box),
    birch2: await b.card(spray(green, 0.078, 0.027, 21, 0.72, 0).build(), 512, 512, box),
    aspen: await b.card(spray(asp, 0.078, 0.036, 20, 0.85, 0).build(), 512, 512, box),
    willow: await b.card(spray(wil, 0.12, 0.016, 26, 0.8, 0.1).build(), 512, 512, box),
    fern: await b.card(fern.build(), 256, 512, [-0.36, 0.36, -0.5, 0.5]),
    bush: await b.card(bush.build(), 512, 512, box),
  }
}
export type Cards = Awaited<ReturnType<typeof bakeCards>>

const plates = (p: N, around: number, per: number, gap: number) => {
  const u = p.x.div(6), m = p.y.div(1.5), tau = Math.PI * 2
  const bend = sin(u.mul(tau * 3).add(m.mul(4.3))).mul(0.34).add(sin(u.mul(tau * 7).sub(m.mul(9.7))).mul(0.2)).add(vnoise(vec2(p.x.mul(5), m.mul(17))).sub(0.5).mul(0.45))
  const x = u.mul(around).add(bend).toVar()
  const col = x.floor().mod(around).toVar()
  const y = m.mul(per).mul(hashN(vec2(col, 7)).mul(0.6).add(0.7)).add(hashN(vec2(col, 3)).mul(9)).add(sin(x.mul(4)).mul(0.12)).toVar()
  const e = vec2(x.fract().sub(0.5).abs(), y.fract().sub(0.5).abs().mul(0.97))
  const side = smoothstep(0.5, 0.5 - gap, e.x), end = smoothstep(0.5, 0.5 - gap * 0.6, e.y)
  return { h: side.mul(end.mul(0.6).add(0.4)), id: hashN(vec2(col, y.floor())) }
}
const BARK: Record<string, (p: N, h: N) => { c: N; n: N }> = {
  spruce: (p) => {
    const a = plates(p, 17, 15, 0.3), f = vnoise(vec2(p.x.mul(30), p.y.mul(28))), g = vnoise(vec2(p.x.mul(2.5), p.y.mul(1.3)))
    const k = a.h.mul(0.62).add(f.mul(0.38))
    return { c: mix(vec3(0.026, 0.019, 0.015), mix(vec3(0.12, 0.094, 0.074), vec3(0.15, 0.135, 0.115), g), k.mul(a.id.mul(0.4).add(0.72))), n: k }
  },
  pine: (p, h) => {
    const a = plates(p, 9, 4.6, 0.34), b = plates(p.add(vec2(0.4, 9)), 21, 13, 0.25), f = vnoise(vec2(p.x.mul(26), p.y.mul(40))), w = vnoise(p.mul(vec2(3, 1.4)))
    const k = a.h.mul(0.62).add(b.h.mul(a.h).mul(0.2)).add(f.mul(0.18)).toVar()
    const lo = mix(vec3(0.02, 0.013, 0.01), mix(vec3(0.15, 0.106, 0.077), vec3(0.19, 0.155, 0.125), b.id), k.mul(a.id.mul(0.3).add(0.8)))
    const hi = mix(vec3(0.13, 0.055, 0.022), vec3(0.3, 0.145, 0.062), b.h.mul(0.5).add(f.mul(0.3)).add(b.id.mul(0.2)))
    const up = smoothstep(0.3, 0.55, h.add(w.mul(0.12)))
    return { c: mix(lo, hi, up), n: k.mul(up.mul(-0.75).add(1)) }
  },
  birch: (p, h) => {
    const a = vnoise(vec2(p.x.mul(2.2), p.y.mul(17))), b = vnoise(vec2(p.x.mul(1.4), p.y.mul(3.2))), g = vnoise(vec2(p.x.mul(11), p.y.mul(60)))
    const scar = smoothstep(0.7, 0.78, a.mul(0.75).add(b.mul(0.36)))
    const c = mix(vec3(0.46, 0.43, 0.38), vec3(0.62, 0.59, 0.54), g)
    const low = smoothstep(0.09, 0.015, h.sub(b.mul(0.05)))
    return { c: mix(c, vec3(0.032, 0.026, 0.022), max(scar, low.mul(0.85))), n: scar.oneMinus().mul(0.4) }
  },
  aspen: (p, h) => {
    const a = vnoise(vec2(p.x.mul(3), p.y.mul(5))), b = vnoise(vec2(p.x.mul(14), p.y.mul(4)))
    const low = smoothstep(0.2, 0.02, h.sub(a.mul(0.1)))
    return { c: mix(mix(vec3(0.16, 0.17, 0.125), vec3(0.27, 0.275, 0.21), a), vec3(0.04, 0.036, 0.03), max(low.mul(b.mul(0.6).add(0.4)), smoothstep(0.76, 0.82, a))), n: b.mul(0.5) }
  },
}

interface Kind {
  model: TreeModel
  card: Card
  bark: string
  tint: [number, number, number]
  trans: number
}
const NEAR_CAP = 900
const IMP_W = 128
const IMP_H = 256
const VIEWS = 8

export class Forest {
  group = new THREE.Group()
  kinds: Kind[] = []
  near: { kind: number; lod: number; mesh: THREE.InstancedBufferGeometry; attr: THREE.InstancedBufferAttribute; count: number }[] = []
  world: World
  tex: WorldTextures
  last = new THREE.Vector4(1e9, 0, 0, 0)
  cards!: Cards
  l0 = T.uniform(44)
  l1 = T.uniform(135)
  impostors: { mesh: THREE.Mesh; x: number; z: number }[] = []
  private frustum = new THREE.Frustum()
  private pm = new THREE.Matrix4()
  constructor(world: World, tex: WorldTextures) {
    this.world = world
    this.tex = tex
  }
  async build(b: Baker, scale: number) {
    this.l0.value *= scale
    this.l1.value *= scale
    const r = new Rng(this.world.seed + 77)
    const c = (this.cards = await bakeCards(b, r))
    const m = (seed: number, f: (r: Rng) => TreeModel) => f(new Rng(this.world.seed * 13 + seed))
    this.kinds = [
      { model: m(1, (r) => conifer(r, 21, 2.7, 0.21, 1, 0.07)), card: c.spruce, bark: 'spruce', tint: [1, 1, 1], trans: 0.28 },
      { model: m(2, (r) => conifer(r, 17, 2.4, 0.18, 0.95, 0.12)), card: c.spruce, bark: 'spruce', tint: [1.08, 1.02, 0.88], trans: 0.28 },
      { model: m(3, (r) => conifer(r, 12, 2.15, 0.14, 0.9, 0.03)), card: c.spruce, bark: 'spruce', tint: [0.92, 1.03, 1.08], trans: 0.28 },
      { model: m(4, (r) => branched(r, { H: 20, R: 0.22, base: 0.52, crown: 3.1, limbs: 40, spray: 8, size: 0.62, up: 0.12, droop: -0.35, flat: true })), card: c.pine, bark: 'pine', tint: [0.8, 0.95, 0.88], trans: 0.25 },
      { model: m(5, (r) => branched(r, { H: 16, R: 0.19, base: 0.4, crown: 2.9, limbs: 38, spray: 8, size: 0.6, up: 0.1, droop: -0.35, flat: true })), card: c.pine, bark: 'pine', tint: [0.9, 0.96, 0.8], trans: 0.25 },
      { model: m(6, (r) => branched(r, { H: 15, R: 0.13, base: 0.26, crown: 2.5, limbs: 34, spray: 6, size: 0.66, up: 0.55, droop: 0.75 })), card: c.birch, bark: 'birch', tint: [1, 1, 1], trans: 0.85 },
      { model: m(7, (r) => branched(r, { H: 12, R: 0.105, base: 0.22, crown: 2.2, limbs: 30, spray: 6, size: 0.62, up: 0.55, droop: 0.7 })), card: c.birch2, bark: 'birch', tint: [1, 1, 1], trans: 0.75 },
      { model: m(8, (r) => branched(r, { H: 16, R: 0.14, base: 0.36, crown: 2.3, limbs: 34, spray: 6, size: 0.62, up: 0.6, droop: 0.3 })), card: c.aspen, bark: 'aspen', tint: [1, 1, 1], trans: 0.85 },
      { model: m(9, (r) => branched(r, { H: 4.4, R: 0.045, base: 0.18, crown: 1.15, limbs: 36, spray: 3, size: 0.55, up: 0.7, droop: 0.4, stems: 5 })), card: c.willow, bark: 'aspen', tint: [1, 1, 1], trans: 0.7 },
      { model: m(10, (r) => conifer(r, 2, 0.62, 0.022, 0.5, 0.05)), card: c.spruce, bark: 'spruce', tint: [1.05, 1.1, 0.95], trans: 0.35 },
      { model: m(11, (r) => {
        const t = branched(r, { H: 9, R: 0.15, base: 0.3, crown: 1.1, limbs: 16, spray: 0, size: 0.01, up: -0.1, droop: 0.4 })
        t.leaf = new MeshBuilder()
        t.leaf1 = new MeshBuilder()
        return t
      }), card: c.spruce, bark: 'aspen', tint: [1, 1, 1], trans: 0 },
    ]
    this.kinds.forEach((k, i) => {
      for (const lod of [0, 1]) {
        const attr = new THREE.InstancedBufferAttribute(new Float32Array(NEAR_CAP * 5 * (lod ? 2 : 1)), 5)
        attr.setUsage(THREE.DynamicDrawUsage)
        const inst = new THREE.InstancedInterleavedBuffer(attr.array as Float32Array, 5)
        inst.setUsage(THREE.DynamicDrawUsage)
        const geos: THREE.InstancedBufferGeometry[] = []
        for (const part of ['wood', 'leaf'] as const) {
          const mb = k.model[(part + (lod ? '1' : '')) as 'wood']
          if (!mb.count) continue
          const g = new THREE.InstancedBufferGeometry().copy(mb.build() as never) as THREE.InstancedBufferGeometry
          g.setAttribute('iPos', new THREE.InterleavedBufferAttribute(inst, 4, 0))
          g.setAttribute('iRot', new THREE.InterleavedBufferAttribute(inst, 1, 4))
          g.instanceCount = 0
          const mat = part === 'wood' ? this.woodMaterial(k, lod) : this.leafMaterial(k, lod)
          const me = new THREE.Mesh(g, mat)
          me.frustumCulled = false
          me.receiveShadow = true
          me.castShadow = lod === 1
          if (lod === 1) {
            const sh = new THREE.Mesh(g, mat)
            sh.frustumCulled = false
            sh.castShadow = true
            sh.layers.set(1)
            me.castShadow = false
            this.group.add(sh)
          }
          this.group.add(me)
          geos.push(g)
        }
        this.near.push({ kind: i, lod, mesh: geos[0]!, attr: inst as never, count: 0 })
        ;(this.near[this.near.length - 1] as N).geos = geos
      }
    })
    await this.bakeImpostors(b.r)
  }
  private place(lod: number, lib = false) {
    const tex = this.tex
    return (n: N) => {
      const ip = attribute('iPos', 'vec4'), ir = attribute('iRot', 'float')
      const c = cos(ir), s = sin(ir)
      const rot = (v: N) => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)))
      n.assign(rot(attribute('normal', 'vec3')))
      const lp = rot(attribute('position', 'vec3')).mul(ip.w).toVar()
      const fx = attribute('flex', 'vec3')
      const w = sway(tex, ip.xyz, lp.y, fx, false), q = sway(tex, ip.xyz, lp.y, fx, true)
      const p = ip.xyz.add(lp)
      positionPrevious.assign(p.add(q))
      return p.add(w)
    }
  }
  private fade(lod: number) {
    const d = varying(attribute('iPos', 'vec4').xz.sub(U.eye.xz).length().div(U.lod))
    const k = dither()
    const a = smoothstep(this.l0.mul(0.86), this.l0, d), b = smoothstep(this.l1.mul(0.88), this.l1, d)
    return lod === 0 ? a.lessThan(k) : a.greaterThanEqual(k).and(b.lessThan(k))
  }
  private woodMaterial(k: Kind, lod: number) {
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.92 }) as N
    const n = varying(vec3(), 'vTn')
    m.positionNode = Fn(() => this.place(lod)(n))()
    const pB = T.property('float', 'barkH')
    m.colorNode = Fn(() => {
      const u = uv()
      const b = BARK[k.bark]!(u.mul(vec2(3, 3)), attribute('color', 'vec3').x)
      pB.assign(b.n)
      const mossy = smoothstep(0.6, 0.7, vnoise(positionWorld.xz.mul(3).add(positionWorld.y)).mul(0.32).add(vnoise(u.mul(vec2(22, 26))).mul(0.2)).add(n.z.mul(-0.25)).add(smoothstep(3.5, 0, positionWorld.y.sub(attribute('iPos', 'vec4').y)).mul(0.5)))
      const hg = positionWorld.y.sub(this.tex.groundH(positionWorld.xz)), foot = smoothstep(0.16, 0.0, hg.sub(vnoise(positionWorld.xz.mul(9)).mul(0.13)).sub(vnoise(positionWorld.xz.mul(31)).mul(0.05)))
      const bk = mix(b.c, mix(vec3(0.03, 0.042, 0.011), vec3(0.085, 0.1, 0.026), vnoise(u.mul(vec2(60, 40)))), mossy.mul(0.85))
      const c = mix(bk, mix(vec3(0.03, 0.021, 0.013), vec3(0.085, 0.056, 0.03), vnoise(positionWorld.xz.mul(43).add(positionWorld.y.mul(37)))), foot.mul(0.92))
      return vec4(c.mul(U.wet.mul(-0.4).add(1)), 1)
    })()
    const vn = toView(n), vp = T.positionView, dx = vp.dFdx(), dy = vp.dFdy()
    const r1 = dy.cross(vn), r2 = vn.cross(dx), det = dx.dot(r1)
    if (lod === 0) m.normalNode = Fn(() => {
      const u = uv().mul(3).toVar(), h = attribute('color', 'vec3').x
      const at = (q: N) => BARK[k.bark]!(q, h).n.mul(0.024)
      const h0 = pB.mul(0.024), gx = at(u.add(u.dFdx())).sub(h0), gy = at(u.add(u.dFdy())).sub(h0)
      return normalize(det.abs().mul(vn).sub(r1.mul(gx).add(r2.mul(gy)).mul(det.sign())))
    })()
    else m.normalNode = normalize(vn)
    m.aoNode = this.tex.canopyAO(positionWorld, positionWorld.y.sub(attribute('iPos', 'vec4').y))
    const rim = positionWorld.y.sub(this.tex.groundH(positionWorld.xz))
    m.maskNode = lod ? this.fade(lod) : this.fade(lod).and(rim.greaterThan(vnoise(positionWorld.xz.mul(17)).mul(0.1).add(vnoise(positionWorld.xz.mul(61)).mul(0.05)).sub(0.03)))
    m.maskShadowNode = T.bool(true)
    return m as THREE.Material
  }
  private leafMaterial(k: Kind, lod: number) {
    const m = new LeafMaterial() as N
    const n = varying(vec3(), 'vTn')
    m.positionNode = Fn(() => this.place(lod)(n))()
    const map = texture(k.card.map), nm = texture(k.card.normal)
    const vc = attribute('color', 'vec3')
    const rnd = varying(hashN(attribute('iPos', 'vec4').xz))
    const tone = varying(mix(vec3(0.82, 0.86, 0.9), vec3(1.18, 1.1, 0.92), hashN(attribute('iPos', 'vec4').zx.add(3))))
    m.colorNode = Fn(() => {
      const c = map.sample(uv())
      const t = c.rgb.mul(vec3(...k.tint)).mul(tone).mul(vc.x.mul(0.75).add(0.35)).mul(rnd.mul(0.3).add(0.85))
      return vec4(t.mul(U.wet.mul(-0.25).add(1)), 1)
    })()
    m.maskNode = map.sample(uv()).a.greaterThan(dither().mul(0.82).add(0.09)).and(this.fade(lod))
    m.maskShadowNode = map.sample(uv()).a.greaterThan(interleavedGradientNoise(screenCoordinate.xy).mul(0.8).add(0.1))
    const tn = nm.sample(uv()).xyz.mul(2).sub(1)
    m.normalNode = normalize(toView(n).add(vec3(tn.x, tn.y.negate(), 0).mul(0.55)))
    m.trans = vec3(1.15, 1.05, 0.55).mul(k.trans)
    m.gloss = 0.03
    const h = positionWorld.y.sub(attribute('iPos', 'vec4').y)
    m.aoNode = this.tex.canopyAO(positionWorld, h.mul(0.8)).mul(vc.y.mul(0.5).add(0.5)).mul(vc.x.mul(0.5).add(0.5))
    return m as THREE.Material
  }

  private async bakeImpostors(r: THREE.WebGPURenderer) {
    const K = this.kinds.length
    const W = IMP_W * VIEWS, H = IMP_H * K
    const rt = new THREE.RenderTarget(W, H, { count: 2, type: THREE.UnsignedByteType, format: THREE.RGBAFormat })
    rt.textures[0]!.name = 'output'
    rt.textures[1]!.name = 'aux'
    rt.scissorTest = true
    const dims: [number, number][] = []
    const cc = r.getClearColor(new THREE.Color() as never).clone(), ca = r.getClearAlpha()
    r.setClearColor(0, 0)
    const ac = r.autoClear
    r.setRenderTarget(rt)
    r.clear()
    r.autoClear = false
    for (let i = 0; i < K; i++) {
      const k = this.kinds[i]!
      const hh = k.model.height * 1.04 + 0.3, hw = hh / 4
      dims.push([hw, hh])
      const sc = new THREE.Scene()
      for (const part of ['wood', 'leaf'] as const) {
        const mb = k.model[part]
        if (!mb.count) continue
        const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }) as N
        const n = T.normalWorld
        if (part === 'leaf') {
          const s = texture(k.card.map).sample(uv())
          const vc = attribute('color', 'vec3')
          m.colorNode = vec4(s.rgb.mul(vec3(...k.tint)).mul(vc.x.mul(0.75).add(0.35)).mul(1).pow(1 / 2.2), 1)
          m.maskNode = s.a.greaterThan(T.fract(interleavedGradientNoise(screenCoordinate.xy)).mul(0.7).add(0.15))
          m.mrtNode = T.mrt({ aux: vec4(T.varying(attribute('normal', 'vec3')).mul(0.5).add(0.5), 1) })
        } else {
          m.colorNode = Fn(() => vec4(BARK[k.bark]!(uv().mul(3), attribute('color', 'vec3').x).c.pow(1 / 2.2), 1))()
          m.mrtNode = T.mrt({ aux: vec4(n.mul(0.5).add(0.5), 0.5) })
        }
        const ge = mb.build()
        if (part === 'wood') {
          const pp = ge.getAttribute('position') as THREE.BufferAttribute, nn = ge.getAttribute('normal') as THREE.BufferAttribute
          for (let q = 0; q < pp.count; q++) pp.setXYZ(q, pp.getX(q) + nn.getX(q) * k.model.height * 0.0045, pp.getY(q), pp.getZ(q) + nn.getZ(q) * k.model.height * 0.0045)
        }
        const me = new THREE.Mesh(ge, m)
        me.frustumCulled = false
        sc.add(me)
      }
      for (let v = 0; v < VIEWS; v++) {
        const a = (v / VIEWS) * Math.PI * 2
        const cam = new THREE.OrthographicCamera(-hw, hw, hh - 0.3, -0.3, 0.1, 80)
        cam.position.set(Math.sin(a) * 40, 5, Math.cos(a) * 40)
        cam.lookAt(0, 0, 0)
        cam.position.y = 5
        cam.updateMatrixWorld()
        rt.viewport.set(v * IMP_W, i * IMP_H, IMP_W, IMP_H)
        rt.scissor.set(v * IMP_W, i * IMP_H, IMP_W, IMP_H)
        r.render(sc, cam)
      }
    }
    const read = async (i: number) => new Uint8Array((await r.readRenderTargetPixelsAsync(rt, 0, 0, W, H, i)).buffer)
    const a = await read(0), b = await read(1)
    r.setRenderTarget(null)
    r.autoClear = ac
    r.setClearColor(cc, ca)
    rt.dispose()
    const col = new Uint8Array(W * H * 4), nor = new Uint8Array(W * H * 4)
    col.set(a)
    nor.set(b)
    for (let it = 0; it < 5; it++) {
      const c0 = col.slice(), n0 = nor.slice()
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4
          if (c0[i]! + c0[i + 1]! + c0[i + 2]! > 0) continue
          let n = 0
          const s = [0, 0, 0, 0, 0, 0]
          for (const [X, Y] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
            if (X < 0 || Y < 0 || X >= W || Y >= H) continue
            const j = (Y * W + X) * 4
            if (c0[j]! + c0[j + 1]! + c0[j + 2]! === 0) continue
            n++
            for (let q = 0; q < 3; q++) {
              s[q]! += c0[j + q]!
              s[q + 3]! += n0[j + q]!
            }
          }
          if (n) for (let q = 0; q < 3; q++) {
            col[i + q] = s[q]! / n
            nor[i + q] = s[q + 3]! / n
          }
        }
    }
    const mips = (d: Uint8Array, sharpen: boolean) => {
      const out = [{ data: d, width: W, height: H }]
      let w = W, h = H, p = d
      for (let l = 0; l < 4; l++) {
        const w2 = w >> 1, h2 = h >> 1
        const o = new Uint8Array(w2 * h2 * 4)
        for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) for (let c = 0; c < 4; c++) {
          const s = p[(y * 2 * w + x * 2) * 4 + c]! + p[(y * 2 * w + x * 2 + 1) * 4 + c]! + p[((y * 2 + 1) * w + x * 2) * 4 + c]! + p[((y * 2 + 1) * w + x * 2 + 1) * 4 + c]!
          o[(y * w2 + x) * 4 + c] = Math.min(255, (s / 4) * (c === 3 && sharpen ? 1.05 : 1))
        }
        out.push({ data: o, width: w2, height: h2 })
        p = o
        w = w2
        h = h2
      }
      const t = new THREE.DataTexture(d as Uint8Array<ArrayBuffer>, W, H, THREE.RGBAFormat, THREE.UnsignedByteType)
      t.mipmaps = out as never
      t.generateMipmaps = false
      t.magFilter = THREE.LinearFilter
      t.minFilter = THREE.LinearMipmapLinearFilter
      t.needsUpdate = true
      return t
    }
    const map = mips(col, true), nm = mips(nor, false)
    map.colorSpace = THREE.SRGBColorSpace

    const m = new LeafMaterial() as N
    const vUv = varying(vec2(), 'iUv'), vB = varying(float(), 'iBlend'), vU2 = varying(float(), 'iU2'), vY = varying(float(), 'iHgt'), vD = varying(float(), 'iDst'), vR = varying(float(), 'iRnd'), vA = varying(float(), 'iAng')
    const dimN = T.uniformArray(dims.map((d) => new THREE.Vector2(d[0], d[1])), 'vec2')
    m.positionNode = Fn(() => {
      const ip = attribute('iPos', 'vec4'), ik = attribute('iKind', 'vec2')
      const to = cameraPosition.sub(ip.xyz).toVar()
      const d = to.xz.length().toVar()
      const e = d.div(U.lod)
      const dm = dimN.element(T.int(ik.x))
      const keep = hashN(ip.xz.mul(0.37))
      const lim = mix(5200, 1150, keep.pow(0.6))
      const grow = mix(1, 1.35, smoothstep(900, 3500, d))
      const vis = e.greaterThan(this.l1.mul(0.87)).and(d.lessThan(lim))
      const f = to.xz.div(d.max(0.01))
      const rt = vec3(f.y, 0, f.x.negate())
      const q = attribute('position', 'vec3')
      const ang = T.atan(f.x, f.y).sub(ik.y).div(Math.PI * 2).add(1).mul(VIEWS).toVar()
      const v0 = floor(ang).mod(VIEWS), v1 = floor(ang).add(1).mod(VIEWS)
      vB.assign(fract(ang))
      vUv.assign(vec2(v0.add(q.x).div(VIEWS), float(ik.x).add(q.y.oneMinus().mul(0.995).add(0.0025)).div(K)))
      vU2.assign(v1.add(q.x).div(VIEWS))
      vY.assign(q.y.mul(dm.y))
      vD.assign(e)
      vR.assign(keep)
      vA.assign(ik.y)
      const sc = ip.w.mul(select(vis, grow, 0))
      const lean = tex2sway(this.tex, ip.xyz, q.y.mul(dm.y).mul(ip.w), false)
      const p = ip.xyz.add(rt.mul(q.x.sub(0.5).mul(2).mul(dm.x).mul(sc))).add(vec3(0, q.y.mul(dm.y).sub(0.3).mul(sc), 0)).toVar()
      positionPrevious.assign(p.add(tex2sway(this.tex, ip.xyz, q.y.mul(dm.y).mul(ip.w), true)))
      return p.add(lean)
    })()
    const mt = texture(map), nt = texture(nm)
    const u = select(dither().lessThan(vB), vec2(vU2, vUv.y), vUv)
    const gx = vUv.dFdx(), gy = vUv.dFdy()
    const s = mt.sample(u).grad(gx, gy)
    const cover = smoothstep(0.2, 0.72, s.a.sub(vnoise(vUv.mul(vec2(VIEWS * 9, K * 22)).add(vR.mul(91))).sub(0.35).mul(0.3)))
    m.colorNode = vec4(s.rgb.mul(mix(0.8, 1.2, vR)).mul(U.wet.mul(-0.25).add(1)), 1)
    m.maskNode = cover.greaterThan(dither().mul(0.9).add(0.05)).and(smoothstep(this.l1.mul(0.88), this.l1, vD).greaterThanEqual(dither()))
    const ns = nt.sample(u).grad(gx, gy)
    const nn = ns.xyz.mul(2).sub(1)
    const cs = cos(vA), sn = sin(vA)
    m.normalNode = toView(vec3(nn.x.mul(cs).add(nn.z.mul(sn)), nn.y, nn.z.mul(cs).sub(nn.x.mul(sn))))
    m.trans = vec3(1.15, 1.05, 0.55).mul(ns.a.mul(0.5))
    m.gloss = 0.01
    m.aoNode = this.tex.canopyAO(positionWorld, vY.mul(0.8)).mul(0.8)

    const quad = new THREE.BufferGeometry()
    quad.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3))
    quad.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
    quad.setIndex([0, 1, 2, 0, 2, 3])
    const tr = this.world.d.trees
    const G = 16
    for (let by = 0; by < TCELLS; by += G)
      for (let bx = 0; bx < TCELLS; bx += G) {
        const ps: number[] = [], ks: number[] = []
        let y0 = 1e9, y1 = -1e9
        for (let cy = by; cy < by + G; cy++)
          for (let cx = bx; cx < bx + G; cx++) {
            const cI = cy * TCELLS + cx
            for (let i = tr.cellStart[cI]!; i < tr.cellStart[cI + 1]!; i++) {
              const o = i * TREE_STRIDE, kd = tr.kind[i]!
              if (kd === 9) continue
              ps.push(tr.data[o]!, tr.data[o + 1]!, tr.data[o + 2]!, tr.data[o + 3]!)
              ks.push(kd, tr.data[o + 4]!)
              y0 = Math.min(y0, tr.data[o + 1]!)
              y1 = Math.max(y1, tr.data[o + 1]!)
            }
          }
        if (!ks.length) continue
        const g = new THREE.InstancedBufferGeometry().copy(quad as never) as THREE.InstancedBufferGeometry
        g.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(ps), 4))
        g.setAttribute('iKind', new THREE.InstancedBufferAttribute(new Float32Array(ks), 2))
        g.instanceCount = ks.length / 2
        const sz = G * TCELL
        const cx = bx * TCELL - HALF + sz / 2, cz = by * TCELL - HALF + sz / 2
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, (y0 + y1) / 2 + 10, cz), Math.hypot(sz * 0.72, (y1 - y0) / 2 + 26))
        const me = new THREE.Mesh(g, m)
        me.receiveShadow = true
        this.group.add(me)
        this.impostors.push({ mesh: me, x: cx, z: cz })
      }
  }
  update(cam: THREE.PerspectiveCamera, eye: THREE.Vector3, force = false) {
    const lod = U.lod.value as number
    const f = cam.getWorldDirection(new THREE.Vector3())
    const l = this.last
    if (!force && Math.hypot(eye.x - l.x, eye.z - l.y) < 2.5 && Math.abs(Math.atan2(f.x, f.z) - l.z) < 0.06 && Math.abs(lod - l.w) < 0.02) return
    l.set(eye.x, eye.z, Math.atan2(f.x, f.z), lod)
    this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.pm)
    const cnt = this.near.map(() => 0)
    const L0 = this.l0.value as number, L1 = this.l1.value as number
    const R = Math.min(L1 * lod, 1400)
    const t = this.world.d.trees
    const sph = new THREE.Sphere(new THREE.Vector3(), 32)
    const cells: { c: number; d: number; vis: boolean }[] = []
    const x0 = Math.max(0, Math.floor((eye.x - R + HALF) / TCELL)), x1 = Math.min(TCELLS - 1, Math.floor((eye.x + R + HALF) / TCELL))
    const y0 = Math.max(0, Math.floor((eye.z - R + HALF) / TCELL)), y1 = Math.min(TCELLS - 1, Math.floor((eye.z + R + HALF) / TCELL))
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const c = cy * TCELLS + cx
        if (t.cellStart[c] === t.cellStart[c + 1]) continue
        const X = (cx + 0.5) * TCELL - HALF, Z = (cy + 0.5) * TCELL - HALF
        const d = Math.hypot(X - eye.x, Z - eye.z)
        if (d - 23 > R) continue
        sph.center.set(X, t.data[t.cellStart[c]! * TREE_STRIDE + 1]! + 9, Z)
        const vis = this.frustum.intersectsSphere(sph)
        if (!vis && d > 95) continue
        cells.push({ c, d, vis })
      }
    cells.sort((a, b) => a.d - b.d)
    for (const { c } of cells)
      for (let i = t.cellStart[c]!; i < t.cellStart[c + 1]!; i++) {
        const o = i * TREE_STRIDE
        const d = Math.hypot(t.data[o]! - eye.x, t.data[o + 2]! - eye.z)
        const e = d / lod
        if (e > L1) continue
        const k = t.kind[i]!
        const put = (lodI: number) => {
          const s = k * 2 + lodI
          const n = this.near[s]!
          const cap = n.attr.array.length / 5
          if (cnt[s]! >= cap) return
          n.attr.array.set(t.data.subarray(o, o + 5), cnt[s]! * 5)
          cnt[s]!++
        }
        if (e < L0) put(0)
        if (e > L0 * 0.85 || d < 95) put(1)
      }
    this.near.forEach((n, i) => {
      for (const g of (n as N).geos as THREE.InstancedBufferGeometry[]) g.instanceCount = cnt[i]!
      n.attr.needsUpdate = true
    })
  }
}
const tex2sway = (tex: WorldTextures, base: N, h: N, prev: boolean) => sway(tex, base, h, vec3(0), prev)

interface Band {
  geo: THREE.InstancedBufferGeometry
  attr: THREE.InstancedBufferAttribute
  size: number
  r0: number
  r1: number
  cap: number
}

export class Grass {
  group = new THREE.Group()
  bands: Band[] = []
  tex: WorldTextures
  world: World
  press = Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, 0, 0))
  pressN = T.uniformArray(this.press, 'vec4')
  private frustum = new THREE.Frustum()
  private pm = new THREE.Matrix4()
  constructor(world: World, tex: WorldTextures, q: number) {
    this.world = world
    this.tex = tex
    const defs = [
      { size: 4, tufts: Math.round(520 * q), blades: 11, seg: 5, r0: 0, r1: 15, w: 1 },
      { size: 8, tufts: Math.round(760 * q), blades: 8, seg: 2, r0: 9, r1: 48, w: 1.5 },
      { size: 16, tufts: Math.round(1500 * q), blades: 5, seg: 1, r0: 26, r1: 150, w: 3.2 },
    ]
    defs.forEach((d, bi) => {
      const r = new Rng(900 + bi)
      const p: number[] = [], idx: number[] = [], a: number[] = [], b: number[] = []
      for (let t = 0; t < d.tufts; t++) {
        const tx = r.next(), tz = r.next(), th = r.next()
        for (let k = 0; k < d.blades; k++) {
          const ang = r.next() * 6.28, rad = r.next() * 0.075
          const o = p.length / 3
          const h = r.range(0.4, 1.15), lean = 0.1 + 1.05 * Math.pow(r.next(), 1.4), typ = r.next()
          for (let s = 0; s <= d.seg; s++)
            for (const side of s === d.seg ? [0] : [-1, 1]) {
              p.push(tx, s / d.seg, tz)
              a.push(ang, rad, h, lean)
              b.push(side * d.w, th, typ, r.next() * 0)
            }
          for (let s = 0; s < d.seg; s++) {
            const i = o + s * 2
            if (s === d.seg - 1) idx.push(i, i + 1, i + 2)
            else idx.push(i, i + 1, i + 3, i, i + 3, i + 2)
          }
        }
      }
      const g = new THREE.InstancedBufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
      g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(p.length).fill(0.57), 3))
      g.setAttribute('bA', new THREE.Float32BufferAttribute(a, 4))
      g.setAttribute('bB', new THREE.Float32BufferAttribute(b, 4))
      g.setIndex(idx)
      const cap = 900
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4)
      attr.setUsage(THREE.DynamicDrawUsage)
      g.setAttribute('iTile', attr)
      g.instanceCount = 0
      const m = new THREE.Mesh(g, this.material(d.size, d.r0, d.r1, bi, d.tufts))
      m.frustumCulled = false
      m.receiveShadow = true
      m.castShadow = false
      this.group.add(m)
      this.bands.push({ geo: g, attr, size: d.size, r0: d.r0, r1: d.r1, cap })
    })
  }
  private material(size: number, r0: number, r1: number, bi: number, _t: number) {
    const tex = this.tex
    const m = new LeafMaterial() as N
    const vN = varying(vec3(), 'gN'), vC = varying(vec3(), 'gC'), vT = varying(float(), 'gT'), vAo = varying(float(), 'gAo')
    m.positionNode = Fn(() => {
      const it = attribute('iTile', 'vec4'), q = attribute('position', 'vec3'), A = attribute('bA', 'vec4'), B = attribute('bB', 'vec4')
      const c = cos(it.z), s = sin(it.z)
      const l = q.xz.sub(0.5).mul(size)
      const root = it.xy.add(vec2(l.x.mul(c).add(l.y.mul(s)), l.y.mul(c).sub(l.x.mul(s)))).toVar()
      const ang = A.x.add(it.z)
      const dir = vec2(cos(ang), sin(ang)).toVar()
      const bp = root.add(dir.mul(A.y)).toVar()
      const sp = tex.splatAt(root, 0).toVar(), dt = tex.detailAt(root, 0).toVar()
      const nz = vnoise(root.div(5.3)).toVar(), n2 = vnoise(root.div(1.35).add(9)).toVar()
      const d = root.sub(U.eye.xz).length().div(U.lod).toVar()
      const slope = tex.normalAt(root, 0).y.oneMinus()
      const forest = smoothstep(0.2, 0.55, sp.r.add(nz.mul(0.24)).sub(0.12))
      const meadow = forest.oneMinus().mul(smoothstep(0.6, 0.25, sp.b.add(slope.mul(1.2)))).toVar()
      const wetl = smoothstep(0.35, 0.65, sp.a.add(nz.mul(0.3)).sub(0.15)).toVar()
      const alp = smoothstep(0.42, 0.58, vnoise(root.div(7.1)).mul(0.6).add(vnoise(root.div(1.7)).mul(0.4))).mul(smoothstep(0.2, 0.08, slope)).mul(smoothstep(0.3, 0.6, sp.b)).mul(forest.oneMinus()).mul(0.8).toVar()
      const dens = meadow.mul(mix(nz.mul(0.4).add(n2.mul(0.45)).add(0.55), n2.mul(1.3).add(0.2), wetl)).add(forest.mul(smoothstep(0.5, 0.72, n2.mul(0.6).add(nz.mul(0.45))).mul(0.7).add(0.2))).add(alp).mul(dt.g.mul(0.9).oneMinus()).toVar()
      const show = smoothstep(0, 0.12, dens.sub(B.y.mul(0.92))).toVar()
      const inn = smoothstep(r0, r0 + 3 + bi * 4, d.sub(B.z.mul(1.5)))
      const outg = smoothstep(r1, r1 * 0.72, d.add(B.y.mul(r1 * 0.22)))
      show.mulAssign(bi === 0 ? outg : inn.mul(outg))
      const y = tex.groundH(root).toVar()
      const wl = tex.waterH(root).toVar()
      const deep = wl.sub(y)
      show.mulAssign(smoothstep(0.55, 0.2, deep))
      const rp = vnoise(root.div(13).add(31)).mul(0.62).add(vnoise(root.div(4.1).add(5)).mul(0.38)).toVar()
      const reed = wetl.mul(smoothstep(0.5, 0.64, rp.add(smoothstep(-0.25, 0.1, deep).mul(0.1)))).toVar()
      show.mulAssign(mix(1, smoothstep(0.36, 0.47, rp.add(B.y.sub(0.5).mul(0.1))), smoothstep(-0.02, 0.1, deep)))
      const stem = max(T.step(bi ? 0.95 : 0.9, B.z).mul(meadow).mul(reed.oneMinus()), T.step(0.8, B.z).mul(reed)).toVar()
      const hgt = mix(mix(mix(0.33, 0.72, nz.mul(0.6).add(n2.mul(0.5)).mul(nz.add(0.35)).clamp(0, 1)), mix(0.3, 0.7, n2), wetl.mul(0.8)), n2.mul(0.5).add(1.2), reed).mul(A.z).mul(mix(1, 0.5, forest)).mul(stem.mul(0.55).add(1)).mul(mix(1, 0.85, dt.r.mul(wetl.oneMinus()))).toVar()
      const kin = vnoise(root.div(9.7).add(70)).mul(0.7).add(vnoise(root.div(2.9).add(33)).mul(0.3)).toVar()
      const lodge = smoothstep(0.6, 0.78, vnoise(root.div(4.3).add(120)).mul(0.75).add(vnoise(root.div(1.1).add(7)).mul(0.25))).mul(reed.oneMinus()).toVar()
      const fall = kin.mul(9).add(nz.mul(3))
      const pr = float(0).toVar(), prd = vec2(cos(fall), sin(fall)).mul(lodge.mul(0.75)).toVar()
      hgt.mulAssign(lodge.mul(-0.3).add(1).mul(mix(0.72, 1.28, smoothstep(0.3, 0.7, kin))))
      if (bi < 2) for (let i = 0; i < 12; i++) {
        const e = this.pressN.element(i)
        const v = root.sub(e.xy)
        const k = smoothstep(e.z, e.z.mul(0.45), v.length()).mul(e.w)
        pr.assign(max(pr, k))
        prd.addAssign(normalize(v.add(0.001)).mul(k))
      }
      const td = (bi < 2 ? tex.treadAt(root) : vec4(0)).toVar()
      const down = smoothstep(0.06, 0.6, td.r.add(B.y.sub(0.5).mul(0.16))).mul(0.8).toVar()
      prd.addAssign(td.ba.mul(2).sub(1).mul(down).mul(1.1))
      pr.assign(max(pr, down))
      hgt.mulAssign(pr.mul(-0.72).add(1))
      const cap = U.eye.y.sub(y).sub(0.16).max(0.1)
      hgt.assign(mix(hgt, hgt.min(cap), U.part.mul(smoothstep(30, 14, d.mul(U.lod)))))
      const ray = root.sub(U.eye.xz).length().toVar()
      const lane = smoothstep(B.y.mul(0.09).add(0.035), 0.008, root.sub(U.eye.xz).div(ray.max(0.01)).sub(normalize(U.fwd.xz)).length()).mul(U.part).mul(smoothstep(8, 16, ray)).mul(smoothstep(170, 130, ray))
      const low = U.eye.y.add(U.fwd.y.div(U.fwd.xz.length().max(0.1)).mul(ray)).sub(y).sub(0.42).max(0.16)
      hgt.assign(mix(hgt, hgt.min(low), lane))
      hgt.mulAssign(show)
      const t = q.y
      const sp2 = U.wind.length().toVar(), wd = U.wind.div(sp2.max(0.01)).toVar()
      const bendAt = (prev: boolean) => {
        const g = tex.gust(root, prev)
        const ph = prev ? U.phasePrev : U.phase
        const fl = sin(ph.mul(4.6).add(B.y.mul(30)).add(root.x.mul(1.3))).mul(0.25).add(sin(ph.mul(9.1).add(B.z.mul(50))).mul(0.12))
        const w = sp2.mul(0.075).mul(g.mul(1.5).add(0.1)).mul(fl.add(1)).min(1.15)
        const lean = dir.mul(A.w.mul(reed.mul(-0.6).add(1))).add(wd.mul(w)).add(prd.mul(1.6))
        const L = lean.length().max(0.001)
        const th = L.min(1.45).mul(t)
        const n = lean.div(L)
        const hz = float(1).sub(cos(th)).div(L.min(1.45)).mul(hgt), vt = sin(th).div(L.min(1.45)).mul(hgt)
        return { p: vec3(n.x.mul(hz), vt, n.y.mul(hz)), th, n }
      }
      const cur = bendAt(false), pre = bendAt(true)
      const side = vec2(dir.y.negate(), dir.x)
      const w = B.x.mul(mix(mix(0.0016, 0.0043, B.y.mul(B.y).mul(B.y)), 0.006, reed.max(wetl.mul(0.6)))).mul(mix(t.oneMinus().mul(0.85).add(0.15), mix(0.3, smoothstep(0.68, 0.8, t).mul(smoothstep(1.02, 0.86, t)).mul(1.5).add(0.3), T.step(bi, 0.5)), stem)).mul(d.mul(0.012).add(1).min(2.4))
      const sw = vec3(side.x.mul(w), 0, side.y.mul(w))
      const o = vec3(bp.x, y.sub(0.015), bp.y)
      const bn = normalize(vec3(cur.n.x.mul(cos(cur.th).negate()), sin(cur.th).add(0.35), cur.n.y.mul(cos(cur.th).negate())))
      const gn = tex.normalAt(root, 0)
      vN.assign(normalize(mix(bn.add(vec3(side.x, 0, side.y).mul(B.x.sign().mul(0.4))), gn, smoothstep(5, 70, d).mul(0.75).add(0.15))))
      const base = groundTint(root, sp, dt)
      const gr = mix(vec3(0.29, 0.225, 0.092), vec3(0.135, 0.155, 0.038), smoothstep(0.3, 0.75, B.y.mul(0.5).add(sp.g.mul(0.4)).add(nz.mul(0.25)))).toVar()
      gr.assign(mix(gr, mix(vec3(0.25, 0.125, 0.055), vec3(0.17, 0.085, 0.04), B.z), smoothstep(0.58, 0.7, kin).mul(smoothstep(0.75, 0.35, B.y)).mul(0.75)))
      gr.assign(mix(gr, vec3(0.37, 0.31, 0.185), smoothstep(0.42, 0.28, kin).mul(B.z).mul(0.8)))
      gr.assign(mix(gr, vec3(0.33, 0.25, 0.125), stem))
      gr.assign(mix(gr, mix(vec3(0.24, 0.19, 0.075), vec3(0.13, 0.14, 0.04), B.y), wetl.mul(0.8)))
      gr.assign(mix(gr, mix(vec3(0.3, 0.225, 0.11), vec3(0.17, 0.165, 0.055), smoothstep(0.35, 0.75, B.z.mul(0.5).add(nz.mul(0.5)))), reed.mul(0.8)))
      gr.assign(mix(gr, vec3(0.12, 0.075, 0.045), reed.mul(stem).mul(smoothstep(0.62, 0.74, t))))
      gr.assign(mix(gr, base.mul(1.75), smoothstep(20, 110, d).mul(0.65).add(0.15)))
      gr.assign(mix(gr, vec3(0.085, 0.008, 0.005), smoothstep(0.12, 0.55, td.g.sub(B.z.mul(0.6))).mul(smoothstep(0.1, 0.35, t)).mul(0.92)))
      vC.assign(gr.mul(B.z.mul(0.4).add(0.8)).mul(mix(0.5, 1.12, t.pow(0.7))))
      vT.assign(t)
      vAo.assign(mix(0.32, 1, smoothstep(0, 0.7, t)).mul(tex.canopyAO(vec3(root.x, 0, root.y), 0)))
      const mk = select(show.greaterThan(0.02), 1, 0)
      positionPrevious.assign(o.add(pre.p.add(sw).mul(mk)))
      return o.add(cur.p.add(sw).mul(mk))
    })()
    m.colorNode = vec4(vC.mul(U.wet.mul(-0.28).add(1)), 1)
    m.normalNode = toView(normalize(vN)).mul(select(frontFacing, 1, 1))
    m.aoNode = vAo
    m.trans = vec3(1.05, 1.0, 0.5).mul(0.8)
    m.gloss = 0.05
    return m as THREE.Material
  }
  update(cam: THREE.PerspectiveCamera, eye: THREE.Vector3) {
    this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.pm)
    const lod = Math.min(U.lod.value as number, 6)
    const sph = new THREE.Sphere()
    for (const b of this.bands) {
      let n = 0
      const R = b.r1 * lod, r0 = b.r0 * lod
      const s = b.size
      const a = b.attr.array as Float32Array
      const x0 = Math.floor((eye.x - R) / s), x1 = Math.floor((eye.x + R) / s), z0 = Math.floor((eye.z - R) / s), z1 = Math.floor((eye.z + R) / s)
      for (let z = z0; z <= z1 && n < b.cap; z++)
        for (let x = x0; x <= x1 && n < b.cap; x++) {
          const X = (x + 0.5) * s, Z = (z + 0.5) * s
          const d = Math.hypot(X - eye.x, Z - eye.z)
          if (d - s * 0.71 > R || d + s * 0.71 < r0 * 0.95) continue
          if (Math.abs(X) > HALF - 10 || Math.abs(Z) > HALF - 10) continue
          sph.center.set(X, this.world.heightAt(X, Z) + 0.5, Z)
          sph.radius = s * 0.8 + 1
          if (!this.frustum.intersectsSphere(sph)) continue
          const i = this.world.idx(X, Z) * 4
          if (this.world.d.splat[i + 2]! > 235 && Math.hypot(this.world.heightAt(X + 2, Z) - this.world.heightAt(X - 2, Z), this.world.heightAt(X, Z + 2) - this.world.heightAt(X, Z - 2)) > 4) continue
          a[n * 4] = X
          a[n * 4 + 1] = Z
          a[n * 4 + 2] = Math.floor(hash2(x, z, 3) * 4) * (Math.PI / 2)
          a[n * 4 + 3] = 0
          n++
        }
      b.geo.instanceCount = n
      b.attr.needsUpdate = true
    }
  }
}
