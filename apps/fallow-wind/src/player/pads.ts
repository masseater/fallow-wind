export interface PadLike { index: number; connected: boolean; mapping: string; axes: readonly number[]; buttons: readonly { pressed: boolean; value: number }[] }
interface Axis { raw: number; rest: number; still: number; age: number }
const DEAD = 0.16
export class Pads {
  axes: [number, number, number, number] = [0, 0, 0, 0]
  buttons = new Set<number>()
  used = false
  private known = new Map<number, Axis[]>()
  private source: () => (PadLike | null)[]
  constructor(source: () => (PadLike | null)[] = () => navigator.getGamepads?.() ?? []) {
    this.source = source
  }
  poll(dt: number) {
    const out: [number, number, number, number] = [0, 0, 0, 0]
    this.buttons = new Set()
    const live = new Set<number>()
    for (const g of this.source()) {
      if (!g || !g.connected || g.mapping !== 'standard' || g.axes.length < 4) continue
      live.add(g.index)
      let a = this.known.get(g.index)
      if (!a) this.known.set(g.index, (a = g.axes.slice(0, 4).map((v) => ({ raw: v, rest: Math.abs(v) < DEAD ? 0 : v, still: 0, age: 0 }))))
      a.forEach((s, i) => {
        const v = g.axes[i] ?? 0
        s.still = Math.abs(v - s.raw) < 0.004 ? s.still + dt : 0
        s.raw = v
        s.age += dt
        if (Math.abs(v) < DEAD) s.rest = 0
        else if (s.age < 0.8) s.rest = v
        else if (Math.abs(v) < 0.5 && s.still > 2) s.rest = v
        const q = v - s.rest, m = Math.abs(q)
        if (m > DEAD) out[i]! += (Math.min(1, (m - DEAD) / (1 - DEAD))) * Math.sign(q)
      })
      g.buttons.forEach((b, i) => (b.pressed || b.value > 0.4) && this.buttons.add(i))
    }
    for (const k of this.known.keys()) if (!live.has(k)) this.known.delete(k)
    this.axes = out.map((v) => Math.max(-1, Math.min(1, v))) as [number, number, number, number]
    this.used = this.buttons.size > 0 || this.axes.some((v) => v !== 0)
  }
  settle() {
    for (const a of this.known.values()) for (const s of a) if (s.still > 0.3) s.rest = Math.abs(s.raw) < DEAD ? 0 : s.raw
  }
  rumble(strong: number, ms: number) {
    for (const g of this.source()) if (g && this.known.has(g.index)) (g as unknown as { vibrationActuator?: { playEffect: (t: string, o: object) => Promise<unknown> } }).vibrationActuator?.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: strong * 0.6 }).catch(() => {})
  }
}
