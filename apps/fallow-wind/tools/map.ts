import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { generateWorld, MRES } from '../src/world/worldgen.ts'
const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1 } return ~c >>> 0 }
const png = (w: number, h: number, rgb: Uint8Array) => {
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1)
  const ch = (t: string, d: Buffer) => { const b = Buffer.concat([Buffer.from(t), d]); const o = Buffer.alloc(8 + d.length + 4); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(crc(b), 8 + d.length); return o }
  const hd = Buffer.alloc(13); hd.writeUInt32BE(w); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', hd), ch('IDAT', deflateSync(raw)), ch('IEND', Buffer.alloc(0))])
}
const seed = Number(process.argv[2] ?? 7)
const t = performance.now()
const w = generateWorld(seed)
console.log('ms', (performance.now() - t) | 0, 'trees', w.trees.count, 'zones', w.zones.length, w.spawn)
const n = MRES, px = new Uint8Array(n * n * 3)
let mx = -1e9, fr = 0, wt = 0, wl = 0, rk = 0
for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
  const i = y * n + x, H = (a: number, b: number) => w.height[Math.min(2048, Math.max(0, b * 2)) * 2049 + Math.min(2048, Math.max(0, a * 2))]!
  const h = H(x, y); mx = Math.max(mx, h)
  const gx = (H(x + 1, y) - H(x - 1, y)) / 8, gz = (H(x, y + 1) - H(x, y - 1)) / 8
  const l = Math.max(0.15, (0.7 + gx * 0.7 + gz * 0.7) / Math.hypot(1, gx, gz))
  const f = w.splat[i * 4]! / 255, r = w.splat[i * 4 + 2]! / 255, m = w.splat[i * 4 + 3]! / 255
  let c = [170, 165, 95]; const mix = (d: number[], t: number) => { c = c.map((v, k) => v + (d[k]! - v) * t) }
  mix([110, 120, 70], m); mix([150, 145, 140], r); mix([40, 75, 40], f)
  if (f > .3) fr++; if (m > .5) wl++; if (r > .5) rk++
  if (w.water[i]! > h) { c = [50, 90, 130]; wt++; px.set(c, i * 3) } else px.set(c.map((v) => Math.min(255, v * l)), i * 3)
}
for (const z of w.zones) { const X = Math.round((z.x + 2048) / 4), Y = Math.round((z.z + 2048) / 4); for (let a = -3; a < 4; a++) for (let b = -3; b < 4; b++) px.set(z.kind === 'feed' ? [255, 220, 0] : z.kind === 'water' ? [0, 220, 255] : [255, 80, 80], ((Y + a) * n + X + b) * 3) }
console.log({ max: mx, forest: fr / n / n, wetland: wl / n / n, water: wt / n / n, rock: rk / n / n })
writeFileSync(process.argv[3] ?? 'shots/map.png', png(n, n, px))
