import { clamp } from '../core/math.ts'
import type { Flesh } from '../sim/flesh.ts'
import type { Animal } from '../sim/animals.ts'
import type { Hit } from '../sim/ballistics.ts'
import { ORGAN } from '../sim/score.ts'
import { SPECIES, organs } from '../sim/species.ts'

export const drawHarvest = (c: HTMLCanvasElement, a: Animal, meshes: Flesh[], hits: Hit[]) => {
  const k = devicePixelRatio
  const W = c.clientWidth, H = c.clientHeight
  c.width = W * k
  c.height = H * k
  const g = c.getContext('2d')!
  g.scale(k, k)
  let x0 = 9, x1 = -9, y1 = -9
  for (const m of meshes) for (let i = 0; i < m.position.length; i += 3) {
    x0 = Math.min(x0, m.position[i + 2]!)
    x1 = Math.max(x1, m.position[i + 2]!)
    y1 = Math.max(y1, m.position[i + 1]!)
  }
  const sc = Math.min((W * 0.84) / (x1 - x0), (H * 0.7) / y1)
  const ox = W / 2 - ((x0 + x1) / 2) * sc, oy = H * 0.5 + (y1 / 2) * sc
  const X = (z: number) => ox + z * sc, Y = (y: number) => oy - y * sc
  const from = hits[0] && hits[0].entry[0] < 0 ? -1 : 1
  const tri: { d: number; p: number[]; c: string }[] = []
  for (const m of meshes) {
    const P = m.position, N = m.normal, C = m.color
    for (let i = 0; i < m.index.length; i += 3) {
      const [u, v, w] = [m.index[i]!, m.index[i + 1]!, m.index[i + 2]!]
      const n = ((N[u * 3]! + N[v * 3]! + N[w * 3]!) / 3) * from
      if (n < -0.12) continue
      const ny = (N[u * 3 + 1]! + N[v * 3 + 1]! + N[w * 3 + 1]!) / 3
      const L = 0.32 + 0.62 * Math.max(0, n * 0.55 + ny * 0.6 + 0.18)
      const col = [0, 1, 2].map((q) => Math.round(255 * Math.pow(clamp(((C[u * 4 + q]! + C[v * 4 + q]! + C[w * 4 + q]!) / 3) * L * 1.5), 1 / 2.2)))
      tri.push({ d: (P[u * 3]! + P[v * 3]! + P[w * 3]!) * from, p: [u, v, w].flatMap((q) => [X(P[q * 3 + 2]!), Y(P[q * 3 + 1]!)]), c: `rgb(${col.join()})` })
    }
  }
  tri.sort((p, q) => p.d - q.d)
  g.lineWidth = 0.7
  for (const t of tri) {
    g.fillStyle = g.strokeStyle = t.c
    g.beginPath()
    g.moveTo(t.p[0]!, t.p[1]!)
    g.lineTo(t.p[2]!, t.p[3]!)
    g.lineTo(t.p[4]!, t.p[5]!)
    g.closePath()
    g.fill()
    g.stroke()
  }
  const hit = new Set(hits.flatMap((q) => q.organs))
  g.font = '14px sans-serif'
  g.textAlign = 'center'
  for (const o of organs(SPECIES[a.i.species]!)) {
    if (o.name === 'lung' && o.c[0] * from < 0) continue
    const on = o.name === 'lung' ? hit.has('lungL') || hit.has('lungR') : hit.has(o.name)
    g.beginPath()
    g.ellipse(X(o.c[2]), Y(o.c[1]), o.r[2] * sc, o.r[1] * sc, 0, 0, 7)
    g.fillStyle = on ? 'rgba(168,44,30,.72)' : 'rgba(226,216,196,.2)'
    g.fill()
    g.strokeStyle = on ? '#f0c9b8' : 'rgba(236,228,210,.62)'
    g.lineWidth = 1.3
    g.stroke()
    if (o.name !== 'artery') {
      g.fillStyle = '#f6f1e4'
      g.fillText(ORGAN[o.name]!, X(o.c[2]), Y(o.c[1]) + 5)
    }
  }
  hits.forEach((q, i) => {
    const A = [X(q.entry[2]), Y(q.entry[1])] as const, B = [X(q.exit[2]), Y(q.exit[1])] as const
    const d = [B[0] - A[0], B[1] - A[1]] as const, l = Math.hypot(d[0], d[1])
    g.lineWidth = 2.6
    g.strokeStyle = '#f7d35a'
    g.beginPath()
    if (l > 9) {
      g.moveTo(A[0] - (d[0] / l) * 60, A[1] - (d[1] / l) * 60)
      g.lineTo(B[0], B[1])
    }
    g.stroke()
    g.fillStyle = '#f7d35a'
    g.beginPath()
    g.arc(A[0], A[1], 6, 0, 7)
    g.fill()
    if (q.through) {
      const e = l > 9 ? ([d[0] / l, d[1] / l] as const) : ([-1, 0] as const)
      const tip = [B[0] + e[0] * 74, B[1] + e[1] * 74] as const
      g.setLineDash([7, 6])
      g.beginPath()
      g.moveTo(B[0] + e[0] * 8, B[1] + e[1] * 8)
      g.lineTo(tip[0], tip[1])
      g.stroke()
      g.setLineDash([])
      g.beginPath()
      g.moveTo(tip[0] + e[0] * 9, tip[1] + e[1] * 9)
      g.lineTo(tip[0] - e[1] * 6, tip[1] + e[0] * 6)
      g.lineTo(tip[0] + e[1] * 6, tip[1] - e[0] * 6)
      g.closePath()
      g.fill()
      g.beginPath()
      g.arc(B[0], B[1], 6, 0, 7)
      g.stroke()
    }
    if (hits.length > 1) {
      g.fillStyle = '#11140f'
      g.font = '700 9px sans-serif'
      g.fillText(String(i + 1), A[0], A[1] + 3)
    }
  })
}
