import { generateWorld, MRES } from '../src/world/worldgen.ts'
import { World } from '../src/world/world.ts'
import { writeFileSync } from 'node:fs'
const w = new World(generateWorld(Number(process.argv[2] ?? 7)))
const s = w.d.splat
const best = { forest: [] as number[][], wet: [] as number[][], ridge: [] as number[][], meadow: [] as number[][], lake: [] as number[][] }
for (let y = 30; y < MRES - 30; y += 6) for (let x = 30; x < MRES - 30; x += 6) {
  const X = x * 4 - 2048, Z = y * 4 - 2048, i = (y * MRES + x) * 4
  const h = w.heightAt(X, Z), sl = w.slopeAt(X, Z)
  const avg = (c: 0 | 1 | 2 | 3, r: number) => { let t = 0; for (let a = 0; a < 8; a++) t += w.splat(X + r * Math.cos(a * 0.785), Z + r * Math.sin(a * 0.785), c); return t / 8 }
  if (w.waterDepth(X, Z) > 0) continue
  best.forest.push([avg(0, 25) + avg(0, 60) + avg(1, 20) * 0.6 + sl * 0.5, X, Z])
  best.wet.push([avg(3, 20) + avg(3, 50) + (w.d.water[w.idx(X, Z)]! > -900 ? 0.4 : 0), X, Z])
  best.meadow.push([2 - avg(0, 30) - avg(3, 30) - avg(0, 60) + sl * 1.5 - avg(2, 40) * 3, X, Z])
  best.ridge.push([h / 200 + avg(2, 20) - (w.heightAt(X + 60, Z) + w.heightAt(X, Z + 60) + w.heightAt(X - 60, Z) + w.heightAt(X, Z - 60) - 4 * h) / 60, X, Z])
}
for (const [k, v] of Object.entries(best)) console.log(k, v.sort((a, b) => b[0]! - a[0]!).filter((p, i, a) => a.slice(0, i).every((q) => Math.hypot(q[1]! - p[1]!, q[2]! - p[2]!) > 300 || a.indexOf(q) > 40)).slice(0, 4).map((p) => `${p[1]},${p[2]} h${w.heightAt(p[1]!, p[2]!).toFixed(0)}`).join(' | '))
void writeFileSync
