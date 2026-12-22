import type { World } from '../world/world.ts'
import { DRY, HALF, HRES, MRES } from '../world/worldgen.ts'
export interface Mark { x: number; z: number; kind: 'track' | 'blood' | 'kill' | 'call' }
export const drawMap = (w: World) => {
  const S = 1025
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')!
  const im = g.createImageData(S, S)
  const H = (x: number, y: number) => w.d.height[Math.min(HRES - 1, y * 2) * HRES + Math.min(HRES - 1, x * 2)]!
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * MRES + x, o = i * 4
    const f = w.d.splat[o]! / 255, wet = w.d.splat[o + 3]! / 255, rock = w.d.splat[o + 2]! / 255
    const h = H(x, y), hx = H(Math.min(S - 1, x + 1), y), hy = H(x, Math.min(S - 1, y + 1))
    let r = 214, gg = 212, b = 194
    const mix = (R: number, G: number, B: number, t: number) => {
      r += (R - r) * t
      gg += (G - gg) * t
      b += (B - b) * t
    }
    mix(160, 184, 142, Math.min(1, f * 1.3))
    mix(168, 194, 190, wet * 0.65)
    mix(196, 188, 178, rock * 0.7)
    const sh = 1 + ((h - hx) * 0.035 + (h - hy) * 0.05)
    const k = Math.max(0.72, Math.min(1.12, sh))
    r *= k
    gg *= k
    b *= k
    const ci = (q: number, s: number) => Math.floor(q / s)
    if (ci(h, 10) !== ci(hx, 10) || ci(h, 10) !== ci(hy, 10)) {
      const major = ci(h, 50) !== ci(hx, 50) || ci(h, 50) !== ci(hy, 50)
      mix(146, 98, 62, major ? 0.85 : 0.42)
    }
    if (w.d.water[i]! > DRY && w.d.water[i]! > h - 0.02) {
      r = 116
      gg = 158
      b = 186
    }
    im.data[o] = r
    im.data[o + 1] = gg
    im.data[o + 2] = b
    im.data[o + 3] = 255
  }
  g.putImageData(im, 0, 0)
  return c
}
export class MapView {
  c = document.createElement('canvas')
  base: HTMLCanvasElement | null = null
  zoom = 0.62
  cx = 0
  cz = 0
  world: World
  private drag: [number, number] | null = null
  redraw = () => {}
  constructor(w: World) {
    this.world = w
    this.c.addEventListener('mousedown', (e) => (this.drag = [e.clientX, e.clientY]))
    addEventListener('mouseup', () => (this.drag = null))
    this.c.addEventListener('mousemove', (e) => {
      if (!this.drag) return
      this.cx -= (e.clientX - this.drag[0]) / this.zoom
      this.cz -= (e.clientY - this.drag[1]) / this.zoom
      this.drag = [e.clientX, e.clientY]
      this.redraw()
    })
    this.c.addEventListener('wheel', (e) => {
      this.zoom = Math.max(0.2, Math.min(3, this.zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2)))
      this.redraw()
    }, { passive: true })
  }
  draw(p: { x: number; z: number; yaw: number }, marks: Mark[], wind: { x: number; z: number; speed: number }, clock: string) {
    this.base ??= drawMap(this.world)
    const r = this.c.getBoundingClientRect(), k = devicePixelRatio
    const W = r.width || innerWidth, H = r.height || innerHeight - 72
    this.c.width = W * k
    this.c.height = H * k
    const g = this.c.getContext('2d')!
    g.scale(k, k)
    g.fillStyle = '#c9c8b8'
    g.fillRect(0, 0, W, H)
    const X = (x: number) => W / 2 + (x - this.cx) * this.zoom, Z = (z: number) => H / 2 + (z - this.cz) * this.zoom
    g.imageSmoothingQuality = 'high'
    g.drawImage(this.base, X(-HALF), Z(-HALF), HALF * 2 * this.zoom, HALF * 2 * this.zoom)
    g.strokeStyle = 'rgba(40,48,60,.28)'
    g.lineWidth = 1
    g.font = '12px sans-serif'
    g.fillStyle = 'rgba(40,48,60,.7)'
    for (let q = -HALF; q <= HALF; q += 512) {
      g.beginPath()
      g.moveTo(X(q), Z(-HALF))
      g.lineTo(X(q), Z(HALF))
      g.moveTo(X(-HALF), Z(q))
      g.lineTo(X(HALF), Z(q))
      g.stroke()
    }
    for (const m of marks) {
      const x = X(m.x), z = Z(m.z)
      g.fillStyle = m.kind === 'blood' ? '#a3271a' : m.kind === 'kill' ? '#1d211a' : '#5b3a1e'
      g.beginPath()
      if (m.kind === 'kill') {
        g.moveTo(x - 6, z - 6)
        g.lineTo(x + 6, z + 6)
        g.moveTo(x + 6, z - 6)
        g.lineTo(x - 6, z + 6)
        g.strokeStyle = '#1d211a'
        g.lineWidth = 2.4
        g.stroke()
      } else {
        g.arc(x, z, 2.6, 0, 7)
        g.fill()
      }
    }
    g.save()
    g.translate(X(p.x), Z(p.z))
    g.rotate(p.yaw)
    g.beginPath()
    g.moveTo(0, -13)
    g.lineTo(8, 9)
    g.lineTo(0, 4)
    g.lineTo(-8, 9)
    g.closePath()
    g.fillStyle = '#c1501d'
    g.strokeStyle = '#fff'
    g.lineWidth = 2
    g.stroke()
    g.fill()
    g.restore()
    g.save()
    g.translate(W - 74, 66)
    g.strokeStyle = '#23291f'
    g.fillStyle = '#23291f'
    g.lineWidth = 2.5
    g.font = '600 15px sans-serif'
    g.textAlign = 'center'
    g.fillText('N', 0, -36)
    g.beginPath()
    g.moveTo(0, -31)
    g.lineTo(0, -23)
    g.stroke()
    g.rotate(Math.atan2(wind.x, -wind.z))
    const L = 9 + wind.speed * 2.4
    g.beginPath()
    g.moveTo(0, L)
    g.lineTo(0, -L)
    g.moveTo(-6, -L + 8)
    g.lineTo(0, -L)
    g.lineTo(6, -L + 8)
    g.stroke()
    g.restore()
    g.fillStyle = '#23291f'
    g.textAlign = 'center'
    g.font = '14px sans-serif'
    g.fillText(`風 ${wind.speed.toFixed(1)} m/s`, W - 74, 122)
    g.fillText(clock, W - 74, 142)
    const m = this.zoom > 1.2 ? 100 : this.zoom > 0.5 ? 200 : 500
    g.fillRect(28, H - 34, m * this.zoom, 3)
    g.textAlign = 'left'
    g.fillText(`${m} m`, 28, H - 42)
  }
}
