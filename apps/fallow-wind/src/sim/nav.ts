import { clamp } from '../core/math.ts'
import type { World } from '../world/world.ts'
import { HALF } from '../world/worldgen.ts'

const C = 16
const N = (HALF * 2) / C
export class Nav {
  cost = new Float32Array(N * N)
  cover = new Float32Array(N * N)
  private g = new Float32Array(N * N)
  private from = new Int32Array(N * N)
  private mark = new Int32Array(N * N)
  private run = 0
  constructor(w: World) {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i + 0.5) * C - HALF, z = (j + 0.5) * C - HALF
      const s = w.slopeAt(x, z), d = w.waterDepth(x, z), e = Math.max(Math.abs(x), Math.abs(z))
      this.cover[j * N + i] = w.canopy(x, z)
      this.cost[j * N + i] = e > HALF - 90 ? 400 : 1 + s * s * 14 + (s > 0.75 ? 25 : 0) + (d > 0.9 ? 40 : d > 0.25 ? 5 : 0)
    }
  }
  idx(x: number, z: number) {
    return clamp(Math.floor((z + HALF) / C), 0, N - 1) * N + clamp(Math.floor((x + HALF) / C), 0, N - 1)
  }
  pos(i: number): [number, number] {
    return [((i % N) + 0.5) * C - HALF, (Math.floor(i / N) + 0.5) * C - HALF]
  }
  bad(x: number, z: number) {
    return this.cost[this.idx(x, z)]! > 20
  }
  path(ax: number, az: number, bx: number, bz: number, coverWeight = 0.5): [number, number][] {
    const s = this.idx(ax, az), t = this.idx(bx, bz)
    if (s === t) return [[bx, bz]]
    const tx = t % N, tz = Math.floor(t / N)
    const run = ++this.run
    const heap: [number, number][] = [[0, s]]
    const push = (k: number, v: number) => {
      let i = heap.push([k, v]) - 1
      while (i > 0) {
        const p = (i - 1) >> 1
        if (heap[p]![0] <= k) break
        heap[i] = heap[p]!
        i = p
      }
      heap[i] = [k, v]
    }
    const pop = () => {
      const r = heap[0]!, l = heap.pop()!
      if (heap.length) {
        let i = 0
        for (;;) {
          let c = i * 2 + 1
          if (c >= heap.length) break
          if (c + 1 < heap.length && heap[c + 1]![0] < heap[c]![0]) c++
          if (heap[c]![0] >= l[0]) break
          heap[i] = heap[c]!
          i = c
        }
        heap[i] = l
      }
      return r
    }
    this.g[s] = 0
    this.mark[s] = run
    this.from[s] = -1
    let n = 0, found = false
    while (heap.length && n++ < 9000) {
      const [, i] = pop()
      if (i === t) {
        found = true
        break
      }
      const x = i % N, z = Math.floor(i / N)
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue
        const X = x + dx, Z = z + dz
        if (X < 0 || Z < 0 || X >= N || Z >= N) continue
        const j = Z * N + X
        const c = this.g[i]! + (dx && dz ? 1.414 : 1) * (this.cost[j]! + coverWeight * (1 - this.cover[j]!))
        if (this.mark[j] === run && this.g[j]! <= c) continue
        this.mark[j] = run
        this.g[j] = c
        this.from[j] = i
        push(c + Math.hypot(X - tx, Z - tz), j)
      }
    }
    if (!found) return [[bx, bz]]
    const out: [number, number][] = [[bx, bz]]
    for (let i = this.from[t]!; i !== s && i >= 0; i = this.from[i]!) out.push(this.pos(i))
    return out.reverse()
  }
}
