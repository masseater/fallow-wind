import type { Bus } from '../core/bus.ts'
import { clamp } from '../core/math.ts'
import { GLYPH, type Action, type Device } from '../player/input.ts'

export type ScreenName = 'title' | 'pause' | 'settings' | 'journal' | 'harvest' | 'bench' | null
export interface Settings { quality: 'low' | 'medium' | 'high' | 'ultra'; sens: number; invert: boolean; fov: number; volume: number; scale: number; auto: boolean; bob: boolean }
export const DEFAULTS: Settings = { quality: 'high', sens: 1, invert: false, fov: 62, volume: 0.8, scale: 1, auto: true, bob: true }

export const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attr: Record<string, unknown> = {}, ...kids: (Node | string | null)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(attr)) {
    if (k === 'class') e.className = String(v)
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener)
    else if (k in e && typeof v !== 'string') (e as unknown as Record<string, unknown>)[k] = v
    else e.setAttribute(k, String(v))
  }
  for (const c of kids) if (c !== null) e.append(c)
  return e
}
const svg = (s: string, box = '0 0 48 48') => {
  const d = document.createElement('div')
  d.innerHTML = `<svg viewBox="${box}" fill="#efece0">${s}</svg>`
  return d.firstElementChild as SVGElement
}
const PRINT = [
  '<path d="M23 6C15 14 13 26 17 38c2 3 5 2 5-2zM25 6c8 8 10 20 6 32-2 3-5 2-5-2z"/>',
  '<path d="M22 4C13 12 10 24 15 35c2 3 6 2 6-2zM26 4c9 8 12 20 7 31-2 3-6 2-6-2z"/><circle cx="14" cy="42" r="3"/><circle cx="34" cy="42" r="3"/>',
  '<path d="M22 8C15 13 13 24 17 33c2 3 5 2 5-2zM26 8c7 5 9 16 5 25-2 3-5 2-5-2z"/><ellipse cx="11" cy="39" rx="2.4" ry="4"/><ellipse cx="37" cy="39" rx="2.4" ry="4"/>',
  '<path d="M24 26c7 0 11 6 10 11-1 4-6 4-10 4s-9 0-10-4c-1-5 3-11 10-11z"/><ellipse cx="11" cy="22" rx="3.6" ry="5.4"/><ellipse cx="19" cy="13" rx="3.7" ry="5.8"/><ellipse cx="29" cy="13" rx="3.7" ry="5.8"/><ellipse cx="37" cy="22" rx="3.6" ry="5.4"/>',
  '<ellipse cx="15" cy="14" rx="4" ry="9"/><ellipse cx="33" cy="14" rx="4" ry="9"/><ellipse cx="22" cy="32" rx="3" ry="5"/><ellipse cx="27" cy="42" rx="3" ry="5"/>',
]
const turn = (e: SVGElement, a: number | null) => {
  if (a !== null) e.style.transform = `rotate(${a}rad)`
  return e
}
const POSE = ['<circle cx="24" cy="8" r="4.5"/><path d="M19 14h10l2 15h-3l-1 16h-6l-1-16h-3z"/>', '<circle cx="28" cy="15" r="4.5"/><path d="M20 21h10l3 11h7v5H27l-3-6-5 7v7h-6v-9l5-9z"/>', '<circle cx="9" cy="31" r="4.5"/><path d="M15 29l20 2 10 4v4H15z"/>']

export class UI {
  root: HTMLElement
  hud: HTMLElement
  screens = new Map<string, HTMLElement>()
  cur: ScreenName = null
  bus: Bus
  el: Record<string, HTMLElement> = {}
  device: Device = 'keys'
  private timers = new Map<string, number>()
  private padT = 0
  private padPrev = new Set<number>()
  onBack: () => void = () => {}
  constructor(bus: Bus) {
    this.bus = bus
    this.root = h('div', { id: 'ui' })
    document.body.append(this.root)
    this.hud = h('div', { id: 'hud', class: 'off' })
    for (const id of ['dot', 'ammo', 'pose', 'tip', 'read', 'hold', 'rangeo', 'windo', 'note']) {
      const e = h('div', { id })
      this.el[id] = e
      this.hud.append(e)
    }
    this.el.hold!.append(svg('<circle cx="24" cy="24" r="20" fill="none" stroke="#efece0" stroke-width="3" pathLength="100" stroke-dasharray="0 100" transform="rotate(-90 24 24)"/>'))
    this.root.append(this.hud)
    for (const n of ['title', 'pause', 'settings', 'journal', 'harvest', 'bench']) {
      const e = h('section', { class: `screen ${n === 'title' || n === 'pause' ? n : `sheet ${n}`}` })
      this.screens.set(n, e)
      this.root.append(e)
    }
    this.root.addEventListener('keydown', (e) => this.nav(e))
    this.root.addEventListener('mouseover', (e) => {
      const b = (e.target as HTMLElement).closest('button')
      if (b && !b.disabled && document.activeElement !== b) {
        b.focus({ preventScroll: true })
        this.bus.emit('ui', { what: 'move' })
      }
    })
  }
  private items() {
    const s = this.cur && this.screens.get(this.cur)
    return s ? [...s.querySelectorAll<HTMLElement>('button:not(:disabled),input,select')] : []
  }
  private nav(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      this.back()
      return
    }
    const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    const t = document.activeElement as HTMLElement
    if (!d || t instanceof HTMLSelectElement) return
    e.preventDefault()
    this.shift(d)
  }
  private shift(d: number) {
    const it = this.items()
    if (!it.length) return
    const i = it.indexOf(document.activeElement as HTMLElement)
    it[(i + d + it.length) % it.length]!.focus()
    this.bus.emit('ui', { what: 'move' })
  }
  back() {
    this.bus.emit('ui', { what: 'back' })
    this.onBack()
  }
  pollPad(dt: number) {
    if (!this.cur) return
    const pad = navigator.getGamepads?.().find((g) => g && g.connected)
    if (!pad) return
    this.padT -= dt
    const now = new Set(pad.buttons.flatMap((b, i) => (b.pressed ? [i] : [])))
    const hit = (i: number) => now.has(i) && !this.padPrev.has(i)
    const y = pad.axes[1] ?? 0
    if (hit(13) || (y > 0.6 && this.padT <= 0)) this.shift(1), (this.padT = 0.25)
    if (hit(12) || (y < -0.6 && this.padT <= 0)) this.shift(-1), (this.padT = 0.25)
    const a = document.activeElement
    if (a instanceof HTMLInputElement && a.type === 'range') {
      if (hit(15)) a.stepUp(), a.dispatchEvent(new Event('input'))
      if (hit(14)) a.stepDown(), a.dispatchEvent(new Event('input'))
    }
    if (hit(0)) (a as HTMLElement | null)?.click?.()
    if (hit(1)) this.back()
    this.padPrev = now
  }
  show(n: ScreenName) {
    for (const [k, e] of this.screens) e.classList.toggle('on', k === n)
    this.cur = n
    this.hud.classList.toggle('off', n !== null)
    if (n) (this.items().find((e) => e.dataset.first) ?? this.items()[0])?.focus({ preventScroll: true })
    else (document.activeElement as HTMLElement | null)?.blur?.()
  }
  menu(list: { label: string; sub?: string; off?: boolean; act: () => void }[]) {
    return h('ul', { class: 'menu' }, ...list.map((m) => h('li', {}, h('button', { disabled: !!m.off, onclick: () => {
      this.bus.emit('ui', { what: 'ok' })
      m.act()
    } }, m.label, m.sub ? h('small', {}, m.sub) : null))))
  }
  flash(id: string, sec: number) {
    const e = this.el[id]!
    e.style.opacity = '1'
    this.timers.set(id, sec)
  }
  drop(id: string) {
    if (this.timers.has(id)) this.timers.set(id, 0.001)
  }
  tick(dt: number) {
    for (const [k, t] of this.timers) {
      if (t - dt <= 0) {
        this.el[k]!.style.opacity = '0'
        this.timers.delete(k)
      } else this.timers.set(k, t - dt)
    }
    this.pollPad(dt)
  }
  tip(a: (Action | 'move' | 'look')[], text: string, sec = 4) {
    const e = this.el.tip!
    const key = a.join() + text + this.device
    if (e.dataset.k !== key) {
      e.dataset.k = key
      e.replaceChildren(...a.map((q) => h('kbd', {}, GLYPH[q][this.device === 'pad' ? 1 : 0])), h('span', {}, text))
    }
    this.flash('tip', sec)
  }
  read(species: number, title: string, line: string, kind: string, rel: number | null) {
    this.el.read!.replaceChildren(kind === 'blood' ? svg('<path d="M24 5c8 12 13 19 13 26a13 13 0 0 1-26 0c0-7 5-14 13-26z" fill="#b2402f"/>') : turn(svg(PRINT[species]!), rel), h('div', {}, h('b', {}, title), h('span', {}, line)))
    this.flash('read', 5)
  }
  note(title: string, line: string) {
    this.el.note!.replaceChildren(h('b', {}, title), line)
    this.flash('note', 5.5)
  }
  ammo(have: number, cap: number, rest: number) {
    const k = `${have}/${cap}/${rest}`
    const e = this.el.ammo!
    if (e.dataset.k === k) return
    e.dataset.k = k
    e.replaceChildren(...Array.from({ length: cap }, (_, i) => h('i', { class: i < have ? '' : 'e' })), h('span', {}, String(rest)))
    this.flash('ammo', 4)
  }
  pose(p: number) {
    const e = this.el.pose!
    if (e.dataset.k === String(p)) return
    e.dataset.k = String(p)
    e.replaceChildren(svg(POSE[p]!))
    this.flash('pose', 2.5)
  }
  wind(rel: number, speed: number) {
    const w = clamp(speed / 7, 0.15, 1)
    this.el.windo!.replaceChildren(svg(`<g transform="rotate(${((rel * 180) / Math.PI).toFixed(0)} 24 24)" fill="none" stroke="#efece0" stroke-width="2.6"><path d="M24 ${40 - 0}V${24 - 16 * w}M${24 - 7} ${24 - 16 * w + 8}L24 ${24 - 16 * w}l7 8"/></g>`))
    this.flash('windo', 3.2)
  }
  hold(t: number) {
    this.el.hold!.style.opacity = t > 0 ? '1' : '0'
    this.el.hold!.querySelector('circle')!.setAttribute('stroke-dasharray', `${t * 100} 100`)
  }
  dot(on: boolean) {
    this.el.dot!.style.opacity = on ? '0.85' : '0'
  }
  range(d: number | null) {
    this.el.rangeo!.style.opacity = d === null ? '0' : '1'
    if (d !== null) this.el.rangeo!.textContent = `${Math.round(d)} m`
  }
}
