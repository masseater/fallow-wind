import { Pads } from './pads.ts'
export const ACTIONS = ['fire', 'aim', 'run', 'breath', 'crouch', 'prone', 'rifle', 'bow', 'swap', 'glass', 'call', 'wind', 'use', 'journal', 'pause', 'zoomIn', 'zoomOut', 'reload'] as const
export type Action = (typeof ACTIONS)[number]
export type Device = 'keys' | 'pad'
const KEYS: Record<string, Action> = {
  ShiftLeft: 'run', ShiftRight: 'run', Space: 'breath', KeyC: 'crouch', KeyZ: 'prone', Digit1: 'rifle', Digit2: 'bow', KeyX: 'swap', KeyB: 'glass', KeyQ: 'call', KeyF: 'wind', KeyE: 'use', Tab: 'journal', KeyJ: 'journal', Escape: 'pause', KeyP: 'pause', KeyR: 'reload', Equal: 'zoomIn', Minus: 'zoomOut',
}
const PAD: Record<number, Action> = { 0: 'use', 1: 'crouch', 2: 'reload', 3: 'swap', 4: 'glass', 5: 'breath', 6: 'aim', 7: 'fire', 8: 'journal', 9: 'pause', 10: 'run', 11: 'prone', 12: 'zoomIn', 13: 'zoomOut', 14: 'call', 15: 'wind' }
export const GLYPH: Record<Action | 'move' | 'look', [string, string]> = {
  move: ['WASD', 'L'], look: ['マウス', 'R'], fire: ['左クリック', 'RT'], aim: ['右クリック', 'LT'], run: ['Shift', 'L3'], breath: ['Space', 'RB'], crouch: ['C', 'B'], prone: ['Z', 'R3'], rifle: ['1', 'Y'], bow: ['2', 'Y'], swap: ['X', 'Y'], glass: ['B', 'LB'], call: ['Q', '←'], wind: ['F', '→'], use: ['E', 'A'], journal: ['Tab', 'View'], pause: ['Esc', 'Menu'], zoomIn: ['ホイール', '↑'], zoomOut: ['ホイール', '↓'], reload: ['R', 'X'],
}

export class Input {
  down = new Set<Action>()
  hit = new Set<Action>()
  up = new Set<Action>()
  move: [number, number] = [0, 0]
  look: [number, number] = [0, 0]
  device: Device = 'keys'
  sens = 1
  invert = false
  locked = false
  enabled = false
  test: { move?: [number, number]; look?: [number, number]; down?: Action[] } | null = null
  pads = new Pads()
  private skip = 0
  raw = '未使用'
  private sum = { mouse: 0, pad: 0, x: 0, y: 0, big: 0, count: 0, dropped: 0 }
  private keys = new Set<string>()
  private held = new Set<Action>()
  private mouse: [number, number] = [0, 0]
  private wheel = 0
  private el: HTMLElement
  onLock: ((on: boolean) => void) | null = null
  constructor(el: HTMLElement) {
    this.el = el
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab' || (this.enabled && KEYS[e.code])) e.preventDefault()
      if (e.repeat) return
      this.byHand()
      this.keys.add(e.code)
      const a = KEYS[e.code]
      if (a) this.held.add(a)
    })
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code)
      const a = KEYS[e.code]
      if (a) this.held.delete(a)
    })
    window.addEventListener('mousedown', (e) => {
      if (!this.enabled) return
      if (!this.locked) this.lock()
      this.held.add(e.button === 2 ? 'aim' : e.button === 1 ? 'glass' : 'fire')
      this.byHand()
    })
    window.addEventListener('mouseup', (e) => this.held.delete(e.button === 2 ? 'aim' : e.button === 1 ? 'glass' : 'fire'))
    window.addEventListener('contextmenu', (e) => e.preventDefault())
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return
      const m = this.sum
      m.count++
      m.x += e.movementX
      m.y += e.movementY
      m.big = Math.max(m.big, Math.abs(e.movementY))
      if (performance.now() < this.skip || Math.abs(e.movementX) > innerWidth / 3 || Math.abs(e.movementY) > innerHeight / 3) return void m.dropped++
      if (e.movementX || e.movementY) this.byHand()
      this.mouse[0] += e.movementX
      this.mouse[1] += e.movementY
    })
    window.addEventListener('wheel', (e) => (this.wheel += Math.sign(e.deltaY)), { passive: true })
    window.addEventListener('blur', () => {
      this.keys.clear()
      this.held.clear()
    })
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el
      this.mouse = [0, 0]
      this.skip = performance.now() + 80
      this.onLock?.(this.locked)
    })
  }
  lock() {
    const ask = (o?: object) => (this.el.requestPointerLock as unknown as ((o?: object) => Promise<void> | undefined) | undefined)?.call(this.el, o)
    const p = ask({ unadjustedMovement: true })
    if (!p) return void (this.raw = '不明')
    p.then(() => (this.raw = '有効')).catch((e: unknown) => {
      this.raw = `拒否 ${e instanceof DOMException ? e.name : String(e)}`
      if (e instanceof DOMException && e.name === 'NotSupportedError') ask()?.catch?.(() => {})
    })
  }
  take() {
    const s = this.sum
    this.sum = { mouse: 0, pad: 0, x: 0, y: 0, big: 0, count: 0, dropped: 0 }
    return s
  }
  private byHand() {
    this.device = 'keys'
    this.pads.settle()
  }
  unlock() {
    if (document.pointerLockElement) document.exitPointerLock()
  }
  poll(dt: number, zoom: number) {
    const now = new Set<Action>(this.held)
    let mx = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0)
    let my = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0)
    const k = 0.0021 * this.sens * zoom
    let lx = this.mouse[0] * k, ly = this.mouse[1] * k * (this.invert ? -1 : 1)
    this.sum.mouse -= ly
    this.mouse = [0, 0]
    if (this.wheel < 0) now.add('zoomIn')
    if (this.wheel > 0) now.add('zoomOut')
    this.wheel = 0
    const pad = this.pads
    pad.poll(dt)
    if (pad.used) {
      this.device = 'pad'
      const [a, b, c, d] = pad.axes
      mx += a
      my -= b
      lx += c * Math.abs(c) * 3 * dt * this.sens * zoom
      const py = d * Math.abs(d) * 2.2 * dt * this.sens * zoom * (this.invert ? -1 : 1)
      ly += py
      this.sum.pad -= py
      for (const q of pad.buttons) if (PAD[q]) now.add(PAD[q])
    }
    if (this.test) {
      if (this.test.move) [mx, my] = this.test.move
      if (this.test.look) {
        lx = this.test.look[0]
        ly = this.test.look[1]
        this.test.look = [0, 0]
      }
      for (const a of this.test.down ?? []) now.add(a)
    }
    const l = Math.hypot(mx, my)
    this.move = l > 1 ? [mx / l, my / l] : [mx, my]
    this.look = [lx, ly]
    this.hit = new Set([...now].filter((a) => !this.down.has(a)))
    this.up = new Set([...this.down].filter((a) => !now.has(a)))
    this.down = now
  }
  rumble(strong: number, ms: number) {
    if (this.device === 'pad') this.pads.rumble(strong, ms)
  }
}
