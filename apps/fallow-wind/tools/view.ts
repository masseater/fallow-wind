import { Env } from '../src/core/env.ts'
import { Session } from '../src/sim/session.ts'
import { World } from '../src/world/world.ts'
import { generateWorld } from '../src/world/worldgen.ts'
const on = new Map<string, ((e: never) => void)[]>()
const add = (k: string, f: (e: never) => void) => void on.set(k, [...(on.get(k) ?? []), f])
let now = 0
const el = { requestPointerLock: () => { doc.pointerLockElement = el; send('pointerlockchange', {}); return Promise.resolve() } }
const doc = { addEventListener: add, pointerLockElement: null as unknown, exitPointerLock: () => {} }
Object.assign(globalThis, { window: { addEventListener: add }, document: doc, innerWidth: 1920, innerHeight: 1080 })
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [] }, configurable: true })
Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true })
const send = (k: string, e: object) => (on.get(k) ?? []).forEach((f) => f({ preventDefault() {}, ...e } as never))
const { Input } = await import('../src/player/input.ts')
const world = new World(generateWorld(7, () => {}))
const STEP = 1 / 60
let bad = 0
const run = (name: string, fps: number, mouse: (t: number) => [number, number], want: number, act?: (t: number) => void, tol = 0.03) => {
  on.clear()
  doc.pointerLockElement = null
  const I = new Input(el as never)
  const s = new Session(world, new Env(7), I).begin(), P = s.player
  I.enabled = true
  I.lock()
  P.pitch = 0
  now += 200
  let acc = 0
  for (let t = 0; t < 8; t += 1 / fps) {
    now += 1000 / fps
    const [x, y] = mouse(t)
    if (x || y) send('mousemove', { movementX: x, movementY: y })
    act?.(t)
    acc += Math.min(1 / fps, 0.1)
    const n = Math.floor(acc / STEP + 1e-6)
    acc -= n * STEP
    for (let i = 0; i < n; i++) {
      if (i === 0) I.poll(STEP * n, P.zoomed)
      else { I.hit.clear(); I.look = [0, 0] }
      s.step(STEP)
    }
  }
  const ok = Math.abs(P.pitch - want) < tol
  if (!ok) bad++
  console.log(ok ? 'ok' : 'NG', name, `${fps} fps`, `上下角 ${P.pitch.toFixed(3)} rad(期待 ${want.toFixed(3)})`)
}
for (const fps of [20, 60, 144, 240]) {
  run('触らない', fps, () => [0, 0], 0)
  run('左右だけ動かす', fps, () => [6, 0], 0)
  run('上へ 100 動かして戻す', fps, (t) => (t < 1 ? [0, -100 / fps] : t < 2 ? [0, 100 / fps] : [0, 0]), 0)
  run('上へ合計 100', fps, (t) => (t < 1 ? [0, -100 / fps] : [0, 0]), 0.21, undefined, 0.02)
  run('飛び値 -900 が混じる', fps, (t) => [0, Math.floor(t * fps) % 20 === 0 ? -900 : 0], 0)
  let k = 0
  run('ライフルを 3 発撃つ', fps, () => [0, 0], 0, (t) => { const q = Math.floor(t / 2); if (q !== k && q < 4) { k = q; send('mousedown', { button: 0 }) } else if (t % 2 > 0.3) send('mouseup', { button: 0 }) })
}
process.exit(bad ? 1 : 0)
