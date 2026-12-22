import * as THREE from 'three/webgpu'
import type { World } from '../world/world.ts'
import { DRY, HALF, MCELL, MRES } from '../world/worldgen.ts'
import type { Sky } from './atmosphere.ts'
import { U, type WorldTextures } from './shared.ts'
import { vnoise } from './terrain.ts'
import { T, type N } from './tsl.ts'

const { Fn, float, vec2, vec3, vec4, positionWorld, mix, smoothstep, texture, max, normalize, cameraPosition, screenUV, positionPrevious, positionLocal, viewportSharedTexture, viewportDepthTexture, cameraNear, cameraFar, cameraViewMatrix, cameraProjectionMatrix, Loop, If, dot, reflect, exp, fract, sin, floor, length, interleavedGradientNoise, screenCoordinate } = T

export class Water {
  group = new THREE.Group()
  constructor(world: World, tex: WorldTextures, sky: Sky) {
    const w = world.d.water, M = MRES
    const H = (i: number) => world.d.height[((i / M) | 0) * 2 * 2049 + (i % M) * 2]!
    const mat = this.material(tex, sky)
    const B = 64
    const level = (i: number) => {
      if (w[i]! > DRY) return w[i]!
      let m = DRY
      const x = i % M, y = (i / M) | 0
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const X = x + a, Y = y + b
        if (X >= 0 && Y >= 0 && X < M && Y < M) m = Math.max(m, w[Y * M + X]!)
      }
      return m
    }
    for (let by = 0; by < M - 1; by += B)
      for (let bx = 0; bx < M - 1; bx += B) {
        const pos: number[] = [], idx: number[] = []
        const id = new Map<number, number>()
        const v = (i: number) => {
          let k = id.get(i)
          if (k === undefined) {
            k = pos.length / 3
            id.set(i, k)
            pos.push((i % M) * MCELL - HALF, level(i), ((i / M) | 0) * MCELL - HALF)
          }
          return k
        }
        for (let y = by; y < Math.min(M - 1, by + B); y++)
          for (let x = bx; x < Math.min(M - 1, bx + B); x++) {
            const i = y * M + x
            const q = [i, i + 1, i + M, i + M + 1]
            if (!q.some((k) => w[k]! > DRY && w[k]! > H(k) - 0.6)) continue
            if (q.some((k) => level(k) === DRY)) continue
            const [a, b, c, d] = q.map(v) as [number, number, number, number]
            idx.push(a, c, b, b, c, d)
          }
        if (!idx.length) continue
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
        g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
        g.setIndex(idx)
        g.computeBoundingSphere()
        this.add(g, mat)
      }
    const R = 15000, pos: number[] = [], idx: number[] = []
    const rect = (x0: number, z0: number, x1: number, z1: number) => {
      const o = pos.length / 3
      pos.push(x0, 0, z0, x1, 0, z0, x0, 0, z1, x1, 0, z1)
      idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3)
    }
    rect(-R, -R, R, -HALF)
    rect(-R, HALF, R, R)
    rect(-R, -HALF, -HALF, HALF)
    rect(HALF, -HALF, R, HALF)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
    g.setIndex(idx)
    this.add(g, mat)
  }
  private add(g: THREE.BufferGeometry, m: THREE.Material) {
    const me = new THREE.Mesh(g, m)
    me.renderOrder = 20
    me.matrixAutoUpdate = false
    this.group.add(me)
  }
  private material(tex: WorldTextures, sky: Sky) {
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, side: THREE.DoubleSide }) as N
    m.blending = THREE.NoBlending
    m.lights = false
    const depthT = viewportDepthTexture()
    const lin = (d: N) => T.perspectiveDepthToViewZ(d, cameraNear, cameraFar).negate()
    m.positionNode = Fn(() => {
      positionPrevious.assign(positionLocal)
      return positionLocal
    })()
    const rain = Fn(([p]: N[]) => {
      const s = vec2(0).toVar()
      for (const k of [0, 1]) {
        const q = p.mul(2.6 + k * 1.3).add(k * 7.7).toVar()
        const c = floor(q)
        const h = fract(sin(dot(c, vec2(127.1, 311.7))).mul(43758.5)).toVar()
        const t = fract(U.time.mul(1.35).add(h))
        const o = fract(q).sub(vec2(fract(h.mul(17.1)), fract(h.mul(91.7))).mul(0.5).add(0.25))
        const l = length(o).max(0.001)
        const r = t.mul(0.42)
        s.addAssign(o.div(l).mul(sin(l.sub(r).mul(58)).mul(smoothstep(0.1, 0, l.sub(r).abs())).mul(t.oneMinus())))
      }
      return s
    })
    m.colorNode = Fn(() => {
      const p = positionWorld.toVar()
      const V = p.sub(cameraPosition).toVar()
      const dist = V.length().toVar()
      const I = V.div(dist).toVar()
      const inside = smoothstep(HALF, HALF - 6, max(p.x.abs(), p.z.abs()))
      const fl = texture(tex.flow, p.xz.add(HALF).div(MCELL).add(0.5).div(MRES)).level(0).xy.mul(2).sub(1.004).mul(inside).toVar()
      const fs = fl.length().toVar()
      const wv = U.wind.length()
      const wd = U.wind.div(wv.max(0.01))
      const gust = tex.gust(p.xz)
      const near = smoothstep(140, 10, dist)
      const nrm = Fn(([q]: N[]) => {
        const e = 0.06
        const a = vnoise(q), b = vnoise(q.add(vec2(e, 0))), c = vnoise(q.add(vec2(0, e)))
        return vec2(a.sub(b), a.sub(c)).div(e)
      })
      const al = vec2(dot(p.xz, wd), dot(p.xz, vec2(wd.y.negate(), wd.x))).toVar()
      const amp = wv.mul(0.011).mul(gust.mul(1.4).add(0.3)).toVar()
      const n = vec2(0).toVar()
      const loc = vec2(0).toVar()
      loc.addAssign(nrm(al.mul(vec2(0.55, 0.22)).sub(vec2(U.time.mul(0.75), 0))).mul(amp.mul(0.9)).mul(mix(1, 0.08, smoothstep(20, 200, dist))))
      loc.addAssign(nrm(al.mul(vec2(1.7, 0.8)).sub(vec2(U.time.mul(1.4), U.time.mul(0.2)))).mul(amp.mul(0.8)).mul(smoothstep(420, 60, dist)))
      loc.addAssign(nrm(al.mul(vec2(5.1, 3.1)).sub(vec2(U.time.mul(2.6), 0))).mul(amp.mul(0.6)).mul(near))
      n.addAssign(wd.mul(loc.x).add(vec2(wd.y.negate(), wd.x).mul(loc.y)))
      If(fs.greaterThan(0.03), () => {
        const fd = fl.div(fs), pp = vec2(dot(p.xz, fd), dot(p.xz, vec2(fd.y.negate(), fd.x)))
        const q = nrm(pp.mul(vec2(0.8, 1.9)).sub(vec2(U.time.mul(1.15), 0))).mul(0.11).add(nrm(pp.mul(vec2(2.6, 5)).sub(vec2(U.time.mul(2.7), 0))).mul(0.08).mul(near)).mul(fs.mul(1.5).min(1))
        n.addAssign(fd.mul(q.x).add(vec2(fd.y.negate(), fd.x).mul(q.y)))
      })
      n.addAssign(rain(p.xz).mul(U.rain).mul(0.26).mul(smoothstep(48, 6, dist)))
      const Nn = normalize(vec3(n.x, 1, n.y)).toVar()
      const suv = screenUV
      const vz = cameraViewMatrix.mul(vec4(p, 1)).z.negate().toVar()
      const d0 = lin(depthT.sample(suv).r).sub(vz).toVar()
      const off = Nn.xz.mul(vec2(1, -1)).mul(0.05).mul(d0.clamp(0, 1.5)).div(dist.mul(0.12).add(1))
      const ruv = suv.add(off).clamp(0.002, 0.998).toVar()
      const d1 = lin(depthT.sample(ruv).r).sub(vz).toVar()
      If(d1.lessThan(0), () => {
        ruv.assign(suv)
        d1.assign(d0)
      })
      const thick = d1.max(0).mul(dist.div(vz)).toVar()
      const depthY = thick.mul(I.y.abs())
      const refr = viewportSharedTexture(ruv).rgb
      const path = thick.add(depthY.mul(0.6))
      const ab = exp(vec3(0.62, 0.6, 0.98).mul(path).negate())
      const L = U.sunColor.mul(U.sunDir.y.max(0.03)).mul(0.6).add(U.ambient)
      const body = vec3(0.0085, 0.0125, 0.0075).mul(L)
      const under = refr.mul(ab).add(body.mul(ab.oneMinus())).toVar()

      const Rr = reflect(I, Nn).toVar()
      Rr.y.assign(Rr.y.abs().max(0.02).add(smoothstep(40, 400, dist).mul(0.02)))
      const R = normalize(Rr).toVar()
      const refl = sky.skyColor(R).toVar()
      const cl = sky.clouds(R)
      const oc = smoothstep(0.55, 1, sky.uCloud)
      refl.assign(mix(refl, U.ambient.div(Math.PI).mul(1.15), oc.mul(0.75)).mul(cl.a).add(cl.rgb))
      const forestC = U.sunColor.mul(0.006).add(U.ambient.mul(0.022)).mul(vec3(0.75, 0.9, 0.55))
      const hit = float(0).toVar()
      for (const s of [14, 34, 70, 130, 230, 420]) {
        const q = p.add(R.mul(s))
        const top = tex.farH(q.xz).add(tex.splatAt(q.xz, 1).r.mul(20))
        hit.assign(max(hit, smoothstep(-1, 4, top.sub(q.y))))
      }
      refl.assign(mix(refl, mix(forestC, sky.skyColor(vec3(R.x, 0.04, R.z)), smoothstep(60, 900, dist).mul(0.4)), hit))
      const vp = cameraViewMatrix.mul(vec4(p, 1)).xyz.toVar(), vr = cameraViewMatrix.mul(vec4(R, 0)).xyz.toVar()
      const jit = fract(interleavedGradientNoise(screenCoordinate.xy).add(U.frame.mul(0.618)))
      const t = dist.mul(0.02).add(0.25).toVar(), st = dist.mul(0.025).add(0.45).toVar(), prev = float(0).toVar(), found = float(0).toVar(), huv = vec2(0).toVar()
      t.addAssign(st.mul(jit))
      Loop(20, () => {
        const q = vp.add(vr.mul(t)).toVar()
        const c = cameraProjectionMatrix.mul(vec4(q, 1))
        const uvq = vec2(c.x.div(c.w).mul(0.5).add(0.5), c.y.div(c.w).mul(-0.5).add(0.5)).toVar()
        If(q.z.greaterThan(-0.1).or(uvq.x.lessThan(0)).or(uvq.x.greaterThan(1)).or(uvq.y.lessThan(0)).or(uvq.y.greaterThan(1)), () => { T.Break() })
        const sd = lin(depthT.sample(uvq).r)
        const df = q.z.negate().sub(sd)
        If(df.greaterThan(0).and(df.lessThan(st.mul(2.2).add(0.6))), () => {
          huv.assign(uvq)
          found.assign(1)
          T.Break()
        })
        prev.assign(t)
        t.addAssign(st)
        st.mulAssign(1.24)
      })
      If(found.greaterThan(0.5), () => {
        const e = smoothstep(0, 0.08, huv.x).mul(smoothstep(1, 0.92, huv.x)).mul(smoothstep(0, 0.08, huv.y)).mul(smoothstep(1, 0.92, huv.y))
        refl.assign(mix(refl, viewportSharedTexture(huv).rgb, e))
      })
      refl.mulAssign(mix(0.5, 1, smoothstep(0.1, 0.75, depthY)))
      const reed = tex.splatAt(p.xz, 0).a.mul(smoothstep(0.95, 0.35, depthY)).mul(found.mul(0.5).oneMinus()).mul(inside)
      refl.assign(mix(refl, L.mul(vec3(0.016, 0.0155, 0.0075)), reed.mul(0.82)))
      const F = float(0.02).add(float(0.98).mul(dot(I.negate(), Nn).max(0).oneMinus().pow(5))).toVar()
      const Hh = normalize(U.sunDir.sub(I))
      const sp = dot(Nn, Hh).max(0)
      const spec = sp.pow(900).mul(30).add(sp.pow(120).mul(1.1)).mul(F.mul(2).add(0.06)).mul(tex.sunVis(p)).mul(smoothstep(0.9, 0.4, sky.uCloud))
      const c = mix(under, refl, F).add(U.sunColor.mul(spec)).toVar()
      const shoal = smoothstep(0.28, 0.03, depthY).mul(smoothstep(0.15, 0.5, fs)).add(smoothstep(0.45, 0.9, fs).mul(0.35))
      const fo = vnoise(vec2(dot(p.xz, fl.div(fs.max(0.01))).mul(1.1).sub(U.time.mul(2.1)), dot(p.xz, vec2(fl.y.negate(), fl.x).div(fs.max(0.01))).mul(4.4)))
      const foam = smoothstep(0.62, 0.86, fo.mul(0.75).add(shoal.mul(0.42))).mul(shoal).mul(0.75)
      c.assign(mix(c, vec3(0.42).mul(L.div(Math.PI)), foam))
      const soft = smoothstep(0, 0.045, depthY)
      return vec4(mix(viewportSharedTexture(suv).rgb.mul(0.8), c, soft), 1)
    })()
    return m as THREE.Material
  }
}
