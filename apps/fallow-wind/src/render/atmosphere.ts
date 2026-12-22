import * as THREE from 'three/webgpu'
import { CSMShadowNode } from 'three/examples/jsm/csm/CSMShadowNode.js'
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js'
import { traa } from 'three/examples/jsm/tsl/display/TRAANode.js'
import { ao } from 'three/examples/jsm/tsl/display/GTAONode.js'
import type { Env } from '../core/env.ts'
import { Rng, clamp, smooth } from '../core/math.ts'
import { Atmosphere, SKY_H, SKY_W } from '../core/sunlight.ts'
import type { World } from '../world/world.ts'
import { FAR_CELL, FAR_HALF, FAR_RES } from '../world/worldgen.ts'
import { U, type WorldTextures } from './shared.ts'
import { T, type N } from './tsl.ts'

const { Fn, float, vec2, vec3, vec4, uniform, texture, texture3D, positionWorld, mix, smoothstep, exp, max, min, dot, Loop, If, uv, screenUV, pass, mrt, output, velocity, interleavedGradientNoise, screenCoordinate, agxToneMapping, fract, sin, length, normalize } = T

const noise3 = (seed: number) => {
  const S = 48
  const r = new Rng(seed)
  const pts = (n: number) => Array.from({ length: n * n * n }, () => [r.next(), r.next(), r.next()] as const)
  const w4 = pts(4), w8 = pts(8), w16 = pts(16)
  const worley = (x: number, y: number, z: number, n: number, p: (readonly [number, number, number])[]) => {
    const X = x * n, Y = y * n, Z = z * n
    const xi = X | 0, yi = Y | 0, zi = Z | 0
    let d = 9
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const q = p[((zi + k + n) % n) * n * n + ((yi + j + n) % n) * n + ((xi + i + n) % n)]!
      const a = xi + i + q[0] - X, b = yi + j + q[1] - Y, c = zi + k + q[2] - Z
      d = Math.min(d, a * a + b * b + c * c)
    }
    return 1 - Math.min(1, Math.sqrt(d))
  }
  const o = new Uint8Array(S * S * S * 2)
  for (let z = 0; z < S; z++) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + 0.5) / S, v = (y + 0.5) / S, w = (z + 0.5) / S
    const a = worley(u, v, w, 4, w4), b = worley(u, v, w, 8, w8), c = worley(u, v, w, 16, w16)
    const i = (z * S * S + y * S + x) * 2
    o[i] = clamp(a * 0.62 + b * 0.27 + c * 0.11) * 255
    o[i + 1] = clamp(b * 0.6 + c * 0.4) * 255
  }
  const t = new THREE.Data3DTexture(o, S, S, S)
  t.format = THREE.RGFormat
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.needsUpdate = true
  return t
}

export interface Quality {
  shadow: number
  shadowFar: number
  ao: boolean
  mist: number
  scale: number
  grass: number
  trees: number
}
export const QUALITY: Record<'low' | 'medium' | 'high' | 'ultra', Quality> = {
  low: { shadow: 1024, shadowFar: 90, ao: false, mist: 6, scale: 0.7, grass: 0.45, trees: 0.6 },
  medium: { shadow: 1536, shadowFar: 130, ao: false, mist: 8, scale: 0.85, grass: 0.75, trees: 0.8 },
  high: { shadow: 2048, shadowFar: 170, ao: true, mist: 10, scale: 1, grass: 1, trees: 1 },
  ultra: { shadow: 3072, shadowFar: 230, ao: true, mist: 16, scale: 1, grass: 1.35, trees: 1.35 },
}
export type QualityName = keyof typeof QUALITY

export class Sky {
  atmo = new Atmosphere()
  env: Env
  world: World
  tex: WorldTextures
  sun = new THREE.DirectionalLight(0xffffff, 1)
  hemi = new THREE.HemisphereLight(0xffffff, 0x404040, 1)
  csm: InstanceType<typeof CSMShadowNode>
  skyTex: THREE.DataTexture
  skyBuf = new Uint16Array(SKY_W * SKY_H * 4)
  cloudRT: THREE.RenderTarget
  cloudQuad: THREE.QuadMesh
  dome: THREE.Mesh
  strip = 0
  sunRow = 0
  heights: Float32Array
  pipeline!: THREE.RenderPipeline
  scenePass!: N
  traaNode!: N
  uCloud = uniform(0.2)
  uExposure = uniform(1)
  uVis = uniform(1 / 4000)
  uMist = uniform(0)
  uGlow = uniform(new THREE.Color())
  uSunRaw = uniform(new THREE.Color())
  uMoonDir = uniform(new THREE.Vector3(0, -1, 0))
  uSunTrue = uniform(new THREE.Vector3(0, 1, 0))
  uNight = uniform(0)
  uCloudAdv = uniform(new THREE.Vector2())
  uScope = uniform(0)
  uScopeShift = uniform(new THREE.Vector2())
  uBreath = uniform(0)
  uHurt = uniform(0)
  uBlur = uniform(0)
  uFocus = uniform(0)
  uAspect = uniform(1)
  uFade = uniform(1)
  exposure = 1
  skyColor: N
  quality: Quality
  constructor(env: Env, world: World, tex: WorldTextures, quality: Quality) {
    this.env = env
    this.world = world
    this.tex = tex
    this.quality = quality
    this.skyTex = new THREE.DataTexture(this.skyBuf, SKY_W, SKY_H, THREE.RGBAFormat, THREE.HalfFloatType)
    this.skyTex.wrapS = THREE.RepeatWrapping
    this.skyTex.magFilter = this.skyTex.minFilter = THREE.LinearFilter
    this.heights = new Float32Array(512 * 512)
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) this.heights[y * 512 + x] = world.d.far[(y + 256) * FAR_RES + x + 256]!

    const s = texture(this.skyTex)
    this.skyColor = Fn(([d]: N[]) => {
      const el = d.y.clamp(0, 1).asin().div(Math.PI / 2).sqrt()
      const az = T.atan(d.x, d.z.negate()).div(Math.PI * 2)
      const u = vec2(az.add(0.5 / SKY_W), el.mul((SKY_H - 1) / SKY_H).add(0.5 / SKY_H))
      return s.sample(u).level(0).rgb
    })

    const sun = this.sun
    sun.castShadow = true
    sun.shadow.mapSize.set(quality.shadow, quality.shadow)
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.035
    sun.shadow.radius = 1.6
    sun.shadow.camera.near = 1
    sun.shadow.camera.far = 700
    sun.shadow.camera.layers.enable(1)
    this.csm = new CSMShadowNode(sun, { cascades: 3, maxFar: quality.shadowFar, mode: 'custom', lightMargin: 220, customSplitsCallback: (_n: number, _near: number, far: number, t: number[]) => t.push(14 / far, 52 / far, 1) } as never)
    this.csm.fade = true
    ;(sun.shadow as N).shadowNode = this.csm
    const cl = uniform(sun.color)
    const farShade = Fn(() => {
      const p = positionWorld
      const cs = this.cloudShadow(p.xz)
      const dist = p.xz.sub(U.eye.xz).length()
      const c = tex.splatAt(p.xz.add(U.sunDir.xz.div(U.sunDir.y.max(0.25)).mul(6)), 1).r
      const far = smoothstep(quality.shadowFar * 0.75, quality.shadowFar, dist)
      const low = smoothstep(9, 2, p.y.sub(tex.farH(p.xz)))
      return tex.sunVis(p).mul(cs).mul(float(1).sub(c.mul(0.8).mul(far).mul(low)))
    })
    ;(sun as N).colorNode = cl.mul(farShade())
    this.hemi.position.set(0, 1, 0)

    const n3 = noise3(world.seed + 5)
    const vol = texture3D(n3)
    const density = (p: N, cheap = false) => {
      const h = p.y.sub(1300).div(1500).clamp(0, 1)
      const q = p.add(vec3(this.uCloudAdv.x, 0, this.uCloudAdv.y)).toVar()
      const b = vol.sample(q.mul(vec3(1 / 17000, 1 / 8200, 1 / 17000))).level(0).r
      const b2 = vol.sample(q.mul(vec3(1 / 6400, 1 / 4200, 1 / 6400)).add(0.37)).level(0).r
      const cov = mix(0.8, 0.35, this.uCloud)
      const prof = smoothstep(0, 0.12, h).mul(smoothstep(1, mix(0.35, 0.75, this.uCloud), h))
      let d = b.mul(0.62).add(b2.mul(0.38)).sub(cov.sub(0.09)).mul(4.2).mul(prof)
      if (!cheap) d = d.sub(vol.sample(q.mul(1 / 1500)).level(0).g.oneMinus().mul(0.62).add(vol.sample(q.mul(1 / 480)).level(0).g.oneMinus().mul(0.38)).mul(0.5).mul(float(1.15).sub(h)))
      return d.clamp(0, 1)
    }
    const cloudNode = Fn(() => {
      const c = uv().mul(2).sub(1)
      const r2 = dot(c, c)
      const dir = vec3(c.x.mul(2), float(1).sub(r2), c.y.mul(2)).div(r2.add(1)).toVar()
      const mu = max(dir.y, 0.012)
      const R = 60000
      const dist = (alt: number) => {
        const b = mu.mul(R)
        return b.negate().add(b.mul(b).add(2 * R * alt + alt * alt).sqrt())
      }
      const t0 = dist(1300).toVar(), t1 = min(dist(2800), t0.add(5200)).toVar()
      const N1 = 28
      const st = t1.sub(t0).div(N1).toVar()
      const jit = fract(sin(dot(uv(), vec2(127.1, 311.7))).mul(43758.5))
      const trans = float(1).toVar(), col = vec3(0).toVar(), wd = float(0).toVar(), ws = float(0).toVar()
      const L = U.sunDir
      const cos = dot(dir, L)
      const hg = (g: number) => float((1 - g * g) / (4 * Math.PI)).div(float(1 + g * g).sub(cos.mul(2 * g)).pow(1.5))
      const ph = hg(0.72).mul(0.55).add(hg(-0.15).mul(0.6)).toVar()
      Loop(N1, ({ i }: N) => {
        If(trans.lessThan(0.02), () => { T.Break() })
        const t = t0.add(st.mul(float(i).add(jit.mul(0.6).add(0.2))))
        const x = dir.x.mul(t), z = dir.z.mul(t)
        const p = vec3(x, dir.y.mul(t).add(x.mul(x).add(z.mul(z)).div(2 * R)), z).toVar()
        const d = density(p).toVar()
        If(d.greaterThan(0.01), () => {
          const od = float(0).toVar()
          for (const k of [70, 200, 460, 950]) od.addAssign(density(p.add(L.mul(k)), true).mul(k * 0.62))
          const be = exp(od.mul(-0.011)).add(exp(od.mul(-0.0022)).mul(0.28))
          const pw = float(1).sub(exp(d.mul(-6))).mul(0.6).add(0.4)
          const h = p.y.sub(1300).div(1500).clamp(0, 1)
          const lit = U.sunColor.mul(be).mul(pw).mul(ph).mul(3.1).add(U.ambient.mul(mix(0.16, 0.34, h)))
          const a = float(1).sub(exp(d.mul(st).mul(-0.0105)))
          col.addAssign(lit.mul(a).mul(trans))
          wd.addAssign(t.mul(a).mul(trans))
          ws.addAssign(a.mul(trans))
          trans.mulAssign(a.oneMinus())
        })
      })
      const D = wd.div(ws.max(0.001))
      const haze = float(1).sub(exp(D.mul(-1 / 15000))).mul(0.92)
      const hz = mix(this.skyColor(dir), U.horizon, smoothstep(0.4, 1, this.uCloud).mul(0.7))
      const lump = vol.sample(vec3(dir.x, 0, dir.z).div(mu.add(0.08)).mul(0.24).add(vec3(this.uCloudAdv.x, 0, this.uCloudAdv.y).div(6000))).level(0).r.mul(0.65).add(vol.sample(vec3(dir.x, 0.3, dir.z).div(mu.add(0.08)).mul(0.71).add(vec3(this.uCloudAdv.x, 0, this.uCloudAdv.y).div(2100))).level(0).r.mul(0.35))
      const low = mix(1, smoothstep(0.25, 0.75, lump).mul(0.62).add(0.62), smoothstep(0.6, 1, this.uCloud).mul(smoothstep(0.01, 0.14, dir.y)))
      const cu = dir.xz.div(mu.add(0.12)).add(this.uCloudAdv.div(26000)).toVar()
      const warp = vol.sample(vec3(cu.x.mul(0.13), 0.1, cu.y.mul(0.13))).level(0).r.sub(0.5).mul(0.6).toVar()
      const cs = vol.sample(vec3(cu.x.mul(0.05).add(warp.mul(0.3)), 0.7, cu.y.mul(0.24).add(warp))).level(0).r.mul(0.62).add(vol.sample(vec3(cu.x.mul(0.16).add(warp), 0.2, cu.y.mul(0.9).add(warp))).level(0).r.mul(0.38))
      const ci = smoothstep(0.46, 0.8, cs).mul(smoothstep(0.02, 0.2, dir.y)).mul(smoothstep(0.85, 0.5, this.uCloud)).mul(0.3).mul(trans).toVar()
      return vec4(mix(col, hz.mul(ws.min(1)), haze).mul(low).add(U.sunColor.mul(ph).mul(1.5).add(U.ambient.mul(0.3)).mul(ci)), trans.mul(ci.oneMinus()))
    })
    this.cloudRT = new THREE.RenderTarget(1024, 1024, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false })
    const cm = new THREE.NodeMaterial() as N
    cm.fragmentNode = cloudNode()
    this.cloudQuad = new THREE.QuadMesh(cm)

    const sm = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false }) as N
    sm.colorNode = this.background(normalize(T.varying(T.positionGeometry)))
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(100, 24, 16), sm)
    this.dome.frustumCulled = false
    this.dome.renderOrder = 10
    sm.vertexNode = Fn(() => {
      const c = T.cameraProjectionMatrix.mul(T.cameraViewMatrix.mul(vec4(T.positionLocal.add(T.cameraPosition), 1)))
      return vec4(c.xy, c.w.mul(0.9999999), c.w)
    })()
  }
  cloudShadow(p: N) {
    const q = p.add(this.uCloudAdv).div(620)
    const n = T.sin(q.x.add(T.sin(q.y.mul(1.7)))).mul(T.sin(q.y.mul(1.3).sub(T.sin(q.x.mul(0.8)))))
    const band = smoothstep(0.25, 0.5, this.uCloud).mul(smoothstep(0.95, 0.7, this.uCloud))
    return float(1).sub(smoothstep(-0.1, 0.55, n).mul(band).mul(0.75))
  }
  clouds(d: N) {
    const y = max(d.y, 0.0)
    const c = vec2(d.x, d.z).div(y.add(1)).mul(0.5).add(0.5)
    return texture(this.cloudRT.texture, c).level(0)
  }
  background = Fn(([dir]: N[]) => {
    const d = dir.toVar()
    const c = this.skyColor(d).toVar()
    const up = max(d.y, 0)
    If(this.uNight.greaterThan(0.01), () => {
      const q = d.mul(190).toVar()
      const cell = q.floor()
      const h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))).mul(43758.5453)).toVar()
      const o = fract(q).sub(vec3(fract(h.mul(17.3)), fract(h.mul(71.7)), fract(h.mul(131.1))).mul(0.5).add(0.25))
      const s = smoothstep(0.17, 0, length(o)).mul(smoothstep(0.985, 1, h)).mul(this.uNight).mul(smoothstep(0, 0.25, up))
      c.addAssign(mix(vec3(1, 0.86, 0.7), vec3(0.75, 0.86, 1), fract(h.mul(91))).mul(s).mul(0.05))
      const md = dot(d, this.uMoonDir)
      const disc = smoothstep(0.999955, 0.999972, md)
      c.addAssign(vec3(0.9, 0.95, 1).mul(disc.mul(0.55).add(md.max(0).pow(900).mul(0.012)).add(md.max(0).pow(60).mul(0.002))).mul(this.uNight))
    })
    const sd = dot(d, this.uSunTrue)
    const disc = smoothstep(0.99996, 0.999985, sd)
    c.addAssign(this.uSunRaw.mul(disc.mul(28).add(sd.max(0).pow(1400).mul(0.45)).add(sd.max(0).pow(90).mul(0.02))).mul(smoothstep(1, 0.5, this.uCloud)))
    const cl = this.clouds(d)
    const oc = smoothstep(0.55, 1, this.uCloud)
    const veil = U.ambient.div(Math.PI).mul(mix(1.3, 1.05, up))
    const r = mix(c, veil, oc.mul(0.75)).mul(cl.a).add(cl.rgb)
    const below = smoothstep(0.0, -0.05, d.y)
    return mix(r, U.horizon, below)
  })

  fogged(col: N, depth: N, viewDir: N, camPos: N, jitter: N) {
    const tex = this.tex
    return Fn(() => {
      const d = depth.toVar(), dir = viewDir.toVar(), c = col.toVar()
      const isSky = d.greaterThan(15000)
      const dd = min(d, 9000).toVar()
      const y0 = camPos.y, dy = dir.y.mul(dd)
      const fall = 1 / 620
      const kf = dy.mul(fall).toVar()
      const hf = exp(y0.mul(-fall)).mul(T.select(kf.abs().lessThan(0.02), float(1).sub(kf.mul(0.5)), float(1).sub(exp(kf.negate())).div(kf)))
      const od = dd.mul(this.uVis).mul(hf.clamp(0, 3)).mul(3.0).toVar()
      const ext = exp(mix(vec3(0.72, 0.94, 1.42), vec3(1.02), smoothstep(1 / 3000, 1 / 900, this.uVis)).mul(od).negate())
      const flat = normalize(vec3(dir.x, max(dir.y, 0).mul(0.6).add(0.035), dir.z))
      const cos = dot(dir, U.sunDir).max(0)
      const glow = this.uGlow.mul(cos.pow(5).mul(1.1).add(cos.pow(48).mul(3.2)))
      const oc = smoothstep(0.35, 1, this.uCloud)
      const sk = mix(this.skyColor(flat), U.horizon, oc).toVar()
      const ins = sk.mul(0.92).add(glow.mul(0.55))
      If(isSky, () => {
        const v = exp(od.negate())
        c.assign(mix(ins, c, mix(1, v, smoothstep(1 / 1500, 1 / 250, this.uVis)).mul(smoothstep(-0.012, 0.075, dir.y))))
      }).Else(() => {
        c.assign(c.mul(ext).add(ins.mul(ext.oneMinus())))
      })
      If(this.uMist.greaterThan(0.004), () => {
        const steps = this.quality.mist
        const far = min(d, 1500).toVar()
        const tr = float(1).toVar(), acc = vec3(0).toVar(), prev = float(0).toVar()
        const base = texture(tex.basin)
        Loop(steps, ({ i }: N) => {
          const u = float(i).add(jitter).div(steps)
          const t = far.mul(u.mul(u)).toVar()
          const p = camPos.add(dir.mul(t)).toVar()
          const g = base.sample(p.xz.add(FAR_HALF).div(FAR_HALF * 2)).level(0).r
          const w = p.xz.sub(U.adv.mul(0.8))
          const n = tex.gust(p.xz.mul(0.42).add(p.y.mul(1.3))).mul(0.65).add(T.sin(w.x.div(23).add(T.sin(w.y.div(17)).mul(1.6))).mul(T.sin(w.y.div(29))).mul(0.3)).add(0.42)
          const dens = exp(p.y.sub(g).max(0).div(-11)).mul(n.max(0.08)).mul(this.uMist)
          const ds = t.sub(prev)
          prev.assign(t)
          const a = float(1).sub(exp(dens.mul(ds).mul(-0.021)))
          const q = p.xz.add(U.sunDir.xz.div(U.sunDir.y.max(0.16)).mul(10))
          const cv = tex.splatAt(q, 0).r
          const lit = smoothstep(0.75, 0.15, cv).mul(tex.sunVis(p))
          const s = sk.mul(0.75).add(U.ambient.mul(0.09)).add(this.uGlow.mul(lit).mul(cos.pow(4).mul(2.6).add(0.62)))
          acc.addAssign(s.mul(a).mul(tr))
          tr.mulAssign(a.oneMinus())
        })
        c.assign(c.mul(tr).add(acc))
      })
      return vec4(c, 1)
    })()
  }

  attach(scene: THREE.Scene) {
    scene.add(this.sun, this.sun.target, this.hemi, this.dome)
  }

  setupPipeline(r: THREE.WebGPURenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, overlay: { scene: THREE.Scene; cam: THREE.PerspectiveCamera }) {
    r.toneMapping = THREE.NoToneMapping
    r.shadowMap.enabled = true
    r.shadowMap.type = THREE.PCFShadowMap
    const sp = pass(scene, cam, { samples: 0 })
    this.scenePass = sp
    sp.setMRT(mrt({ output, velocity }))
    const color = sp.getTextureNode('output'), depth = sp.getTextureNode('depth'), vel = sp.getTextureNode('velocity')
    const camPos = uniform(cam.position)
    const invP = uniform(cam.projectionMatrixInverse), world = uniform(cam.matrixWorld)
    const viewZ = sp.getViewZNode()
    const comp = Fn(() => {
      const u = uv()
      const c = invP.mul(vec4(u.x.mul(2).sub(1), u.y.oneMinus().mul(2).sub(1), 1, 1))
      const v = c.xyz.div(c.w)
      const vd = v.div(v.z.negate())
      const wd = world.mul(vec4(vd, 0)).xyz
      const l = wd.length()
      const dist = viewZ.negate().mul(l)
      let col = color.rgb
      if (this.quality.ao) {
        const a = ao(depth, null as N, cam) as N
        a.resolutionScale = 0.5
        a.radius.value = 0.7
        a.scale.value = 1.25
        a.samples.value = 8
        const k = mix(1, a.getTextureNode().r, smoothstep(70, 30, dist))
        col = col.mul(k.mul(0.75).add(0.25))
      }
      const jit = fract(interleavedGradientNoise(screenCoordinate.xy).add(U.frame.mul(0.61803)))
      return this.fogged(col, dist, wd.div(l), camPos, jit)
    })()
    const aa = traa(comp, depth, vel, cam) as N
    this.traaNode = aa
    const at = aa.getTextureNode ? aa.getTextureNode() : aa
    const bl = bloom(at, 0.2, 0.6, 0) as N
    bl.threshold.value = 0
    const op = pass(overlay.scene, overlay.cam, { samples: 4 })
    const final = Fn(() => {
      const u = screenUV.toVar()
      const q = u.sub(0.5).mul(vec2(this.uAspect, 1)).toVar()
      const r = length(q)
      const base = at.sample(u).rgb.toVar()
      If(this.uBlur.greaterThan(0.001), () => {
        const s = vec3(0).toVar()
        for (let k = 0; k < 12; k++) {
          const a = k * 2.4, d = Math.sqrt((k + 0.5) / 12)
          s.addAssign(at.sample(u.add(vec2(Math.cos(a) * d, Math.sin(a) * d * 1.6).mul(0.012).mul(this.uBlur))).rgb)
        }
        base.assign(s.div(12))
      })
      const px = vec2(1).div(T.screenSize)
      const n = at.sample(u.add(vec2(px.x, 0))).rgb.add(at.sample(u.sub(vec2(px.x, 0))).rgb).add(at.sample(u.add(vec2(0, px.y))).rgb).add(at.sample(u.sub(vec2(0, px.y))).rgb).mul(0.25)
      const sh = base.sub(n)
      const lim = base.mul(0.35).add(0.002)
      base.addAssign(T.clamp(sh.mul(0.55), lim.negate(), lim).mul(this.uBlur.oneMinus().max(0)))
      const c = base.add(bl.rgb.mul(0.55).sub(base.mul(0.045)).max(0)).toVar()
      const o = op.getTextureNode()
      c.assign(mix(c, o.rgb.div(max(o.a, 0.001)), o.a))
      const e = c.mul(this.uExposure).toVar()
      const lum = dot(e, vec3(0.2126, 0.7152, 0.0722))
      e.assign(mix(vec3(lum), e, mix(1.12, 0.9, this.uNight)))
      e.mulAssign(smoothstep(0.07, 0, lum).mul(this.uNight.oneMinus()).mul(0.9).add(1))
      e.assign(mix(e, vec3(0.84, 0.98, 1.14).mul(dot(e, vec3(0.04, 0.56, 0.42))), this.uNight.mul(0.84).mul(smoothstep(1.6, 0.35, lum))).mul(mix(1, 0.6, this.uNight)))
      const t = agxToneMapping(e, float(1)).toVar()
      const g = t.clamp(0, 1).pow(1 / 2.2)
      const ct = mix(g, g.mul(g).mul(float(3).sub(g.mul(2))), 0.75)
      const l2 = dot(ct, vec3(0.2126, 0.7152, 0.0722))
      const out = mix(vec3(l2), ct, mix(0.62, 1.2, smoothstep(0.015, 0.2, l2))).toVar()
      const top = max(out.r, out.g).mul(1.12)
      out.b.assign(mix(out.b, out.b.sub(top).max(0).mul(0.25).add(T.min(out.b, top)), smoothstep(0.42, 0.24, l2).mul(this.uNight.oneMinus())))
      const w = mix(vec3(0.985, 1.0, 1.025), vec3(1.02, 1.0, 0.972), smoothstep(0.1, 0.75, l2))
      out.mulAssign(w)
      const vig = smoothstep(1.25, 0.35, r)
      out.mulAssign(mix(0.78, 1, vig))
      out.mulAssign(mix(1, smoothstep(0.95, 0.25, r).mul(0.8).add(0.2), this.uFocus))
      const gr = fract(sin(dot(screenCoordinate.xy.add(U.frame.mod(61).mul(7.13)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5)
      out.addAssign(gr.mul(mix(0.014, 0.045, this.uNight)).mul(float(1).sub(l2)))
      If(this.uScope.greaterThan(0.5), () => {
        const ps = q.sub(this.uScopeShift).toVar()
        const rr = length(q), rs = length(ps)
        const two = this.uScope.greaterThan(1.5)
        const a = min(length(q.sub(vec2(-0.27, 0))), length(q.add(vec2(-0.27, 0))))
        const m = T.select(two, smoothstep(0.5, 0.47, a), smoothstep(0.462, 0.452, rr).mul(smoothstep(0.5, 0.36, rs)))
        const lw = px.y.mul(0.8)
        const line = T.select(two, 0, max(smoothstep(lw.mul(1.6), lw.mul(0.6), q.x.abs()).mul(T.step(0.004, q.y.abs())), smoothstep(lw.mul(1.6), lw.mul(0.6), q.y.abs()).mul(T.step(0.004, q.x.abs()))))
        const thick = T.select(two, 0, max(T.step(q.x.abs(), 0.0022).mul(T.step(0.2, q.y.abs())), T.step(q.y.abs(), 0.0022).mul(T.step(0.2, q.x.abs()))))
        const dots = T.select(two, 0, max(smoothstep(0.0024, 0.0014, length(vec2(q.x, fract(q.y.mul(24)).sub(0.5).div(24)))).mul(T.step(q.y.abs(), 0.19)), 0))
        out.mulAssign(float(1).sub(max(max(line.mul(0.85), thick), dots.mul(0.9))))
        out.mulAssign(m)
        const rim = T.select(two, 0, smoothstep(0.004, 0, rr.sub(0.4585).abs()))
        out.addAssign(rim.mul(0.018))
      })
      return vec4(out.mul(this.uFade), 1)
    })()
    this.pipeline = new THREE.RenderPipeline(r, final)
    this.pipeline.outputColorTransform = false
  }
  renderClouds(r: THREE.WebGPURenderer, strips: number) {
    const S = this.cloudRT.width, k = 16, h = S / k
    r.setRenderTarget(this.cloudRT)
    const ac = r.autoClear
    r.autoClear = false
    if (strips >= k) this.cloudQuad.render(r)
    else {
      this.cloudRT.scissorTest = true
      this.cloudRT.scissor.set(0, this.strip * h, S, h * strips)
      this.cloudQuad.render(r)
      this.cloudRT.scissorTest = false
      this.strip = (this.strip + strips) % k
    }
    r.autoClear = ac
    r.setRenderTarget(null)
  }
  sunRows(n: number) {
    const L = this.atmo.light, H = this.heights, o = this.tex.sunData
    const hl = Math.hypot(L.x, L.z) || 1e-4
    const sx = L.x / hl, sz = L.z / hl, sl = (L.y / hl) * FAR_CELL
    for (let q = 0; q < n; q++) {
      const y = this.sunRow
      this.sunRow = (this.sunRow + 1) % 512
      for (let x = 0; x < 512; x++) {
        let need = -60, X = x, Z = y, st = 1, dist = 0
        for (let k = 0; k < 46; k++) {
          X += sx * st
          Z += sz * st
          dist += st
          st *= 1.045
          if (X < 0 || Z < 0 || X > 510 || Z > 510) break
          const xi = X | 0, zi = Z | 0, u = X - xi, v = Z - zi, i = zi * 512 + xi
          const h = (H[i]! * (1 - u) + H[i + 1]! * u) * (1 - v) + (H[i + 512]! * (1 - u) + H[i + 513]! * u) * v
          const e = h - dist * sl
          if (e > need) need = e
          if (420 - dist * sl < need) break
        }
        o[(y * 512 + x) * 4] = clamp((need / 255 + 0.25) / 2) * 255
      }
    }
    this.tex.sunmap.needsUpdate = true
  }
  update(dt: number, eye: THREE.Vector3, full = false) {
    const e = this.env, a = this.atmo
    const canopy = this.world.canopy(eye.x, eye.z)
    a.update(e.time, e.day, e.weather.cloud, e.weather.fog, canopy, full ? SKY_H : 1)
    for (let i = 0; i < SKY_W * SKY_H * 4; i++) this.skyBuf[i] = THREE.DataUtils.toHalfFloat(a.sky[i]!)
    this.skyTex.needsUpdate = true
    this.sunRows(full ? 512 : 8)
    const L = a.light
    U.sunDir.value.set(L.x, L.y, L.z)
    this.sun.position.set(L.x * 100, L.y * 100, L.z * 100).add(eye)
    this.sun.target.position.copy(eye)
    this.sun.color.setRGB(...a.lightColor)
    U.sunColor.value.setRGB(...a.lightColor)
    U.ambient.value.setRGB(...a.ambient)
    U.horizon.value.setRGB(...a.horizon)
    this.uGlow.value.setRGB(...a.glow)
    this.uSunRaw.value.setRGB(...a.sunRaw)
    this.uSunTrue.value.set(a.sun.x, a.sun.y, a.sun.z)
    this.uMoonDir.value.set(a.moon.x, a.moon.y, a.moon.z)
    this.uNight.value = a.night
    this.uCloud.value = e.weather.cloud
    this.hemi.color.setRGB(...a.ambient)
    const g = Math.max(0.08, L.y)
    const b = (k: number) => (a.lightColor[k]! * g * 0.8 + a.ambient[k]!) * [0.24, 0.215, 0.13][k]!
    this.hemi.groundColor.setRGB(b(0), b(1), b(2))
    U.bounce.value.setRGB(b(0), b(1), b(2))
    this.uVis.value = 1 / e.visibility()
    this.uMist.value = clamp(e.mist() * (0.75 + 0.25 * smooth(4, 1, e.wind.speed)) + e.weather.fog * 0.9 + e.weather.rain * 0.1)
    this.uCloudAdv.value.set(-e.adv.x * 2.2, -e.adv.z * 2.2)
    this.exposure = full ? a.exposure : this.exposure + (a.exposure - this.exposure) * (1 - Math.exp(-dt * 0.9))
    this.uExposure.value = this.exposure
    U.wind.value.set(e.wind.x, e.wind.z)
    U.advPrev.value.copy(U.adv.value)
    U.adv.value.set(e.adv.x, e.adv.z)
    U.phasePrev.value = U.phase.value
    U.phase.value += dt * (0.8 + 0.35 * e.wind.speed)
    U.wet.value = e.wet
    U.rain.value = e.weather.rain
    U.time.value = e.clock
    U.frame.value = (U.frame.value + 1) % 1024
  }
}
