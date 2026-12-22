import * as THREE from 'three/webgpu'
import { Rng, clamp } from '../core/math.ts'
import { GT } from '../world/groundtex.ts'
import { MeshBuilder, norm, srgb, type V3 } from './geom.ts'
import { T, type N } from './tsl.ts'

const { mrt, vec4, attribute, normalWorld, positionWorld, frontFacing, select, uniform } = T

export interface Card {
  map: THREE.DataTexture
  normal: THREE.DataTexture
  aspect: number
}

const bakeMaterial = (h0: N, h1: N) => {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }) as N
  m.colorNode = vec4(attribute('color', 'vec3').max(0).pow(1 / 2.2), 1)
  const n = select(frontFacing, normalWorld, normalWorld.negate())
  const up = select(n.y.lessThan(0), n.negate(), n)
  m.mrtNode = mrt({ aux: vec4(up.xzy.mul(0.5).add(0.5), positionWorld.y.sub(h0).div(h1.sub(h0)).clamp(0.02, 1)) })
  return m as THREE.Material
}

export class Baker {
  r: THREE.WebGPURenderer
  h0 = uniform(0)
  h1 = uniform(1)
  mat: THREE.Material
  constructor(r: THREE.WebGPURenderer) {
    this.r = r
    this.mat = bakeMaterial(this.h0, this.h1)
  }
  async shoot(g: THREE.BufferGeometry, w: number, h: number, box: [number, number, number, number], y: [number, number], wrap = 0) {
    const rt = new THREE.RenderTarget(w, h, { count: 2, format: THREE.RGBAFormat, type: THREE.UnsignedByteType, generateMipmaps: false })
    rt.textures[0]!.name = 'output'
    rt.textures[1]!.name = 'aux'
    const scene = new THREE.Scene()
    const list = wrap ? [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [i * wrap, j * wrap])) : [[0, 0]]
    for (const [i, j] of list) {
      const me = new THREE.Mesh(g, this.mat)
      me.position.set(i!, 0, j!)
      me.frustumCulled = false
      scene.add(me)
    }
    const cam = new THREE.OrthographicCamera(box[0], box[1], -box[2], -box[3], 0.01, 50)
    cam.position.set(0, 20, 0)
    cam.up.set(0, 0, -1)
    cam.lookAt(0, 0, 0)
    cam.updateMatrixWorld()
    this.h0.value = y[0]
    this.h1.value = y[1]
    const r = this.r
    const cc = r.getClearColor(new THREE.Color() as never).clone(), ca = r.getClearAlpha()
    r.setClearColor(0x000000, 0)
    r.setRenderTarget(rt)
    r.setMRT(null as never)
    r.render(scene, cam)
    const a = new Uint8Array((await r.readRenderTargetPixelsAsync(rt, 0, 0, w, h, 0)).buffer)
    const b = new Uint8Array((await r.readRenderTargetPixelsAsync(rt, 0, 0, w, h, 1)).buffer)
    r.setRenderTarget(null)
    r.setClearColor(cc, ca)
    rt.dispose()
    g.dispose()
    return { a, b }
  }
  async card(g: THREE.BufferGeometry, w: number, h: number, box: [number, number, number, number], cut = 0.5): Promise<Card> {
    const S = 2
    const { a, b } = await this.shoot(g, w * S, h * S, box, [-1, 1])
    const col = new Float32Array(w * h * 4), nor = new Float32Array(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4
        let n = 0
        for (let j = 0; j < S; j++)
          for (let i = 0; i < S; i++) {
            const q = ((y * S + j) * w * S + x * S + i) * 4
            if (a[q + 3]! < 128) continue
            n++
            for (let c = 0; c < 3; c++) {
              col[o + c]! += Math.pow(a[q + c]! / 255, 2.2)
              nor[o + c]! += b[q + c]! / 255
            }
          }
        if (n)
          for (let c = 0; c < 3; c++) {
            col[o + c]! /= n
            nor[o + c]! /= n
          }
        col[o + 3] = n / (S * S)
        nor[o + 3] = n ? 1 : 0
      }
    const cov = (d: Float32Array, k: number) => {
      let s = 0
      for (let i = 3; i < d.length; i += 4) s += d[i]! * k > cut ? 1 : 0
      return s / (d.length / 4)
    }
    const target = cov(col, 1)
    const fill = (d: Float32Array, W: number, H: number, al: Float32Array) => {
      let has = new Uint8Array(W * H)
      for (let i = 0; i < W * H; i++) has[i] = al[i * 4 + 3]! > 0 ? 1 : 0
      for (let it = 0; it < 14; it++) {
        const nx = has.slice()
        let any = false
        for (let y = 0; y < H; y++)
          for (let x = 0; x < W; x++) {
            const i = y * W + x
            if (has[i]) continue
            let n = 0, r = 0, gg = 0, bb = 0
            for (const [X, Y] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
              if (X < 0 || Y < 0 || X >= W || Y >= H || !has[Y * W + X]) continue
              const q = (Y * W + X) * 4
              r += d[q]!
              gg += d[q + 1]!
              bb += d[q + 2]!
              n++
            }
            if (!n) continue
            d[i * 4] = r / n
            d[i * 4 + 1] = gg / n
            d[i * 4 + 2] = bb / n
            nx[i] = 1
            any = true
          }
        has = nx
        if (!any) break
      }
    }
    fill(nor, w, h, col)
    fill(col, w, h, col)
    const pack = (d: Float32Array, W: number, H: number, k: number, isN: boolean) => {
      const o = new Uint8Array(W * H * 4)
      for (let i = 0; i < W * H; i++) {
        for (let c = 0; c < 3; c++) o[i * 4 + c] = clamp(isN ? d[i * 4 + c]! : Math.pow(d[i * 4 + c]!, 1 / 2.2)) * 255
        o[i * 4 + 3] = clamp(d[i * 4 + 3]! * k) * 255
      }
      return { data: o, width: W, height: H }
    }
    const mc = [pack(col, w, h, 1, false)], mn = [pack(nor, w, h, 1, true)]
    let W = w, H = h, dc = col, dn = nor
    while (W > 1 || H > 1) {
      const W2 = Math.max(1, W >> 1), H2 = Math.max(1, H >> 1)
      const down = (d: Float32Array, al: Float32Array) => {
        const o = new Float32Array(W2 * H2 * 4)
        for (let y = 0; y < H2; y++)
          for (let x = 0; x < W2; x++) {
            let wa = 0
            const q = (y * W2 + x) * 4
            for (let j = 0; j < 2; j++)
              for (let i = 0; i < 2; i++) {
                const p = (Math.min(H - 1, y * 2 + j) * W + Math.min(W - 1, x * 2 + i)) * 4
                const wt = al[p + 3]! + 0.02
                wa += wt
                for (let c = 0; c < 3; c++) o[q + c]! += d[p + c]! * wt
                o[q + 3]! += d[p + 3]! / 4
              }
            for (let c = 0; c < 3; c++) o[q + c]! /= wa
          }
        return o
      }
      const c2 = down(dc, dc)
      dn = down(dn, dc)
      dc = c2
      W = W2
      H = H2
      let lo = 0.5, hi = 6
      for (let i = 0; i < 9; i++) {
        const m = (lo + hi) / 2
        if (cov(dc, m) < target) lo = m
        else hi = m
      }
      mc.push(pack(dc, W, H, W * H < 16 ? 1.5 : 1 + (hi - 1) * 0.25, false))
      mn.push(pack(dn, W, H, 1, true))
    }
    const tex = (m: typeof mc, s: boolean) => {
      const t = new THREE.DataTexture(m[0]!.data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType)
      t.mipmaps = m as never
      t.generateMipmaps = false
      t.magFilter = THREE.LinearFilter
      t.minFilter = THREE.LinearMipmapLinearFilter
      t.anisotropy = 4
      if (s) t.colorSpace = THREE.SRGBColorSpace
      t.needsUpdate = true
      return t
    }
    return { map: tex(mc, true), normal: tex(mn, false), aspect: w / h }
  }
}

const TILE = 2
const scatter = (m: MeshBuilder, r: Rng, n: number, f: (x: number, z: number) => void) => {
  for (let i = 0; i < n; i++) f(r.range(-TILE / 2, TILE / 2), r.range(-TILE / 2, TILE / 2))
  void m
}
const lying = (r: Rng, tilt: number): V3 => {
  const a = r.next() * Math.PI * 2
  return [Math.cos(a), r.range(-tilt, tilt), Math.sin(a)]
}
const LITTER = [srgb(172, 128, 48), srgb(196, 152, 58), srgb(133, 88, 44), srgb(112, 74, 44), srgb(92, 62, 42), srgb(158, 104, 44)]
const jitter = (r: Rng, c: V3, k = 0.25): V3 => {
  const f = r.range(1 - k, 1 + k)
  return [c[0] * f, c[1] * f * r.range(0.94, 1.06), c[2] * f]
}

export const bakeGround = async (b: Baker, base: Float32Array[], seed: number) => {
  const r = new Rng(seed + 31)
  const deco: ((m: MeshBuilder) => void)[] = [
    (m) => {
      scatter(m, r, 30000, (x, z) => m.needle([x, r.range(0.01, 0.045), z], lying(r, 0.12), r.range(0.012, 0.024), 0.0009, jitter(r, r.pick([srgb(140, 92, 52), srgb(112, 70, 42), srgb(168, 118, 70), srgb(94, 84, 46)]))))
      scatter(m, r, 260, (x, z) => {
        const d = lying(r, 0.05), L = r.range(0.05, 0.24)
        const p: V3[] = [0, 0.33, 0.66, 1].map((t) => [x + d[0] * L * t + r.range(-0.006, 0.006), 0.035 + r.range(0, 0.01), z + d[2] * L * t + r.range(-0.006, 0.006)])
        const c = jitter(r, srgb(104, 84, 66))
        m.tube(p, [0.004, 0.0035, 0.003, 0.0015], 5, () => c)
      })
      scatter(m, r, 900, (x, z) => m.leaf([x, r.range(0.012, 0.045), z], lying(r, 0.25), norm([r.range(-0.5, 0.5), 1, r.range(-0.5, 0.5)]), r.range(0.02, 0.052), r.range(0.008, 0.018), jitter(r, r.pick([srgb(98, 68, 44), srgb(80, 58, 42), srgb(118, 82, 48), srgb(134, 96, 58)]), 0.35), r.range(-0.7, 0.7), 0.75))
      scatter(m, r, 150, (x, z) => m.leaf([x, r.range(0.045, 0.06), z], lying(r, 0.2), norm([r.range(-0.3, 0.3), 1, r.range(-0.3, 0.3)]), r.range(0.024, 0.05), r.range(0.01, 0.017), jitter(r, r.pick(LITTER), 0.35), r.range(-0.5, 0.6), 0.75))
      scatter(m, r, 9, (x, z) => {
        const c = srgb(98, 68, 44)
        for (let k = 0; k < 60; k++) {
          const t = k / 60, a = k * 2.4, d: V3 = [Math.cos(a) * 0.8, 0.35, Math.sin(a) * 0.8]
          const q: V3 = [x + t * 0.08, 0.05, z]
          m.leaf([q[0], q[1], q[2]], d, [0, 1, 0], 0.016 * Math.sin(Math.PI * (0.15 + 0.8 * t)) + 0.004, 0.006, jitter(r, c, 0.2))
        }
      })
    },
    (m) => {
      const g = [srgb(152, 138, 78), srgb(128, 126, 62), srgb(176, 158, 98), srgb(104, 112, 52), srgb(140, 116, 70)]
      scatter(m, r, 15000, (x, z) => {
        const d = lying(r, 0.35)
        m.needle([x, r.range(0.01, 0.06), z], d, r.range(0.05, 0.16), r.range(0.0012, 0.0024), jitter(r, r.pick(g)))
      })
      scatter(m, r, 300, (x, z) => {
        const c = jitter(r, srgb(104, 118, 52)), n = r.int(3, 6), a0 = r.next() * 6
        for (let k = 0; k < n; k++) m.leaf([x, 0.06, z], [Math.cos(a0 + (k * 6.28) / n), 0.2, Math.sin(a0 + (k * 6.28) / n)], [0, 1, 0], r.range(0.02, 0.05), r.range(0.006, 0.013), c, 0.4, 0.8)
      })
    },
    (m) => {
      const g = [srgb(84, 92, 38), srgb(66, 80, 32), srgb(104, 106, 46), srgb(54, 66, 28), srgb(98, 88, 42)]
      scatter(m, r, 4200, (x, z) => {
        const a = r.next() * 6.283, cx = Math.cos(a), cz = Math.sin(a), l = r.range(0.022, 0.05), y = r.range(0.02, 0.06), c = r.pick(g)
        for (let k = 0; k < 10; k++) {
          const t = k / 10, w = l * 0.26 * Math.sin(Math.PI * (0.2 + t * 0.78))
          for (const sg of [-1, 1]) m.needle([x + cx * l * t, y + 0.012 * Math.sin(Math.PI * t), z + cz * l * t], norm([cx * 0.75 - cz * sg, 0.12, cz * 0.75 + cx * sg]), w, 0.0009, jitter(r, c, 0.4))
        }
      })
      scatter(m, r, 330, (x, z) => m.leaf([x, 0.07, z], lying(r, 0.25), norm([r.range(-0.5, 0.5), 1, r.range(-0.5, 0.5)]), r.range(0.022, 0.05), r.range(0.008, 0.017), jitter(r, r.pick([srgb(96, 66, 42), srgb(82, 58, 40), srgb(118, 82, 46)])), r.range(-0.6, 0.6), 0.75))
      scatter(m, r, 90, (x, z) => m.leaf([x, 0.075, z], lying(r, 0.1), [0, 1, 0], r.range(0.03, 0.05), r.range(0.011, 0.018), jitter(r, r.pick(LITTER)), r.range(-0.3, 0.5), 0.75))
      scatter(m, r, 1800, (x, z) => m.needle([x, r.range(0.05, 0.075), z], lying(r, 0.1), r.range(0.012, 0.022), 0.0009, jitter(r, srgb(150, 104, 60))))
      scatter(m, r, 260, (x, z) => {
        const c = jitter(r, srgb(86, 116, 44))
        for (let k = 0; k < 3; k++) m.leaf([x, 0.07, z], [Math.cos(k * 2.1 + x * 9), 0.15, Math.sin(k * 2.1 + x * 9)], [0, 1, 0], 0.014, 0.0065, c, 0.2, 0.7)
      })
    },
    (m) => {
      scatter(m, r, 420, (x, z) => m.needle([x, r.range(0.01, 0.05), z], lying(r, 0.1), r.range(0.05, 0.18), 0.002, jitter(r, srgb(122, 104, 66))))
      scatter(m, r, 60, (x, z) => m.leaf([x, 0.05, z], lying(r, 0.1), [0, 1, 0], 0.045, 0.014, jitter(r, r.pick(LITTER)), 0.2, 0.75))
    },
    () => {},
    (m) => {
      scatter(m, r, 30, (x, z) => m.leaf([x, 0.07, z], lying(r, 0.1), [0, 1, 0], 0.045, 0.014, jitter(r, r.pick(LITTER)), 0.2, 0.75))
      scatter(m, r, 60, (x, z) => m.needle([x, 0.06, z], lying(r, 0.1), r.range(0.05, 0.14), 0.002, jitter(r, srgb(150, 134, 96))))
    },
  ]
  const L = base.length
  const A = new Uint8Array(GT * GT * 4 * L), B = new Uint8Array(GT * GT * 4 * L)
  const tmp = new Float32Array(GT * GT)
  for (let l = 0; l < L; l++) {
    const m = new MeshBuilder()
    deco[l]!(m)
    const s = m.count ? await b.shoot(m.build(), GT, GT, [-1, 1, -1, 1], [-0.02, 0.12], TILE) : null
    const src = base[l]!
    const h = tmp
    for (let i = 0; i < GT * GT; i++) h[i] = Math.max(src[i * 4 + 3]!, s && s.a[i * 4 + 3]! > 128 ? src[i * 4 + 3]! * 0.45 + 0.12 + 0.5 * (s.b[i * 4 + 3]! / 255) : 0)
    const low = h.slice()
    const R = 9
    for (let pass = 0; pass < 2; pass++) {
      const t2 = low.slice()
      for (let y = 0; y < GT; y++) {
        let sum = 0
        for (let k = -R; k <= R; k++) sum += pass ? t2[((k + GT) % GT) * GT + y]! : t2[y * GT + ((k + GT) % GT)]!
        for (let x = 0; x < GT; x++) {
          const q = pass ? x * GT + y : y * GT + x
          low[q] = sum / (2 * R + 1)
          const a = (x + R + 1) % GT, c = (x - R + GT) % GT
          sum += pass ? t2[a * GT + y]! - t2[c * GT + y]! : t2[y * GT + a]! - t2[y * GT + c]!
        }
      }
    }
    const str = [2.2, 2.4, 3.4, 2.4, 5.5, 4][l]!
    for (let y = 0; y < GT; y++)
      for (let x = 0; x < GT; x++) {
        const i = y * GT + x, o = (l * GT * GT + i) * 4
        const on = s !== null && s.a[i * 4 + 3]! > 128
        const ao = clamp(0.95 + (h[i]! - low[i]!) * 2.4, 0.35, 1)
        for (let c = 0; c < 3; c++) {
          const v = on ? Math.pow(s!.a[i * 4 + c]! / 255, 2.2) : src[i * 4 + c]!
          A[o + c] = Math.pow(clamp(v * (0.35 + 0.65 * ao)), 1 / 2.2) * 255
        }
        A[o + 3] = clamp(h[i]!) * 255
        const hx = h[y * GT + ((x + 1) % GT)]! - h[y * GT + ((x + GT - 1) % GT)]!
        const hy = h[((y + 1) % GT) * GT + x]! - h[((y + GT - 1) % GT) * GT + x]!
        let nx = -hx * str, ny = -hy * str
        if (on) {
          nx = nx * 0.35 + (s!.b[i * 4]! / 127.5 - 1) * 0.8
          ny = ny * 0.35 + (s!.b[i * 4 + 1]! / 127.5 - 1) * 0.8
        }
        const q = 1 / Math.hypot(nx, ny, 1)
        B[o] = (nx * q * 0.5 + 0.5) * 255
        B[o + 1] = (ny * q * 0.5 + 0.5) * 255
        B[o + 2] = [0.95, 0.93, 0.96, 0.62, 0.86, 0.8][l]! * 255
        B[o + 3] = ao * 255
      }
  }
  const mk = (d: Uint8Array, s: boolean) => {
    const t = new THREE.DataArrayTexture(d as Uint8Array<ArrayBuffer>, GT, GT, L)
    t.format = THREE.RGBAFormat
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.magFilter = THREE.LinearFilter
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.generateMipmaps = true
    t.anisotropy = 8
    if (s) t.colorSpace = THREE.SRGBColorSpace
    t.needsUpdate = true
    return t
  }
  return { albedo: mk(A, true), normal: mk(B, false) }
}
