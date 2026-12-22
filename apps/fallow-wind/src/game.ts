import * as THREE from 'three/webgpu'
import { Bot } from './bot.ts'
import { Bus } from './core/bus.ts'
import type { Env } from './core/env.ts'
import { Rng, clamp, damp, lerp, smooth, wrapAngle } from './core/math.ts'
import { Sound } from './audio/sound.ts'
import { Input } from './player/input.ts'
import { Recorder } from './player/recorder.ts'
import { Arms } from './render/arms.ts'
import { U } from './render/shared.ts'
import type { ArmsData } from './render/armsdf.ts'
import { Herd, type Seen } from './render/animals.ts'
import { Air, Arrows, Marks } from './render/marks.ts'
import type { Animal } from './sim/animals.ts'
import { GOALS, Session, clockText } from './sim/session.ts'
import type { Hit } from './sim/ballistics.ts'
import { ORGAN, type Record_ } from './sim/score.ts'
import type { Flesh } from './sim/flesh.ts'
import { SPECIES } from './sim/species.ts'
import { store } from './store.ts'
import { TIPS } from './tips.ts'
import { buildAntlers } from './render/antler.ts'
import { drawHarvest } from './ui/harvest.ts'
import { MapView } from './ui/map.ts'
import { GLYPH, type Action } from './player/input.ts'
import { UI, h, type ScreenName, type Settings } from './ui/ui.ts'
import type { View } from './view.ts'
import type { World } from './world/world.ts'

type State = 'title' | 'play' | 'pause' | 'harvest' | 'bench'
const STEP = 1 / 60
interface Bench { t: number; frames: number[]; gpu: number[]; path: [number, number][]; back: string; auto: boolean; look: number; last: number }
export interface BenchResult { average: number; low: number; gpuAverage: number; gpuWorst: number; width: number; height: number; adapter: string; quality: string; frames: number; software: boolean }

export class Game {
  view: View
  world: World
  env: Env
  ui: UI
  input: Input
  s!: Session
  set: Settings
  herd: Herd
  flesh: Map<string, Flesh[]>
  marks!: Marks
  air: Air
  arrows: Arrows
  arms: Arms
  sound: Sound | null = null
  bus = new Bus()
  state: State = 'title'
  map: MapView
  bench: Bench | null = null
  bot: Bot | null = null
  result: BenchResult | null = null
  frames = 0
  private acc = 0
  private prev = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }
  private camY = 0
  private shade = 1
  private fade = 0
  private saveT = 0
  private slow = 1
  private slowT = 0
  private puffT = 0
  private breathS = false
  private windOn = false
  private rng = new Rng(9)
  private shown: Animal | null = null
  private tab = 0
  private from: ScreenName = 'title'
  private titleT = 0
  private startQuality: string
  constructor(view: View, world: World, env: Env, set: Settings, flesh: Map<string, Flesh[]>, arms: ArmsData) {
    this.view = view
    this.world = world
    this.env = env
    this.set = set
    this.startQuality = set.quality
    this.flesh = flesh
    this.ui = new UI(this.bus)
    this.input = new Input(view.r.domElement)
    this.map = new MapView(world)
    this.herd = new Herd(view.tex)
    this.herd.setup(flesh)
    this.herd.onAdd = () => view.sky.csm.updateFrustums()
    this.air = new Air(view.tex)
    this.arms = new Arms(arms, view.hand)
    const M = (k: 'black' | 'steel' | 'fletch') => this.arms.mats.get(k)!
    this.arrows = new Arrows(M('black'), M('steel'), M('fletch'))
    view.scene.add(this.herd.group, this.air.group, this.arrows.group)
    this.apply()
    const wake = () => this.wake()
    addEventListener('pointerdown', wake)
    addEventListener('keydown', wake)
    addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.code !== 'F8') return
      e.preventDefault()
      if (!e.repeat) this.copyLog()
    })
    if (new URLSearchParams(location.search).has('log')) document.body.append((this.watch = h('pre', { id: 'watch' }, '')))
    this.input.onLock = (on) => {
      if (!on && this.state === 'play') this.pause()
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'play') this.pause()
    })
    addEventListener('pagehide', () => this.state !== 'title' && this.state !== 'bench' && this.write())
    this.ui.onBack = () => this.back()
    const save = store.load(world.seed)
    this.adopt(save ? new Session(world, env, this.input).load(save) : new Session(world, env, this.input).begin())
    this.title()
  }
  wake() {
    if (this.sound) {
      const c = this.sound.c as AudioContext
      if (c.state === 'suspended') void c.resume()
      return
    }
    this.sound = new Sound(new AudioContext(), this.world, this.env, this.s.bus)
    this.bus.on('ui', (e) => this.sound!.ui(e.what))
    this.apply()
  }
  adopt(s: Session) {
    this.s = s
    if (this.marks) {
      this.marks.traces = s.traces
      this.marks.last.v = -1
    } else {
      this.marks = new Marks(s.traces, this.view.tex)
      this.view.scene.add(this.marks.group)
    }
    this.sound?.wire(s.bus)
    this.camY = s.player.y
    this.snap()
    const P = s.player
    s.onFound = (f) => this.ui.read(f.species, f.title, f.line, f.kind, f.kind === 'track' ? f.rel : null)
    s.onHarvest = (a, r, hits) => this.harvest(a, r, hits)
    s.onArrow = () => this.ui.ammo(P.arrows, Math.min(12, P.arrows), P.arrows)
    s.onSpot = (a) => this.ui.note(`${SPECIES[a.i.species]!.jp}${a.i.species < 3 ? (a.i.male ? ' 雄' : ' 雌') : ''}`, `およそ ${Math.round(a.i.mass / (a.i.mass > 20 ? 5 : 1)) * (a.i.mass > 20 ? 5 : 1)} kg${a.i.antler ? `、角 ${a.i.antler.points} 本` : ''}`)
    s.bus.on('goal', (g) => this.ui.note(GOALS.find((q) => q.id === g.id)!.text, '達成'))
    s.bus.on('impact', (e) => this.impact(e.x, e.y, e.z, e.what))
    P.onFire = (w) => {
      P.excite = 1
      if (w !== 'rifle') return
      const d = P.dir()
      for (let i = 0; i < 14; i++) this.air.puff(P.x + d[0] * 1.1, P.eyeY - 0.06 + d[1] * 1.1, P.z + d[2] * 1.1, [d[0] * (2 + i * 1.5) + this.rng.gauss() * 1.1, d[1] * (2 + i * 1.5) + this.rng.gauss() * 0.7, d[2] * (2 + i * 1.5) + this.rng.gauss() * 1.1], { life: 0.5 + this.rng.next() * 1.3, r0: 0.05, r1: 0.7 + this.rng.next() * 1.1, a: 0.085, drag: 4 })
    }
  }
  private impact(x: number, y: number, z: number, what: string) {
    const R = this.rng, k = what === 'flesh' ? 2 : 1
    for (let i = 0; i < (what === 'flesh' ? 5 : 10); i++) this.air.puff(x, y + 0.04, z, [R.gauss() * 0.8, what === 'water' ? 3 : R.range(0.4, 2.4), R.gauss() * 0.8], { life: R.range(0.5, 1.4), r0: 0.05, r1: k === 2 ? 0.28 : R.range(0.35, 0.9), a: k === 2 ? 0.3 : 0.4, k: what === 'water' ? 0 : k, drag: 3 })
  }
  apply() {
    const s = this.set
    this.input.sens = s.sens
    this.input.invert = s.invert
    if (this.sound) this.sound.master.gain.value = s.volume
    if (this.s) this.s.player.baseFov = s.fov
    if (Math.abs(this.view.scale - s.scale * this.slow) > 0.01) {
      this.view.scale = s.scale * this.slow
      this.view.resize()
    }
  }
  snap() {
    const P = this.s.player
    this.prev = { x: P.x, y: P.y, z: P.z, yaw: P.yaw, pitch: P.pitch }
  }
  write() {
    this.saveT = 0
    return store.save(this.s.save())
  }

  title() {
    this.state = 'title'
    this.input.enabled = false
    const e = this.ui.screens.get('title')!
    const has = store.load(this.world.seed)
    e.replaceChildren(h('div', { class: 'in' }, h('h1', {}, 'FALLOW WIND'), this.ui.menu([
      ...(has ? [{ label: 'つづきから', sub: `${has.env.day + 1}日目 ${String(Math.floor(has.env.time)).padStart(2, '0')}:${String(Math.floor((has.env.time % 1) * 60)).padStart(2, '0')}、回収 ${has.records.length} 頭`, act: () => this.play() }] : []),
      { label: 'はじめから', act: () => this.fresh() },
      { label: '記録', off: !has?.records.length, act: () => this.journal('title', 2) },
      { label: '設定', act: () => this.settings('title') },
    ])))
    this.ui.show('title')
  }
  fresh() {
    if (this.s.played > 0) this.adopt(new Session(this.world, this.env, this.input).begin())
    this.play()
    this.write()
  }
  play() {
    if (this.state === 'title') {
      this.fade = 0
      this.snap()
      this.camY = this.s.player.y
      this.view.sky.exposure = 0
    }
    this.state = 'play'
    this.s.player.baseFov = this.set.fov
    this.ui.show(null)
    this.input.enabled = true
    this.input.lock()
  }
  pause() {
    if (this.state !== 'play') return
    this.state = 'pause'
    this.input.enabled = false
    this.input.unlock()
    this.write()
    this.menu()
  }
  menu() {
    const e = this.ui.screens.get('pause')!
    e.replaceChildren(h('div', { class: 'in' }, this.ui.menu([
      { label: '続ける', act: () => this.play() },
      { label: '地図と目標', act: () => this.journal('pause', 0) },
      { label: '3 時間休む', sub: clockText(this.env), act: () => {
        this.s.rest(3)
        this.view.update(0.016, true)
        this.fade = 0
        this.write()
        this.play()
      } },
      { label: '設定', act: () => this.settings('pause') },
      { label: 'セーブしてタイトルへ', act: () => {
        this.write()
        this.title()
      } },
    ])))
    this.ui.show('pause')
  }
  rec = new Recorder()
  private watch: HTMLElement | null = null
  copyLog(by?: HTMLElement) {
    const info = (this.view.r.backend as unknown as { device?: { adapterInfo?: GPUAdapterInfo } }).device?.adapterInfo
    const text = this.rec.text(this.input, `画質 ${this.set.quality} 描画倍率 ${this.view.scale.toFixed(2)} GPU ${info ? [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') : '不明'}`)
    const told = (s: string) => {
      if (by) by.textContent = s
      else this.ui.note(s, '直近 30 秒の入力')
    }
    navigator.clipboard.writeText(text).then(() => told('コピーしました'), () => {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
      a.download = 'fallow-wind-log.txt'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 4000)
      told('ファイルに保存しました')
    })
  }
  back() {
    const c = this.ui.cur
    if (c === 'pause' || c === 'harvest') this.leave()
    else if (c === 'journal' || c === 'settings' || c === 'bench') {
      if (c === 'settings') this.closeSettings()
      if (this.from === 'title') this.title()
      else if (this.from === 'pause') this.menu()
      else this.play()
    }
  }
  private leave() {
    if (this.shown) this.shown = null
    this.play()
  }
  private closeSettings() {
    store.saveSettings(this.set)
    if (this.set.quality !== this.startQuality) {
      if (this.from !== 'title') this.write()
      location.reload()
    }
  }
  settings(from: ScreenName) {
    this.from = from
    const s = this.set, e = this.ui.screens.get('settings')!
    const row = (name: string, el: HTMLElement, out?: HTMLElement) => h('label', {}, h('span', {}, name), el, out ?? h('span'))
    const slide = (name: string, k: 'sens' | 'fov' | 'volume' | 'scale', a: number, b: number, st: number, f: (v: number) => string) => {
      const o = h('output', {}, f(s[k]))
      const i = h('input', { type: 'range', min: String(a), max: String(b), step: String(st) }) as HTMLInputElement
      i.value = String(s[k])
      i.addEventListener('input', () => {
        s[k] = Number(i.value)
        o.textContent = f(s[k])
        this.apply()
      })
      return row(name, i, o)
    }
    const tick = (name: string, k: 'invert' | 'bob' | 'auto') => {
      const i = h('input', { type: 'checkbox' }) as HTMLInputElement
      i.checked = s[k]
      i.style.justifySelf = 'start'
      i.addEventListener('change', () => {
        s[k] = i.checked
        if (k === 'auto') this.slow = 1
        this.apply()
      })
      return row(name, i)
    }
    const q = h('select', {}, ...([['low', '低'], ['medium', '中'], ['high', '高'], ['ultra', '最高']] as const).map(([v, t]) => {
      const o = h('option', { value: v }, t)
      if (v === s.quality) o.selected = true
      return o
    }))
    q.addEventListener('change', () => (s.quality = q.value as Settings['quality']))
    const keys: [Action | 'move' | 'look', string][] = [['move', '移動'], ['look', '視点'], ['run', '走る'], ['crouch', 'しゃがむ'], ['prone', '伏せる'], ['aim', '構える'], ['fire', '撃つ'], ['breath', '息を止める'], ['reload', '装填'], ['rifle', 'ライフル'], ['bow', '弓'], ['glass', '双眼鏡'], ['zoomIn', '倍率'], ['call', '鹿笛'], ['wind', '風を見る'], ['use', '調べる、回収'], ['journal', '地図と目標'], ['pause', '一時停止']]
    e.replaceChildren(this.bar(['設定'], 0, () => {}), h('div', { class: 'body' }, h('div', { class: 'set' },
      row('画質', q),
      slide('描画の解像度', 'scale', 0.5, 1, 0.05, (v) => `${Math.round(v * 100)}%`),
      tick('重いときに解像度を下げる', 'auto'),
      slide('視野角', 'fov', 50, 90, 1, (v) => `${v}°`),
      slide('視点の速さ', 'sens', 0.2, 3, 0.05, (v) => v.toFixed(2)),
      tick('上下を反転', 'invert'),
      tick('歩くときの揺れ', 'bob'),
      slide('音量', 'volume', 0, 1, 0.02, (v) => `${Math.round(v * 100)}%`),
      h('div', { class: 'acts' },
        h('button', { onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}) }, '全画面'),
        h('button', { id: 'bench', onclick: () => this.startBench() }, '性能を測る'),
        h('button', { title: 'F8 でもできる', onclick: (e: Event) => this.copyLog(e.currentTarget as HTMLElement) }, '不具合の記録をコピー')),
      h('h2', {}, '操作'),
      h('div', { class: 'keys' }, h('b', {}, ''), h('b', {}, 'キーボードとマウス'), h('b', {}, 'ゲームパッド'), ...keys.flatMap(([k, t]) => [h('b', {}, t), h('span', {}, GLYPH[k][0]), h('span', {}, GLYPH[k][1])])))))
    this.ui.show('settings')
  }
  private bar(tabs: string[], cur: number, f: (i: number) => void) {
    return h('div', { class: 'bar', role: 'tablist' }, ...tabs.map((t, i) => h('button', { role: 'tab', 'aria-selected': String(i === cur), onclick: () => {
      this.bus.emit('ui', { what: 'page' })
      f(i)
    } }, t)), h('button', { class: 'end', onclick: () => this.ui.back() }, '戻る'))
  }
  journal(from: ScreenName, tab: number) {
    this.from = from
    this.tab = tab
    this.s.tips.add('journal')
    const e = this.ui.screens.get('journal')!, S = this.s, P = S.player
    const body = h('div', { class: 'body' })
    e.replaceChildren(this.bar(['地図', '目標', '記録'], tab, (i) => this.journal(from, i)), body)
    if (tab === 0) {
      body.classList.add('map')
      body.append(this.map.c)
      this.map.cx = P.x
      this.map.cz = P.z
      this.map.redraw = () => this.map.draw(P, S.marks, this.env.wind, clockText(this.env))
    } else if (tab === 1) {
      const li = (g: (typeof GOALS)[number]) => {
        const n = S.goals[g.id] ?? 0, done = n >= g.need
        const m = h('span')
        m.innerHTML = `<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1.5" y="1.5" width="15" height="15"/>${done ? '<path d="M4.5 9.5l3 3 6-7" stroke="#d9793a" stroke-width="2.2"/>' : ''}</svg>`
        return h('li', { class: done ? 'done' : '' }, m, h('span', {}, g.text), h('span', {}, g.need > 1 ? `${n} / ${g.need}` : ''))
      }
      body.append(h('div', { class: 'goal' }, h('ul', {}, ...GOALS.map(li))))
    } else {
      const R = S.records
      const best = R.reduce<Record_ | null>((b, r) => (!b || r.score > b.score ? r : b), null)
      body.append(h('div', { class: 'rec' }, R.length ? h('p', {}, `回収 ${R.length} 頭、最高 ${best!.score} 点(${SPECIES[best!.species]!.jp})、歩いた距離 ${(P.walked / 1000).toFixed(1)} km`) : h('p', {}, 'まだ記録がない'),
        R.length ? h('table', {}, h('tr', {}, ...['日時', '種', '重さ', '角', '距離', '部位', '点'].map((t) => h('th', {}, t))), ...R.map((r) => h('tr', {}, ...[r.when, `${SPECIES[r.species]!.jp}${r.male ? ' 雄' : ' 雌'}`, `${r.mass.toFixed(r.mass < 10 ? 1 : 0)} kg`, r.antler ? String(r.antler) : '', `${r.distance.toFixed(0)} m`, ORGAN[r.organ] ?? r.organ, String(r.score)].map((t) => h('td', {}, t))))) : null))
    }
    this.ui.show('journal')
    if (tab === 0) this.map.redraw()
  }
  harvest(a: Animal, r: Record_, hits: Hit[]) {
    this.shown = a
    this.state = 'harvest'
    this.input.enabled = false
    this.input.unlock()
    this.write()
    const e = this.ui.screens.get('harvest')!, s = SPECIES[r.species]!
    const c = h('canvas')
    const rows: [string, string][] = [
      ['重さ', `${r.mass.toFixed(r.mass < 10 ? 1 : 0)} kg`],
      ['年齢', r.age < 1 ? '1 歳未満' : `${Math.floor(r.age)} 歳`],
      ...(r.antler ? [['角', `${r.points} 本、${r.antler} 点`] as [string, string]] : []),
      ['武器', r.weapon === 'bow' ? '弓' : 'ライフル'],
      ['距離', `${r.distance.toFixed(0)} m`],
      ['当たった所', ORGAN[r.organ] ?? r.organ],
      ...(r.bones.length ? [['折れた骨', r.bones.join('、')] as [string, string]] : []),
      ['弾', r.through ? '抜けた' : '体内に残った'],
      ['命中', `${r.shots} 発`],
      ['倒れるまで', r.time < 1 ? '即死' : r.time < 90 ? `${r.time.toFixed(0)} 秒、${r.tracked.toFixed(0)} m` : `${Math.floor(r.time / 60)} 分 ${Math.round(r.time % 60)} 秒、${r.tracked.toFixed(0)} m`],
    ]
    e.replaceChildren(h('div', { class: 'body' }, c, h('div', { class: 'side' },
      h('h1', {}, s.jp), h('p', { class: 'sub' }, `${r.male ? '雄' : '雌'}、${r.when}`),
      h('dl', {}, ...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      h('div', { class: 'sum' }, h('span', {}, '評価'), h('b', {}, String(r.score))),
      r.parts ? h('p', { class: 'sub' }, `当たり所 ${r.parts[0]}、${r.antler ? '角と体格' : '体格'} ${r.parts[1]}、距離 ${r.parts[2]}`) : null,
      this.ui.menu([{ label: '続ける', act: () => this.leave() }]))))
    this.ui.show('harvest')
    const m = this.flesh.get(`${r.species}${r.male ? 'm' : 'f'}`) ?? this.flesh.get(`${r.species}m`)!
    drawHarvest(c, a, a.i.antler ? [m[0]!, buildAntlers(a.i)] : [m[0]!], hits)
  }

  startBench() {
    store.saveSettings(this.set)
    const back = JSON.stringify(this.s.save())
    const S = new Session(this.world, this.env, this.input).begin()
    this.adopt(S)
    this.env.forceWeather = 'clear'
    this.env.time = 8
    this.env.snap()
    const A = S.animals
    const rest = this.world.d.zones.filter((z) => z.kind === 'rest' && z.cover > 0.5 && Math.max(Math.abs(z.x), Math.abs(z.z)) < 1500)
    let path: [number, number][] = [], bestC = -1
    for (const a of rest.slice(0, 14)) for (const b of rest) {
      const d = Math.hypot(a.x - b.x, a.z - b.z)
      if (d < 300 || d > 460) continue
      const p = A.nav.path(a.x, a.z, b.x, b.z, 0.9)
      const c = p.reduce((q, r) => q + this.world.canopy(r[0], r[1]), 0) / Math.max(1, p.length)
      if (p.length > 6 && c > bestC) {
        bestC = c
        path = p
      }
    }
    let run = 0, k = 0
    const herds = A.herds.filter((q) => q.species < 3 && q.members.length > 1)
    for (let i = 1; i < path.length; i++) {
      run += Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1])
      if (run < 34 + k * 52 || !herds[k]) continue
      const q = herds[k++]!, y = Math.atan2(path[i]![0] - path[i - 1]![0], -(path[i]![1] - path[i - 1]![1]))
      q.held = q.moving = true
      q.path = path.slice(i)
      q.members.forEach((m, j) => {
        m.x = path[i]![0] + Math.cos(y) * (4 + j * 1.6) + Math.sin(y) * j * 2
        m.z = path[i]![1] + Math.sin(y) * (4 + j * 1.6) - Math.cos(y) * j * 2
        m.yaw = y
        m.near = false
        m.act = 'move'
      })
    }
    const p0 = path[0]!, p1 = path[1]!
    S.player.place(p0[0], p0[1], Math.atan2(p1[0] - p0[0], -(p1[1] - p0[1])))
    this.snap()
    this.camY = S.player.y
    this.bench = { t: -4, frames: [], gpu: [], path: path.slice(1), back, auto: this.set.auto, look: 0, last: 0 }
    this.slow = 1
    this.set.auto = false
    this.apply()
    this.state = 'bench'
    this.fade = 1
    this.view.update(0.016, true)
    this.ui.show(null)
  }
  private drive() {
    const b = this.bench!, S = this.s, P = S.player
    S.animals.hunter = null
    P.stamina = 1
    while (b.path.length > 1 && Math.hypot(b.path[0]![0] - P.x, b.path[0]![1] - P.z) < 7) b.path.shift()
    const p = b.path[0]!
    const go = Math.atan2(p[0] - P.x, -(p[1] - P.z))
    let n: Animal | null = null, nd = 60
    for (const a of S.animals.list) {
      const d = Math.hypot(a.x - P.x, a.z - P.z)
      if (!a.dead && d < nd && Math.abs(wrapAngle(Math.atan2(a.x - P.x, -(a.z - P.z)) - go)) < 1.1) {
        nd = d
        n = a
      }
    }
    const want = n ? wrapAngle(Math.atan2(n.x - P.x, -(n.z - P.z)) - go) * 0.75 : 0
    b.look = damp(b.look, want, 1.6, STEP)
    const y = wrapAngle(go + b.look - P.yaw)
    this.input.test = { move: [Math.sin(-b.look), Math.cos(b.look)], look: [clamp(y * 0.12, -0.04, 0.04), clamp((P.pitch + 0.05) * 0.1, -0.03, 0.03)], down: ['run'] }
  }
  private async endBench() {
    const b = this.bench!
    this.bench = null
    this.input.test = null
    const f = [...b.frames].sort((x, y) => y - x), g = [...b.gpu].sort((x, y) => y - x)
    const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length)
    const c = this.view.r.domElement
    const info = (await navigator.gpu.requestAdapter().catch(() => null))?.info
    const adapter = info ? [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') : '不明'
    this.result = { average: 1000 / mean(f), low: 1000 / mean(f.slice(0, Math.max(1, Math.ceil(f.length / 100)))), gpuAverage: mean(g), gpuWorst: mean(g.slice(0, Math.max(1, Math.ceil(g.length / 100)))), width: c.width, height: c.height, adapter, quality: this.set.quality, frames: f.length, software: /swiftshader|llvmpipe|software/i.test(adapter) || !!(info as { isFallbackAdapter?: boolean })?.isFallbackAdapter }
    this.env.forceWeather = null
    this.set.auto = b.auto
    this.adopt(new Session(this.world, this.env, this.input).load(JSON.parse(b.back)))
    this.apply()
    const r = this.result, e = this.ui.screens.get('bench')!
    const rows: [string, string][] = [['平均', `${r.average.toFixed(1)} fps`], ['下位 1%', `${r.low.toFixed(1)} fps`], ['描画が終わるまで 平均', `${r.gpuAverage.toFixed(1)} ms`], ['描画が終わるまで 下位 1%', `${r.gpuWorst.toFixed(1)} ms`], ['描画の解像度', `${r.width} × ${r.height}`], ['画質', { low: '低', medium: '中', high: '高', ultra: '最高' }[this.set.quality]], ['GPU', r.adapter], ['フレーム数', String(r.frames)]]
    this.state = 'title'
    this.from = this.from === 'pause' ? 'pause' : 'title'
    if (this.from === 'pause') this.state = 'pause'
    e.replaceChildren(this.bar(['計測結果'], 0, () => {}), h('div', { class: 'body' }, h('div', { class: 'rec' }, h('table', {}, ...rows.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, v)))), h('p', {}, r.software ? 'ソフトウェア描画での値。GPU の性能ではない。' : 'fps は画面の更新回数で頭打ちになる。余力は描画の時間で見る。'), this.ui.menu([{ label: 'もう一度', act: () => this.startBench() }]))))
    this.ui.show('bench')
  }

  sim(n: number) {
    const S = this.s
    for (let i = 0; i < n; i++) {
      if (this.state !== 'play' && this.state !== 'bench') return
      if (this.bench) this.drive()
      if (this.bot) this.bot.update(STEP)
      if (i === 0 || this.bot || this.bench) this.input.poll(STEP * (this.bot || this.bench ? 1 : n), S.player.zoomed)
      else {
        this.input.hit.clear()
        this.input.look = [0, 0]
      }
      if (this.input.hit.has('pause') && this.state === 'play') return this.pause()
      if (this.input.hit.has('journal') && this.state === 'play') {
        this.state = 'pause'
        this.input.enabled = false
        this.input.unlock()
        return this.journal(null, this.tab)
      }
      this.snap()
      S.step(STEP)
      this.motes(STEP)
      this.saveT += STEP
      if (this.bot) this.ui.tick(STEP)
    }
  }
  private motes(dt: number) {
    const S = this.s, P = S.player, R = this.rng, e = this.env
    this.puffT -= dt
    const d = P.dir(), rx = Math.cos(P.yaw), rz = Math.sin(P.yaw)
    if (P.windT > 0 && !this.windOn) {
      const w = { x: 0, z: 0 }
      e.windAt(P.x, P.z, w)
      this.ui.wind(wrapAngle(Math.atan2(w.x, -w.z) - P.yaw), Math.hypot(w.x, w.z))
    }
    this.windOn = P.windT > 0
    if (P.windT > 1 && this.puffT < 0) {
      this.puffT = 0.05
      const q = Math.max(0.35, d[1] * 0 + 0.75)
      this.air.puff(P.x + Math.sin(P.yaw) * q + rx * 0.12, P.eyeY - 0.28, P.z - Math.cos(P.yaw) * q + rz * 0.12, [R.gauss() * 0.06, 0.25, R.gauss() * 0.06], { life: 3.4, r0: 0.03, r1: 0.42, a: 0.34, drag: 1.7 })
    }
    const cold = Math.max(smooth(9.5, 6.5, e.time), smooth(18.5, 20.5, e.time)) * (0.6 + 0.4 * smooth(90, 140, P.heart))
    const out = Math.sin(P.breathT * Math.PI * 2) > 0.2
    if (out && !this.breathS && cold > 0.1 && !P.holding) for (let i = 0; i < 3; i++) this.air.puff(P.x + d[0] * 0.5, P.eyeY - 0.17, P.z + d[2] * 0.5, [d[0] * 0.55 + R.gauss() * 0.05, -0.02, d[2] * 0.55 + R.gauss() * 0.05], { life: 1.5, r0: 0.06, r1: 0.4, a: 0.055 * cold, drag: 2 })
    this.breathS = out
    if (cold > 0.1) for (const a of S.animals.list) {
      if (!a.near || a.dead || a.i.species === 4 || R.next() > dt * (0.3 + 0.9 * a.tired)) continue
      if (Math.hypot(a.x - P.x, a.z - P.z) > 60 / P.zoomed) continue
      a.rig.solve()
      const m = a.rig.boneWorld(5, a.s.j.muzzle)
      for (let i = 0; i < 3; i++) this.air.puff(m[0], m[1], m[2], [Math.sin(a.yaw) * 0.6 + R.gauss() * 0.06, -0.06, -Math.cos(a.yaw) * 0.6 + R.gauss() * 0.06], { life: 1.4, r0: 0.05, r1: 0.42, a: 0.13 * cold, drag: 2 })
    }
  }
  private hud(dt: number) {
    const S = this.s, P = S.player, U = this.ui
    U.device = this.input.device
    U.pose(P.stance)
    if (P.weapon === 'rifle') U.ammo(P.rounds, 5, P.reserve)
    else U.ammo(Math.min(12, P.arrows), Math.min(12, P.arrows), P.arrows)
    U.hold(S.hold)
    const t = S.target
    U.dot(!!t && P.aim < 0.2)
    U.range(P.glass > 0.8 ? S.range() : null)
    if (P.aim > 0.3 || P.glass > 0.3) U.drop('read')
    if (P.aim > 0.3) U.drop('note')
    if (t?.kind === 'corpse') U.tip(['use'], '回収', 0.25)
    else if (t?.kind === 'arrow') U.tip(['use'], '拾う', 0.25)
    else {
      let near = 1e9
      for (const a of S.animals.list) if (a.near && !a.dead && a.i.species !== 4) near = Math.min(near, Math.hypot(a.x - P.x, a.z - P.z))
      for (const q of TIPS) {
        if (S.tips.has(q.id) && q.id !== 'journal') continue
        if (q.done(S)) {
          S.tips.add(q.id)
          continue
        }
        if (q.when(S, near)) {
          U.tip(q.keys, q.text, 0.25)
          break
        }
      }
    }
    if (this.saveT > 180 || (this.saveT > 90 && P.speed < 0.1 && P.aim < 0.1)) this.write()
    void dt
  }
  camera(dt: number) {
    const V = this.view, P = this.s.player, C = V.cam, sky = V.sky
    if (this.state === 'title') {
      this.titleT += dt
      const L = TITLE
      const a = L.yaw + Math.sin(this.titleT * 0.05) * 0.035
      C.position.set(L.x, this.world.heightAt(L.x, L.z) + L.h, L.z)
      C.rotation.set(L.pitch, -a, 0, 'YXZ')
      V.setFov(L.fov)
      sky.uScope.value = sky.uBlur.value = sky.uFocus.value = 0
      V.hand.visible = false
      return
    }
    const k = this.state === 'play' || this.state === 'bench' ? clamp(this.acc / STEP) : 1
    const p = this.prev
    const x = lerp(p.x, P.x, k), z = lerp(p.z, P.z, k), y = lerp(p.y, P.y, k)
    this.camY = y
    const yaw = p.yaw + wrapAngle(P.yaw - p.yaw) * k, pitch = lerp(p.pitch, P.pitch, k)
    const b = this.set.bob ? 1 : 0
    C.position.set(x + Math.cos(yaw) * P.bob[0] * 1.7 * b, y + P.eye + P.bob[1] * 2 * b, z + Math.sin(yaw) * P.bob[0] * 1.7 * b)
    C.rotation.set(pitch + P.sway[1] + P.recoil * P.recoil * 0.035, -(yaw + P.sway[0]), P.bob[0] * 0.25 * b, 'YXZ')
    V.setFov(P.fov)
    const scoped = P.scope > 0.3, glass = P.glass > 0.55
    sky.uScope.value = glass ? 2 : scoped ? 1 : 0
    sky.uScopeShift.value.set(clamp(-P.turn[0] * 0.09, -0.045, 0.045), clamp(P.turn[1] * 0.09, -0.045, 0.045) - P.recoil * 0.16)
    sky.uBlur.value = Math.max(scoped ? 0 : smooth(0.05, 0.3, P.scope), glass ? smooth(0.95, 0.56, P.glass) : 0, scoped ? smooth(0.7, 0.3, P.scope) : 0)
    sky.uFocus.value = damp(sky.uFocus.value as number, P.holding ? 0.8 : 0, 4, dt)
    this.shade = damp(this.shade, this.s.shade, 3, dt)
    V.hand.visible = !glass
    this.arms.update(dt, { weapon: P.weapon, aim: P.aim, scope: scoped ? 1 : 0, bolt: P.bolt, draw: P.draw, nocked: P.arrows > 0 && P.cool <= 0, lower: P.lower, sway: [0, 0], bob: P.bob, recoil: P.recoil, turn: P.turn, shade: this.shade }, C.quaternion)
  }
  draw(dt: number, full = false) {
    const V = this.view, S = this.s, P = S.player
    this.camera(dt)
    const eye = V.cam.position
    const seen: Seen[] = []
    for (const a of S.animals.list) {
      if (!a.near || (a.collected && a !== this.shown)) continue
      a.rig.solve()
      const w = a.wounds[0]
      seen.push({ id: a.id, rig: a.rig, indiv: a.i, lid: a.act === 'sleep' ? 1 : a.dead ? 0.35 : 0, wound: w ? [...w.at, 0.05] : [0, 0, 0, 0] })
    }
    const pr = V.grass.press
    const near = S.animals.list.filter((a) => a.near && !a.collected).map((a) => ({ a, d: Math.hypot(a.x - eye.x, a.z - eye.z) })).sort((p, q) => p.d - q.d)
    for (let i = 0; i < 12; i++) {
      if (i === 0 && this.state !== 'title') pr[0]!.set(P.x, P.z, P.stance === 2 ? 2 : 1.25, 1)
      else {
        const n = near[i - 1]
        if (n) pr[i]!.set(n.a.x, n.a.z, n.a.s.j.head[1] * n.a.i.scale * (n.a.dead || n.a.rig.lie > 0.4 ? 0.95 : 0.4), n.a.dead || n.a.rig.lie > 0.4 ? 1 : 0.6)
        else pr[i]!.set(0, 0, 0.01, 0)
      }
    }
    V.cam.getWorldDirection(U.fwd.value as THREE.Vector3)
    U.part.value = this.state === 'title' ? 0 : Math.max(smooth(0.2, 0.9, P.aim), smooth(0.3, 0.9, P.glass))
    this.herd.update(seen, V.cam, eye)
    this.air.update(dt, (x, z, o) => this.env.windAt(x, z, o))
    this.arrows.update(S.guns.shots, (id) => {
      const a = S.animals.list.find((q) => q.id === id)
      return a && a.near && !a.collected ? a.rig : null
    })
    V.update(dt, full)
    this.marks.update(eye, dt, V.sky.uScope.value ? 4 : 1)
    this.fade = Math.min(1, this.fade + dt * 0.8)
    V.sky.uFade.value = smooth(0, 1, this.fade)
    V.render()
    this.frames++
  }
  frame(dt: number, full = false) {
    const live = this.state === 'play' || this.state === 'bench'
    if (live) {
      this.acc += Math.min(dt, 0.1)
      const n = Math.floor(this.acc / STEP + 1e-6)
      this.acc -= n * STEP
      this.sim(n)
    } else if (this.state === 'title' && this.ui.cur === 'title') {
      this.env.update(dt)
      this.s.animals.hunter = null
      this.s.animals.update(Math.min(dt, 0.05), { x: TITLE.x, z: TITLE.z, range: 260 })
    }
    if (this.state === 'play') this.hud(dt)
    this.ui.tick(dt)
    if (live) this.rec.tick(dt, this.state, this.s.player, this.input)
    if (this.watch) this.watch.textContent = `F8 で記録をコピー\n${this.rec.line()}`
    const P = this.s.player
    this.sound?.update(dt, { x: this.view.cam.position.x, y: this.view.cam.position.y, z: this.view.cam.position.z, yaw: P.yaw, pitch: P.pitch }, live ? { heart: P.heart, aim: P.aim, holding: P.holding, breath: P.breathT, speed: P.speed, winded: P.winded } : { heart: 60, aim: 0, holding: false, breath: 0.6, speed: 0, winded: 0 })
    this.draw(dt, full)
    if (this.bench) this.clock(dt)
    else if (this.state === 'play' && this.set.auto) this.adapt(dt)
  }
  private clock(dt: number) {
    const b = this.bench!, t = performance.now(), took = b.last ? t - b.last : dt * 1000
    b.last = t
    b.t += took / 1000
    if (b.t < 0) return
    b.frames.push(took)
    void (this.view.r.backend as unknown as { device: GPUDevice }).device.queue.onSubmittedWorkDone().then(() => b.gpu.push(performance.now() - t))
    if (b.t > 60 || Math.hypot(b.path.at(-1)![0] - this.s.player.x, b.path.at(-1)![1] - this.s.player.z) < 10) void this.endBench()
  }
  private avg = 16
  private adapt(dt: number) {
    this.avg = damp(this.avg, dt * 1000, 1.5, dt)
    this.slowT += dt
    if (this.slowT < 4) return
    const s = this.slow
    if (this.avg > 19.5 && s > 0.6) this.slow = Math.max(0.6, s - 0.1)
    else return
    this.slowT = 0
    this.apply()
  }
  run() {
    let last = performance.now()
    this.view.r.setAnimationLoop((t: number) => {
      const dt = clamp((t - last) / 1000, 0.0005, 0.25)
      last = t
      this.frame(dt)
    })
  }
}
export const TITLE = { x: 50, z: -40, yaw: 2.6, h: 1.7, pitch: 0.02, fov: 48 }
