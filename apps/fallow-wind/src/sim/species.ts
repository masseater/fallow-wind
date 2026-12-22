import { Rng, clamp, lerp, smooth } from '../core/math.ts'

export type P3 = readonly [number, number, number]
export const SP = ['whitetail', 'moose', 'boar', 'wolf', 'hare'] as const
export type SpeciesId = 0 | 1 | 2 | 3 | 4

export const BONE = {
  pelvis: 0, loin: 1, thorax: 2, chest: 3, neck1: 4, neck2: 5, head: 6, jaw: 7, earL: 8, earR: 9, tail1: 10, tail2: 11,
  scapL: 12, humL: 13, radL: 14, canL: 15, hoofL: 16, scapR: 17, humR: 18, radR: 19, canR: 20, hoofR: 21,
  femL: 22, tibL: 23, metL: 24, toeL: 25, femR: 26, tibR: 27, metR: 28, toeR: 29,
} as const
export const NB = 30
export const PARENT = [-1, 0, 1, 2, 3, 4, 5, 6, 6, 6, 0, 10, 2, 12, 13, 14, 15, 2, 17, 18, 19, 20, 0, 22, 23, 24, 0, 26, 27, 28]

export interface Joints {
  pelvis: P3; loin: P3; thorax: P3; chest: P3; neck1: P3; neck2: P3; head: P3; muzzle: P3; jaw: P3; ear: P3; earTip: P3; tail1: P3; tail2: P3; tailTip: P3
  scap: P3; hum: P3; rad: P3; can: P3; fet: P3; hoof: P3
  fem: P3; tib: P3; met: P3; fetH: P3; toe: P3
}
export interface Gait {
  walk: number
  trot: number
  run: number
  stride: [number, number, number]
}
export interface Species {
  id: SpeciesId
  name: string
  jp: string
  mass: [number, number]
  j: Joints
  gait: Gait
  turn: number
  sight: number
  hear: number
  smell: number
  fov: number
  bold: number
  herd: [number, number]
  count: number
  diurnal: number[]
  call: string
  track: [number, number]
  feedH: number
  bounce: number
  flex: number
  runStyle: 'gallop' | 'bound'
  vital: number
}

const D: Joints = {
  pelvis: [0, 0.875, 0.42], loin: [0, 0.895, 0.2], thorax: [0, 0.89, -0.06], chest: [0, 0.87, -0.36], neck1: [0, 0.84, -0.42], neck2: [0, 1.0, -0.565], head: [0, 1.185, -0.665], muzzle: [0, 1.06, -0.945], jaw: [0, 1.135, -0.69],
  ear: [0.052, 1.23, -0.655], earTip: [0.15, 1.375, -0.63], tail1: [0, 0.9, 0.565], tail2: [0, 0.8, 0.635], tailTip: [0, 0.64, 0.65],
  scap: [0.055, 0.915, -0.27], hum: [0.1, 0.66, -0.44], rad: [0.1, 0.565, -0.29], can: [0.09, 0.325, -0.315], fet: [0.087, 0.1, -0.31], hoof: [0.087, 0.0, -0.355],
  fem: [0.085, 0.8, 0.4], tib: [0.125, 0.575, 0.255], met: [0.095, 0.42, 0.52], fetH: [0.088, 0.1, 0.475], toe: [0.088, 0, 0.43],
}
const M: Joints = {
  pelvis: [0, 1.62, 0.78], loin: [0, 1.7, 0.42], thorax: [0, 1.74, -0.05], chest: [0, 1.7, -0.55], neck1: [0, 1.66, -0.68], neck2: [0, 1.78, -0.95], head: [0, 1.93, -1.16], muzzle: [0, 1.58, -1.72], jaw: [0, 1.8, -1.2],
  ear: [0.1, 2.02, -1.12], earTip: [0.25, 2.2, -1.06], tail1: [0, 1.62, 1.03], tail2: [0, 1.54, 1.08], tailTip: [0, 1.45, 1.09],
  scap: [0.09, 1.84, -0.38], hum: [0.19, 1.3, -0.7], rad: [0.19, 1.1, -0.44], can: [0.165, 0.62, -0.49], fet: [0.16, 0.17, -0.48], hoof: [0.16, 0.0, -0.555],
  fem: [0.16, 1.48, 0.74], tib: [0.225, 1.08, 0.48], met: [0.175, 0.74, 0.92], fetH: [0.16, 0.17, 0.84], toe: [0.16, 0, 0.765],
}
const B: Joints = {
  pelvis: [0, 0.66, 0.4], loin: [0, 0.71, 0.2], thorax: [0, 0.74, -0.06], chest: [0, 0.72, -0.34], neck1: [0, 0.69, -0.4], neck2: [0, 0.68, -0.51], head: [0, 0.67, -0.62], muzzle: [0, 0.43, -1.0], jaw: [0, 0.575, -0.63],
  ear: [0.075, 0.76, -0.6], earTip: [0.13, 0.89, -0.61], tail1: [0, 0.67, 0.56], tail2: [0, 0.55, 0.61], tailTip: [0, 0.36, 0.61],
  scap: [0.08, 0.72, -0.27], hum: [0.135, 0.45, -0.42], rad: [0.13, 0.36, -0.27], can: [0.115, 0.19, -0.29], fet: [0.11, 0.065, -0.29], hoof: [0.11, 0, -0.32],
  fem: [0.115, 0.59, 0.38], tib: [0.15, 0.39, 0.25], met: [0.12, 0.27, 0.47], fetH: [0.112, 0.065, 0.435], toe: [0.112, 0, 0.405],
}
const W: Joints = {
  pelvis: [0, 0.7, 0.36], loin: [0, 0.725, 0.16], thorax: [0, 0.73, -0.06], chest: [0, 0.71, -0.31], neck1: [0, 0.69, -0.37], neck2: [0, 0.75, -0.49], head: [0, 0.81, -0.6], muzzle: [0, 0.73, -0.875], jaw: [0, 0.765, -0.63],
  ear: [0.056, 0.888, -0.6], earTip: [0.078, 0.985, -0.612], tail1: [0, 0.69, 0.48], tail2: [0, 0.56, 0.62], tailTip: [0, 0.32, 0.68],
  scap: [0.05, 0.75, -0.24], hum: [0.09, 0.53, -0.38], rad: [0.085, 0.44, -0.22], can: [0.075, 0.18, -0.245], fet: [0.075, 0.065, -0.24], hoof: [0.075, 0, -0.29],
  fem: [0.075, 0.64, 0.34], tib: [0.105, 0.43, 0.2], met: [0.08, 0.27, 0.45], fetH: [0.075, 0.06, 0.4], toe: [0.075, 0, 0.35],
}
const H: Joints = {
  pelvis: [0, 0.235, 0.115], loin: [0, 0.27, 0.055], thorax: [0, 0.255, -0.02], chest: [0, 0.23, -0.095], neck1: [0, 0.235, -0.115], neck2: [0, 0.265, -0.145], head: [0, 0.3, -0.17], muzzle: [0, 0.262, -0.262], jaw: [0, 0.283, -0.18],
  ear: [0.018, 0.33, -0.165], earTip: [0.035, 0.452, -0.13], tail1: [0, 0.22, 0.175], tail2: [0, 0.225, 0.2], tailTip: [0, 0.24, 0.225],
  scap: [0.02, 0.245, -0.07], hum: [0.034, 0.165, -0.12], rad: [0.034, 0.14, -0.07], can: [0.03, 0.045, -0.09], fet: [0.03, 0.02, -0.088], hoof: [0.03, 0, -0.105],
  fem: [0.038, 0.2, 0.1], tib: [0.055, 0.13, 0.04], met: [0.045, 0.055, 0.145], fetH: [0.042, 0.02, 0.055], toe: [0.042, 0, 0.03],
}
export const SPECIES: Species[] = [
  { id: 0, name: 'whitetail', jp: 'オジロジカ', mass: [62, 98], j: D, gait: { walk: 1.15, trot: 3.6, run: 12.5, stride: [1.28, 2.35, 5.2] }, turn: 2.6, sight: 165, hear: 1.15, smell: 1, fov: 2.65, bold: 0, herd: [3, 6], count: 34, diurnal: [6, 9.5, 11.5, 15.5, 19.5], call: 'snort', track: [0.075, 0.05], feedH: 0, bounce: 1, flex: 1, runStyle: 'gallop', vital: 1 },
  { id: 1, name: 'moose', jp: 'ヘラジカ', mass: [340, 520], j: M, gait: { walk: 1.35, trot: 5.2, run: 9.5, stride: [2.25, 3.9, 6.2] }, turn: 1.5, sight: 105, hear: 1.25, smell: 1.05, fov: 2.6, bold: 0.35, herd: [1, 2], count: 12, diurnal: [5.5, 9, 12, 16, 20], call: 'grunt', track: [0.15, 0.11], feedH: 1.05, bounce: 0.6, flex: 0.5, runStyle: 'gallop', vital: 1.5 },
  { id: 2, name: 'boar', jp: 'イノシシ', mass: [70, 135], j: B, gait: { walk: 0.95, trot: 2.9, run: 9.5, stride: [0.95, 1.75, 3.3] }, turn: 2.6, sight: 60, hear: 1.15, smell: 1.3, fov: 2.1, bold: 0.25, herd: [4, 7], count: 20, diurnal: [4.5, 8, 10, 17, 21], call: 'woof', track: [0.065, 0.055], feedH: -0.03, bounce: 0.7, flex: 0.8, runStyle: 'gallop', vital: 1.25 },
  { id: 3, name: 'wolf', jp: 'オオカミ', mass: [34, 48], j: W, gait: { walk: 1.3, trot: 3.1, run: 13, stride: [1.2, 1.95, 4.6] }, turn: 3, sight: 190, hear: 1.3, smell: 1.45, fov: 1.95, bold: 0.15, herd: [4, 6], count: 10, diurnal: [6, 9, 11, 17, 21], call: 'bark', track: [0.105, 0.09], feedH: 0, bounce: 0.7, flex: 1.5, runStyle: 'gallop', vital: 0.9 },
  { id: 4, name: 'hare', jp: 'ノウサギ', mass: [2.6, 4.2], j: H, gait: { walk: 0.55, trot: 2.2, run: 13, stride: [0.42, 1, 2.4] }, turn: 5, sight: 75, hear: 1.4, smell: 0.55, fov: 3, bold: -0.1, herd: [1, 2], count: 34, diurnal: [5, 8.5, 12, 17, 21], call: 'squeal', track: [0.05, 0.022], feedH: 0, bounce: 1.6, flex: 1.8, runStyle: 'bound', vital: 0.6 },
]

export interface Indiv {
  species: SpeciesId
  male: boolean
  age: number
  scale: number
  bulk: number
  mass: number
  tone: number
  antler: { spread: number; length: number; points: number; seed: number; score: number } | null
  seed: number
}
export const makeIndiv = (species: SpeciesId, r: Rng, leader: boolean): Indiv => {
  const s = SPECIES[species]!
  const male = species === 0 ? r.next() < 0.42 : species === 1 ? r.next() < 0.55 : r.next() < 0.5
  const age = leader ? r.range(3.5, 8.5) : Math.pow(r.next(), 1.3) * 7.5 + 0.45
  const grown = 1 - 0.52 * Math.exp(-age * 1.25)
  const sex = male ? 1 : species === 3 || species === 4 ? 0.95 : 0.88
  const scale = clamp(grown * sex * (1 + 0.045 * r.gauss()), 0.45, 1.16)
  const bulk = 0.9 + 0.13 * smooth(1, 6, age) + (male ? 0.05 : 0) + 0.03 * r.gauss()
  const mass = lerp(s.mass[0], s.mass[1], 0.5 + (scale - 0.94) * 3.2) * bulk
  const seed = Math.floor(r.next() * 1e9)
  let antler: Indiv['antler'] = null
  if (male && species < 2 && age > 1.1) {
    const q = clamp(smooth(1, 5.5, age) * 0.85 + 0.12 * r.gauss() + 0.08, 0.12, 1.12) * (1 - 0.25 * smooth(8, 11, age))
    const points = species === 0 ? 2 * Math.max(1, Math.round(1.6 + 3.9 * q)) : Math.round(6 + 16 * q)
    antler = { spread: 0.55 + 0.5 * q, length: 0.42 + 0.62 * q, points, seed: seed + 1, score: Math.round((species === 0 ? 40 + 145 * q : 60 + 165 * q) * (1 + 0.02 * r.gauss())) }
  }
  return { species, male, age, scale, bulk, mass: Math.max(s.mass[0] * 0.25, mass), tone: r.gauss() * 0.5, antler, seed }
}

export interface Organ {
  name: 'heart' | 'lung' | 'liver' | 'gut' | 'spine' | 'brain' | 'shoulder' | 'neck' | 'haunch' | 'leg' | 'artery'
  bone: number
  c: P3
  r: P3
}
export const organs = (s: Species): Organ[] => {
  const j = s.j
  const top = j.thorax[1], bot = s.id === 0 ? 0.52 : s.id === 1 ? 1.02 : s.id === 2 ? 0.33 : s.id === 3 ? 0.46 : 0.13
  const H = top - bot
  const zf = j.hum[2], zb = j.pelvis[2], L = zb - zf
  const wd = H * 0.34
  const o: Organ[] = [
    { name: 'heart', bone: 2, c: [0, bot + H * 0.27, zf + L * 0.14], r: [H * 0.12, H * 0.15, H * 0.14] },
    { name: 'lung', bone: 2, c: [wd * 0.45, bot + H * 0.55, zf + L * 0.25], r: [wd * 0.5, H * 0.29, L * 0.17] },
    { name: 'lung', bone: 2, c: [-wd * 0.45, bot + H * 0.55, zf + L * 0.25], r: [wd * 0.5, H * 0.29, L * 0.17] },
    { name: 'liver', bone: 2, c: [0, bot + H * 0.45, zf + L * 0.48], r: [wd * 0.8, H * 0.24, L * 0.075] },
    { name: 'gut', bone: 1, c: [0, bot + H * 0.42, zf + L * 0.7], r: [wd * 0.95, H * 0.36, L * 0.17] },
    { name: 'artery', bone: 3, c: [0, (j.neck1[1] + j.neck2[1]) / 2 - H * 0.02, (j.neck1[2] + j.neck2[2]) / 2], r: [H * 0.07, H * 0.12, H * 0.12] },
  ]
  return o
}
export const SPINE_LINE = [0, 1, 2, 3, 4, 5, 6]
