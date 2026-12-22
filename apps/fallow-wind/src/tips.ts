import type { Action } from './player/input.ts'
import type { Session } from './sim/session.ts'
interface Tip { id: string; keys: (Action | 'move' | 'look')[]; text: string; when: (s: Session, near: number) => boolean; done: (s: Session) => boolean }
export const TIPS: Tip[] = [
  { id: 'move', keys: ['move', 'look'], text: '歩く、見る', when: () => true, done: (s) => s.player.walked > 4 },
  { id: 'use', keys: ['use'], text: '調べる', when: (s) => s.target?.kind === 'trace', done: (s) => (s.goals.trail ?? 0) >= 2 },
  { id: 'glass', keys: ['glass'], text: '双眼鏡', when: (s, n) => (s.goals.trail ?? 0) > 0 && n < 260, done: (s) => s.player.glass > 0.9 && s.seen.size > 0 },
  { id: 'wind', keys: ['wind'], text: '風を見る', when: (s, n) => s.seen.size > 0 && n < 210, done: (s) => s.player.windT > 0 },
  { id: 'crouch', keys: ['crouch'], text: 'しゃがむ', when: (_, n) => n < 125, done: (s) => s.player.stance > 0 },
  { id: 'aim', keys: ['aim'], text: '構える', when: (_, n) => n < 95, done: (s) => s.player.aim > 0.9 },
  { id: 'breath', keys: ['breath'], text: '息を止める', when: (s) => s.player.aim > 0.95, done: (s) => s.player.holding },
  { id: 'journal', keys: ['journal'], text: '地図と目標', when: (s) => s.records.length > 0 || s.played > 240, done: (s) => s.tips.has('journal') },
  { id: 'bow', keys: ['bow'], text: '弓', when: (s) => s.records.length > 0 && s.played > 60, done: (s) => s.player.weapon === 'bow' },
  { id: 'call', keys: ['call'], text: '鹿笛', when: (s) => s.records.length > 0 && s.animals.list.some((a) => !a.dead && a.i.species === 0 && a.i.male && a.level === 0 && Math.hypot(a.x - s.player.x, a.z - s.player.z) < 240), done: (s) => s.player.callT > 0 },
]
