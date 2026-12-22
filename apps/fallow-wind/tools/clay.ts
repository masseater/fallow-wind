import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { buildFlesh, sculpt } from '../src/sim/flesh.ts'
const ids = (process.argv[2] ?? '0,1,2,3,4').split(',').map(Number)
const f = Number(process.env.H ?? 1), out = process.argv[3] ?? 'shots/clay.png'
const LOD = [0.0135, 0.024, 0.0125, 0.0115, 0.0042], SPAN = [1.75, 3, 1.75, 1.75, 0.62]
const S = 620, W = S * ids.length, HH = S * 2
const img = Buffer.alloc(W * HH * 3, 90)
const zb = new Float32Array(W * HH).fill(-1e9)
ids.forEach((sid, n) => {
  const t = Date.now()
  const m = sculpt(buildFlesh(sid, true, LOD[sid]! * f), sid)
  console.log(sid, m.position.length / 3, 'verts', Date.now() - t, 'ms')
  const k = S / SPAN[sid]!
  for (const [row, yaw] of [[0, 0], [1, 0.75]] as const) {
    const c = Math.cos(yaw), s = Math.sin(yaw)
    const P = (i: number) => {
      const x = m.position[i * 3]!, y = m.position[i * 3 + 1]!, z = m.position[i * 3 + 2]! + SPAN[sid]! * 0.09
      const a = -z * c + x * s, d = x * c + z * s
      return [n * S + S / 2 + a * k, row * S + S * 0.93 - y * k, d] as const
    }
    for (let i = 0; i < m.index.length; i += 3) {
      const v = [m.index[i]!, m.index[i + 1]!, m.index[i + 2]!], q = v.map(P)
      const [A, B, C] = q as [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]]
      const ar = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1])
      if (Math.abs(ar) < 1e-6) continue
      const x0 = Math.max(n * S, Math.floor(Math.min(A[0], B[0], C[0]))), x1 = Math.min(n * S + S - 1, Math.ceil(Math.max(A[0], B[0], C[0])))
      const y0 = Math.max(row * S, Math.floor(Math.min(A[1], B[1], C[1]))), y1 = Math.min(row * S + S - 1, Math.ceil(Math.max(A[1], B[1], C[1])))
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const w1 = ((x - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (y - A[1])) / ar, w2 = ((B[0] - A[0]) * (y - A[1]) - (x - A[0]) * (B[1] - A[1])) / ar, w0 = 1 - w1 - w2
        if (w0 < 0 || w1 < 0 || w2 < 0) continue
        const d = w0 * A[2] + w1 * B[2] + w2 * C[2], o = y * W + x
        if (d <= zb[o]!) continue
        zb[o] = d
        const N = [0, 1, 2].map((e) => w0 * m.normal[v[0]! * 3 + e]! + w1 * m.normal[v[1]! * 3 + e]! + w2 * m.normal[v[2]! * 3 + e]!)
        const nx = -N[2]! * c + N[0]! * s, nd = N[0]! * c + N[2]! * s
        const l = Math.max(0, nx * 0.45 + N[1]! * 0.75 + nd * 0.48)
        const g = process.env.COAT ? [0, 1, 2].map((e) => 255 * Math.pow(Math.min(1, (w0 * m.color[v[0]! * 4 + e]! + w1 * m.color[v[1]! * 4 + e]! + w2 * m.color[v[2]! * 4 + e]!) * (0.35 + 1.5 * l)), 1 / 2.2)) : [30 + 215 * l, 28 + 205 * l, 26 + 190 * l]
        for (let e = 0; e < 3; e++) img[o * 3 + e] = Math.min(255, g[e]!)
      }
    }
  }
})
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
const chunk = (t: string, d: Buffer) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), e = Buffer.alloc(4); l.writeUInt32BE(d.length); e.writeUInt32BE(crc(b)); return Buffer.concat([l, b, e]) }
const hd = Buffer.alloc(13)
hd.writeUInt32BE(W, 0); hd.writeUInt32BE(HH, 4); hd.set([8, 2, 0, 0, 0], 8)
const raw = Buffer.alloc((W * 3 + 1) * HH)
for (let y = 0; y < HH; y++) img.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3)
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', hd), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]))
