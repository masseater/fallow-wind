import { clamp } from '../core/math.ts'
import type { Animal } from './animals.ts'
import type { Hit } from './ballistics.ts'
import { SPECIES } from './species.ts'

export interface Record_ {
  species: number
  male: boolean
  age: number
  mass: number
  antler: number
  points: number
  distance: number
  weapon: string
  organ: string
  shots: number
  tracked: number
  time: number
  size: number
  score: number
  when: string
  bones: string[]
  through: boolean
  parts?: [number, number, number]
}
export const ORGAN: Record<string, string> = { heart: '心臓', lung: '肺', lungL: '左肺', lungR: '右肺', liver: '肝臓', gut: '腹', spine: '脊椎', brain: '頭', shoulder: '肩', neck: '首', haunch: '腿', leg: '脚', artery: '頸動脈', jaw: 'あご', flesh: '筋肉' }
const WORTH: Record<string, number> = { brain: 0.86, spine: 0.9, heart: 1, lung2: 1, lung: 0.86, artery: 0.8, liver: 0.62, shoulder: 0.45, neck: 0.45, gut: 0.2, haunch: 0.22, leg: 0.12, jaw: 0.08 }
export const evaluate = (a: Animal, hits: Hit[], tracked: number, when: string): Record_ => {
  const all = new Set(hits.flatMap((q) => q.organs))
  const both = all.has('lungL') && all.has('lungR')
  const order: [string, number][] = [...all].map((o) => [o, o.startsWith('lung') ? (both ? WORTH.lung2! : WORTH.lung!) : (WORTH[o] ?? 0.1)])
  order.sort((x, y) => y[1] - x[1])
  const place = order[0]?.[1] ?? 0
  const s = SPECIES[a.i.species]!
  const size = clamp((a.i.mass - s.mass[0] * 0.3) / (s.mass[1] * 1.05 - s.mass[0] * 0.3))
  const first = hits[0]
  const far = first ? clamp(first.distance / (first.weapon === 'bow' ? 42 : 240)) : 0
  const trophy = a.i.antler ? clamp(a.i.antler.score / (a.i.species ? 225 : 185)) : size * 0.7
  const score = Math.round(1000 * (0.46 * place + 0.24 * trophy + 0.12 * size + 0.18 * far) * Math.pow(0.86, Math.max(0, hits.length - 1)) * (first?.weapon === 'bow' ? 1.12 : 1))
  const worth = Math.pow(0.86, Math.max(0, hits.length - 1)) * (first?.weapon === 'bow' ? 1.12 : 1) * 1000
  const parts: [number, number, number] = [Math.round(0.46 * place * worth), 0, Math.round(0.18 * far * worth)]
  parts[1] = score - parts[0] - parts[2]
  const main = all.has('heart') ? 'heart' : both ? 'lung' : (order[0]?.[0] ?? 'flesh')
  return { species: a.i.species, male: a.i.male, age: a.i.age, mass: a.i.mass, antler: a.i.antler?.score ?? 0, points: a.i.antler?.points ?? 0, distance: first?.distance ?? 0, weapon: first?.weapon ?? 'rifle', organ: main, shots: hits.length, tracked, time: a.diedAt - a.firstHit, size, score, when, bones: [...new Set(hits.flatMap((q) => q.bones))], through: first?.through ?? false, parts }
}
