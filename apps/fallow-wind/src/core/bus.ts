import type { Ground } from '../world/world.ts'
export interface Events {
  step: { x: number; y: number; z: number; ground: Ground; loud: number; who: 'player' | 'animal'; heavy: number }
  shot: { x: number; y: number; z: number; weapon: 'rifle' | 'bow' }
  impact: { x: number; y: number; z: number; what: 'ground' | 'tree' | 'water' | 'flesh' }
  call: { x: number; y: number; z: number; kind: string; loud: number; size: number; who: 'player' | 'animal' }
  alert: { id: number; from: number; to: number; x: number; y: number; z: number; why: string }
  hit: { id: number; organs: string[]; x: number; y: number; z: number }
  down: { id: number }
  trace: { kind: string; species: number; age: number; yaw: number }
  harvest: { id: number }
  goal: { id: string }
  handle: { what: 'bolt' | 'load' | 'draw' | 'nock' | 'raise' | 'lower' | 'dry' }
  ui: { what: 'move' | 'ok' | 'back' | 'page' }
}
export class Bus {
  m = new Map<string, ((e: never) => void)[]>()
  on<K extends keyof Events>(k: K, f: (e: Events[K]) => void) {
    const a = this.m.get(k) ?? []
    a.push(f as never)
    this.m.set(k, a)
    return () => {
      a.splice(a.indexOf(f as never), 1)
    }
  }
  emit<K extends keyof Events>(k: K, e: Events[K]) {
    for (const f of this.m.get(k) ?? []) (f as (e: Events[K]) => void)(e)
  }
}
