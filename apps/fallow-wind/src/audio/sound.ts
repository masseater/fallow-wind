import type { Bus } from '../core/bus.ts'
import type { Env } from '../core/env.ts'
import { Rng, clamp, lerp, smooth } from '../core/math.ts'
import type { Ground, World } from '../world/world.ts'

interface Ear { x: number; y: number; z: number; yaw: number; pitch: number }
type Out = { node: AudioNode; t: number }

export class Sound {
  c: BaseAudioContext
  master: GainNode
  sfx: GainNode
  amb: GainNode
  wetIn: GainNode
  white: AudioBuffer
  pink: AudioBuffer
  rng = new Rng(17)
  world: World
  env: Env
  ear: Ear = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }
  bed: Record<'wind' | 'leaf' | 'grass' | 'rain' | 'drip' | 'stream' | 'cricket' | 'breath', { g: GainNode; f?: BiquadFilterNode; p?: AudioParam; pan?: PannerNode }>
  birdT = 2
  beatT = 0
  waterT = 0
  water: { x: number; z: number; d: number } | null = null
  live = 0
  constructor(c: BaseAudioContext, world: World, env: Env, bus: Bus) {
    this.c = c
    this.world = world
    this.env = env
    const comp = c.createDynamicsCompressor()
    comp.threshold.value = -14
    comp.ratio.value = 5
    comp.attack.value = 0.002
    comp.release.value = 0.22
    this.master = c.createGain()
    this.master.gain.value = 0.8
    const soft = c.createWaveShaper(), N = 2049
    soft.curve = new Float32Array(N).map((_, i) => {
      const x = (i / (N - 1)) * 2 - 1, a = Math.abs(x) * 2
      return Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.36 * Math.tanh((a - 0.6) / 0.36))
    })
    const half = c.createGain()
    half.gain.value = 0.5
    this.master.connect(comp).connect(half).connect(soft).connect(c.destination)
    this.sfx = c.createGain()
    this.amb = c.createGain()
    this.sfx.connect(this.master)
    this.amb.connect(this.master)
    this.white = this.noise(3, false)
    this.pink = this.noise(6, true)
    const rev = c.createConvolver()
    rev.buffer = this.impulse()
    this.wetIn = c.createGain()
    const rg = c.createGain()
    rg.gain.value = 0.8
    this.wetIn.connect(rev).connect(rg).connect(this.master)
    const loop = (buf: AudioBuffer, type: BiquadFilterType, f: number, q: number, off: number) => {
      const s = c.createBufferSource()
      s.buffer = buf
      s.loop = true
      const b = c.createBiquadFilter()
      b.type = type
      b.frequency.value = f
      b.Q.value = q
      const g = c.createGain()
      g.gain.value = 0
      s.connect(b).connect(g).connect(this.amb)
      s.start(0, off)
      return { g, f: b }
    }
    const cr = c.createBufferSource()
    cr.buffer = this.crickets()
    cr.loop = true
    const cg = c.createGain()
    cg.gain.value = 0
    cr.connect(cg).connect(this.amb)
    cr.start()
    const st = loop(this.white, 'bandpass', 900, 0.5, 0.7)
    st.g.disconnect()
    const sp = this.panner(0, 0, 0, 5)
    st.g.connect(sp).connect(this.amb)
    this.bed = { wind: loop(this.pink, 'lowpass', 320, 0.4, 0), leaf: loop(this.white, 'bandpass', 3400, 0.5, 1), grass: loop(this.pink, 'highpass', 2200, 0.3, 2), rain: loop(this.white, 'highpass', 1500, 0.2, 0.3), drip: loop(this.rainBuf(), 'lowpass', 5200, 0.2, 0), stream: { ...st, pan: sp }, cricket: { g: cg }, breath: loop(this.pink, 'bandpass', 900, 0.9, 3) }
    this.wire(bus)
  }
  private noise(sec: number, pink: boolean) {
    const n = Math.floor(this.c.sampleRate * sec)
    const b = this.c.createBuffer(1, n, this.c.sampleRate), d = b.getChannelData(0)
    let a = 0, e = 0, f = 0
    for (let i = 0; i < n; i++) {
      const w = this.rng.next() * 2 - 1
      if (pink) {
        a = 0.997 * a + w * 0.0555
        e = 0.96 * e + w * 0.12
        f = 0.6 * f + w * 0.18
        d[i] = (a + e + f + w * 0.05) * 0.75
      } else d[i] = w * 0.6
    }
    const m = Math.floor(this.c.sampleRate * 0.05)
    for (let i = 0; i < m; i++) d[n - m + i] = lerp(d[n - m + i]!, d[i]!, i / m)
    return b
  }
  private impulse() {
    const sr = this.c.sampleRate, n = Math.floor(sr * 3.4)
    const b = this.c.createBuffer(2, n, sr)
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch)
      let lp = 0
      for (let i = 0; i < n; i++) {
        const t = i / sr
        const k = lerp(0.55, 0.035, clamp(t / 2.2))
        lp += (this.rng.next() * 2 - 1 - lp) * k
        d[i] = lp * (0.5 * Math.exp(-t * 6.5) + 0.32 * Math.exp(-t * 1.9) * smooth(0.02, 0.35, t)) * (1 + 0.5 * Math.sin(t * 13 + ch))
      }
      for (let q = 0; q < 26; q++) {
        const at = Math.floor(sr * (0.012 + 0.23 * this.rng.next() ** 1.6))
        for (let k = 0; k < 40; k++) if (at + k < n) d[at + k]! += (this.rng.next() * 2 - 1) * 0.35 * Math.exp(-k / 12)
      }
    }
    return b
  }
  private crickets() {
    const sr = this.c.sampleRate, n = sr * 5
    const b = this.c.createBuffer(2, n, sr)
    for (let v = 0; v < 7; v++) {
      const f = 3900 + v * 210 + this.rng.next() * 90, rate = 2.1 + this.rng.next() * 0.9, pan = this.rng.next(), ph = this.rng.next() * 3, a = 0.02 + this.rng.next() * 0.03
      for (let i = 0; i < n; i++) {
        const t = i / sr
        const p = ((t + ph) * rate) % 1
        const e = p < 0.34 ? Math.pow(Math.max(0, Math.sin(p * 88)), 2) * Math.sin((p / 0.34) * Math.PI) : 0
        const s = Math.sin(2 * Math.PI * f * t) * e * a * Math.min(1, i / 2000, (n - i) / 2000)
        b.getChannelData(0)[i]! += s * (1 - pan)
        b.getChannelData(1)[i]! += s * pan
      }
    }
    return b
  }
  private rainBuf() {
    const sr = this.c.sampleRate, n = sr * 4
    const b = this.c.createBuffer(2, n, sr)
    for (let k = 0; k < 1500; k++) {
      const at = Math.floor(this.rng.next() * (n - 900)), f = 900 + this.rng.next() * 3800, a = 0.02 + 0.14 * this.rng.next() ** 4, p = this.rng.next()
      for (let i = 0; i < 700; i++) {
        const t = i / sr
        const s = Math.sin(2 * Math.PI * f * t * (1 + t * 9)) * Math.exp(-t * 190) * a
        b.getChannelData(0)[at + i]! += s * (1 - p)
        b.getChannelData(1)[at + i]! += s * p
      }
    }
    return b
  }
  private panner(x: number, y: number, z: number, ref = 2) {
    const p = this.c.createPanner()
    p.panningModel = 'HRTF'
    p.distanceModel = 'inverse'
    p.refDistance = ref
    p.rolloffFactor = 1
    p.maxDistance = 3000
    p.positionX.value = x
    p.positionY.value = y
    p.positionZ.value = z
    return p
  }
  private at(x: number, y: number, z: number, gain: number, ref = 2, wet = 0.25, life = 4): Out {
    const c = this.c
    const d = Math.hypot(x - this.ear.x, y - this.ear.y, z - this.ear.z)
    const g = c.createGain()
    g.gain.value = gain
    const f = c.createBiquadFilter()
    f.type = 'lowpass'
    const cover = this.world.canopy((x + this.ear.x) / 2, (z + this.ear.z) / 2)
    f.frequency.value = clamp(19000 * Math.exp(-d / (380 - 170 * cover)), 260, 19000)
    const p = this.panner(x, y, z, ref)
    g.connect(f).connect(p).connect(this.sfx)
    const w = c.createGain()
    w.gain.value = wet * (ref / (ref + d * 0.35))
    f.connect(w).connect(this.wetIn)
    this.live++
    if (c instanceof AudioContext) setTimeout(() => {
      p.disconnect()
      w.disconnect()
      f.disconnect()
      g.disconnect()
      this.live--
    }, (life + d / 343) * 1000)
    return { node: g, t: c.currentTime + d / 343 }
  }
  private here(gain: number, wet = 0.1): Out {
    const g = this.c.createGain()
    g.gain.value = gain
    g.connect(this.sfx)
    const w = this.c.createGain()
    w.gain.value = wet
    g.connect(w).connect(this.wetIn)
    if (this.c instanceof AudioContext) setTimeout(() => {
      g.disconnect()
      w.disconnect()
    }, 4000)
    return { node: g, t: this.c.currentTime }
  }
  wire(bus: Bus) {
    bus.on('step', (e) => this.step(e.x, e.y, e.z, e.ground, e.who === 'player' ? e.loud : e.loud * 0.7, e.heavy, e.who === 'player'))
    bus.on('shot', (e) => (e.weapon === 'rifle' ? this.gun(e.x, e.y, e.z) : this.bow()))
    bus.on('impact', (e) => this.impact(e.x, e.y, e.z, e.what))
    bus.on('call', (e) => this.call(e.kind, e.x, e.y, e.z, e.loud, e.size))
    bus.on('handle', (e) => this.handle(e.what))
    bus.on('ui', (e) => this.ui(e.what))
    bus.on('goal', () => this.chime())
  }
  burst(o: Out, at: number, a: number, dur: number, type: BiquadFilterType, f: number, q = 0.7, f2 = f, attack = 0.002, buf = this.white) {
    const c = this.c
    const s = c.createBufferSource()
    s.buffer = buf
    const b = c.createBiquadFilter()
    b.type = type
    b.Q.value = q
    const t = o.t + at
    b.frequency.setValueAtTime(f, t)
    b.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur)
    const g = c.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(a, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    s.connect(b).connect(g).connect(o.node)
    s.start(t, this.rng.next() * (buf.duration - dur - 0.1))
    s.stop(t + dur + 0.02)
  }
  tone(o: Out, at: number, a: number, dur: number, f: number, f2: number, type: OscillatorType = 'sine', attack = 0.004, via?: BiquadFilterNode) {
    const c = this.c
    const s = c.createOscillator()
    s.type = type
    const t = o.t + at
    s.frequency.setValueAtTime(f, t)
    s.frequency.exponentialRampToValueAtTime(Math.max(10, f2), t + dur)
    const g = c.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(a, t + attack)
    g.gain.setValueAtTime(a, t + Math.max(attack, dur * 0.35))
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    if (via) s.connect(g).connect(via)
    else s.connect(g).connect(o.node)
    s.start(t)
    s.stop(t + dur + 0.02)
    return s
  }
  step(x: number, y: number, z: number, g: Ground, loud: number, heavy: number, own: boolean) {
    if (!own && this.live > 26) return
    const R = this.rng
    const o = own ? this.here(clamp(loud * 1.1, 0.04, 1.5), 0.04) : this.at(x, y, z, clamp(loud * 2.2 * Math.sqrt(heavy), 0.05, 1.4), 2.2, 0.12, 1.2)
    const wet = this.env.wet
    const v = R.range(0.8, 1.15)
    this.burst(o, 0, 0.32 * v, 0.09, 'lowpass', 190 * v, 0.8, 70, 0.004)
    if (g === 'needle' || g === 'grass') {
      const n = g === 'needle' ? 6 : 4
      for (let i = 0; i < n; i++) this.burst(o, R.next() * 0.11, R.range(0.05, 0.17) * (1 - 0.45 * wet), R.range(0.015, 0.05), 'bandpass', R.range(1700, 5200), 1.1)
      this.burst(o, 0.01, 0.12 * (g === 'grass' ? 1.4 : 1), 0.16, 'bandpass', g === 'grass' ? 3300 : 2100, 0.5, 1500, 0.03)
      if (g === 'needle' && R.next() < 0.13) this.burst(o, 0.03, 0.5, 0.028, 'bandpass', R.range(1100, 2400), 2.4)
    } else if (g === 'moss') this.burst(o, 0, 0.13, 0.15, 'lowpass', 900, 0.4, 350, 0.02)
    else if (g === 'mud') {
      this.burst(o, 0.02, 0.24, 0.16, 'bandpass', 620, 1.6, 260, 0.03)
      this.burst(o, 0.16, 0.12, 0.07, 'bandpass', 420, 3, 1300, 0.012)
    } else if (g === 'gravel') for (let i = 0; i < 9; i++) this.burst(o, R.next() * 0.13, R.range(0.08, 0.3), R.range(0.01, 0.035), 'bandpass', R.range(1900, 6400), 1.8)
    else if (g === 'rock') {
      this.burst(o, 0, 0.3, 0.035, 'bandpass', 1500, 1.1)
      this.burst(o, 0.05, 0.08, 0.07, 'bandpass', 3400, 0.8)
    } else {
      this.burst(o, 0, 0.4, 0.26, 'bandpass', 850, 0.7, 2100, 0.02)
      for (let i = 0; i < 5; i++) this.tone(o, 0.06 + R.next() * 0.22, 0.05, 0.05, R.range(500, 1300), R.range(1100, 2300))
    }
  }
  private gun(x: number, y: number, z: number) {
    const near = Math.hypot(x - this.ear.x, z - this.ear.z) < 4
    const o = near ? this.here(1, 0.9) : this.at(x, y, z, 5, 30, 1, 6)
    this.burst(o, 0, 1.7, 0.055, 'highpass', 900, 0.4, 500, 0.0006)
    this.burst(o, 0, 1.9, 0.2, 'lowpass', 2600, 0.6, 180, 0.0008)
    this.burst(o, 0.004, 1.5, 0.5, 'lowpass', 420, 0.5, 60, 0.002, this.pink)
    this.tone(o, 0, 1.1, 0.28, 118, 38, 'sine', 0.002)
    const c = this.c
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + 0.3
      let best = 0, bd = 0
      for (let d = 160; d < 1500; d += 90) {
        const h = this.world.heightAt(clamp(x + Math.sin(a) * d, -2040, 2040), clamp(z - Math.cos(a) * d, -2040, 2040))
        const e = (h - y) / d
        if (e > best) {
          best = e
          bd = d
        }
      }
      const forest = this.world.canopy(clamp(x + Math.sin(a) * 150, -2000, 2000), clamp(z - Math.cos(a) * 150, -2000, 2000))
      if (best < 0.03) {
        bd = 260 + k * 60
        best = 0.02 + forest * 0.05
      }
      const p = this.panner(this.ear.x + Math.sin(a) * 40, this.ear.y, this.ear.z - Math.cos(a) * 40, 40)
      const f = c.createBiquadFilter()
      f.type = 'lowpass'
      f.frequency.value = clamp(3600 * Math.exp(-bd / 520), 260, 3000)
      const g = c.createGain()
      g.gain.value = clamp(0.3 + best * 4) * Math.pow(170 / (bd + 90), 0.9) * 0.75
      g.connect(f).connect(p).connect(this.sfx)
      const w = c.createGain()
      w.gain.value = 0.4
      f.connect(w).connect(this.wetIn)
      const e: Out = { node: g, t: c.currentTime + (bd * 2) / 343 }
      this.burst(e, 0, 1, 0.5, 'lowpass', 1500, 0.4, 160, 0.03, this.pink)
      this.burst(e, 0.09, 0.6, 0.8, 'lowpass', 700, 0.4, 110, 0.09, this.pink)
      if (c instanceof AudioContext) setTimeout(() => p.disconnect(), 13000)
    }
  }
  private bow() {
    const o = this.here(0.9, 0.12)
    this.tone(o, 0, 0.34, 0.16, 168, 96, 'triangle', 0.001)
    this.tone(o, 0, 0.14, 0.09, 392, 250, 'triangle', 0.001)
    this.burst(o, 0, 0.4, 0.05, 'bandpass', 1300, 0.9)
    this.burst(o, 0.02, 0.16, 0.3, 'bandpass', 2600, 1.4, 900, 0.02)
  }
  private impact(x: number, y: number, z: number, what: string) {
    const o = this.at(x, y, z, 1.5, 7, 0.4, 2)
    if (what === 'flesh') {
      this.burst(o, 0, 1, 0.12, 'lowpass', 620, 0.8, 130, 0.001)
      this.tone(o, 0, 0.7, 0.13, 135, 62)
      this.burst(o, 0, 0.35, 0.03, 'bandpass', 1500, 0.9)
    } else if (what === 'tree') {
      this.burst(o, 0, 1, 0.05, 'bandpass', 820, 2.2)
      this.tone(o, 0, 0.5, 0.09, 310, 220, 'triangle')
    } else if (what === 'water') this.burst(o, 0, 0.8, 0.4, 'bandpass', 700, 0.6, 2300, 0.01)
    else {
      this.burst(o, 0, 0.9, 0.12, 'lowpass', 850, 0.7, 170, 0.001)
      for (let i = 0; i < 6; i++) this.burst(o, 0.03 + this.rng.next() * 0.25, 0.12, 0.03, 'bandpass', this.rng.range(1500, 4000), 1.5)
    }
  }
  private voice(o: Out, at: number, dur: number, f0: number, f1: number, a: number, forms: [number, number, number][], type: OscillatorType = 'sawtooth', rough = 0, attack = 0.03) {
    const c = this.c, t = o.t + at
    const s = c.createOscillator()
    s.type = type
    s.frequency.setValueAtTime(f0, t)
    s.frequency.linearRampToValueAtTime(f1, t + dur)
    const e = c.createGain()
    e.gain.setValueAtTime(0, t)
    e.gain.linearRampToValueAtTime(a, t + attack)
    e.gain.setValueAtTime(a, t + dur * 0.6)
    e.gain.linearRampToValueAtTime(0, t + dur)
    if (rough) {
      const l = c.createOscillator(), lg = c.createGain()
      l.frequency.value = rough
      lg.gain.value = a * 0.55
      l.connect(lg).connect(e.gain)
      l.start(t)
      l.stop(t + dur)
    }
    s.connect(e)
    for (const [f, q, g] of forms) {
      const b = c.createBiquadFilter()
      b.type = 'bandpass'
      b.frequency.value = f
      b.Q.value = q
      const h = c.createGain()
      h.gain.value = g
      e.connect(b).connect(h).connect(o.node)
    }
    s.start(t)
    s.stop(t + dur + 0.02)
    return s
  }
  call(kind: string, x: number, y: number, z: number, loud: number, size: number) {
    const own = Math.hypot(x - this.ear.x, z - this.ear.z) < 1.2
    const o = own ? this.here(0.8, 0.3) : this.at(x, y || this.world.heightAt(x, z) + 1, z, loud * 2.4, kind === 'howl' ? 60 : 9, 0.5, kind === 'howl' ? 9 : 4)
    const p = 1 / clamp(size, 0.5, 1.2), R = this.rng
    if (kind === 'snort') {
      this.burst(o, 0, 1.3, 0.34, 'bandpass', 1500 * p, 0.8, 850, 0.008)
      this.burst(o, 0.02, 0.8, 0.3, 'bandpass', 3100 * p, 1.4, 2100, 0.012)
      this.voice(o, 0, 0.26, 640 * p, 420 * p, 0.16, [[1100, 2, 1], [2400, 3, 0.6]], 'sawtooth', 44, 0.01)
    } else if (kind === 'grunt') {
      const low = size > 1.02 && !own ? 0.75 : 1
      this.voice(o, 0, own ? 0.75 : 0.5, 92 * p * low, 78 * p * low, 0.95, [[330, 3, 1], [760, 4, 0.8], [1500, 5, 0.25]], 'sawtooth', 27, 0.04)
      this.burst(o, 0, 0.12, 0.5, 'bandpass', 800, 1, 600, 0.05)
    } else if (kind === 'woof') {
      for (let i = 0; i < 2; i++) this.voice(o, i * 0.21, 0.15, 150 * p, 84, 1.1, [[420, 2, 1], [980, 3, 0.7]], 'sawtooth', 62, 0.008)
      this.burst(o, 0, 0.6, 0.16, 'bandpass', 700, 0.9, 380, 0.006)
      if (loud > 0.9) this.voice(o, 0.42, 0.42, 900 * p, 1250, 0.22, [[1700, 3, 1], [3100, 4, 0.5]], 'sawtooth', 70)
    } else if (kind === 'growl' || kind === 'bark') {
      this.voice(o, 0, 0.9, 92, 80, 0.65, [[380, 2, 1], [900, 3, 0.5]], 'sawtooth', 34, 0.08)
      if (kind === 'bark') for (let i = 0; i < 2; i++) this.voice(o, 0.1 + i * 0.34, 0.14, 420, 260, 1, [[800, 2, 1], [1700, 3, 0.8]], 'sawtooth', 0, 0.006)
    } else if (kind === 'howl') {
      const f = 330 * p * R.range(0.92, 1.12), T = R.range(3.4, 5.2)
      for (const [m, a] of [[1, 0.13], [2, 0.055], [3, 0.026], [4, 0.009]] as const) {
        const s = this.c.createOscillator(), g = this.c.createGain(), l = this.c.createOscillator(), lg = this.c.createGain()
        const t = o.t
        s.frequency.setValueAtTime(f * 0.62 * m, t)
        s.frequency.linearRampToValueAtTime(f * 1.28 * m, t + T * 0.16)
        s.frequency.linearRampToValueAtTime(f * 1.2 * m, t + T * 0.55)
        s.frequency.linearRampToValueAtTime(f * 0.72 * m, t + T)
        l.frequency.value = 5.2
        lg.gain.value = 5 * m
        l.connect(lg).connect(s.frequency)
        g.gain.setValueAtTime(0, t)
        g.gain.linearRampToValueAtTime(a, t + T * 0.14)
        g.gain.linearRampToValueAtTime(a * 0.8, t + T * 0.7)
        g.gain.linearRampToValueAtTime(0, t + T)
        s.connect(g).connect(o.node)
        s.start(t)
        l.start(t)
        s.stop(t + T)
        l.stop(t + T)
      }
    } else if (kind === 'squeal') this.voice(o, 0, 0.32, 1900, 2500, 0.35, [[2600, 3, 1], [4200, 4, 0.6]], 'sawtooth', 48, 0.01)
    else if (kind === 'stomp') this.burst(o, 0, 1.2, 0.1, 'lowpass', 260, 0.9, 60, 0.002)
  }
  handle(what: string) {
    const o = this.here(0.55, 0.05)
    const click = (t: number, a: number, f: number) => {
      this.burst(o, t, a, 0.022, 'bandpass', f, 2.6)
      this.tone(o, t, a * 0.22, 0.05, f * 0.62, f * 0.55, 'triangle', 0.001)
    }
    if (what === 'bolt') {
      click(0.12, 0.7, 2500)
      this.burst(o, 0.22, 0.2, 0.14, 'bandpass', 2900, 1.3, 1800, 0.03)
      click(0.42, 0.75, 1800)
      this.tone(o, 0.62, 0.07, 0.24, 4300, 4200, 'sine', 0.001)
      this.burst(o, 0.6, 0.2, 0.14, 'bandpass', 2000, 1.3, 3100, 0.03)
      click(0.82, 0.85, 1600)
      click(0.98, 0.6, 2700)
    } else if (what === 'load') for (let i = 0; i < 2; i++) click(i * 0.16, 0.5, 2100 + i * 400)
    else if (what === 'dry') click(0, 0.6, 3000)
    else if (what === 'draw') {
      this.burst(o, 0, 0.12, 0.9, 'bandpass', 420, 2, 760, 0.3)
      for (let i = 0; i < 4; i++) this.burst(o, 0.15 + i * 0.17, 0.1, 0.02, 'bandpass', 900 + i * 130, 6)
    } else this.burst(o, 0, 0.16, 0.2, 'bandpass', 1500, 0.6, 800, 0.06)
  }
  ui(what: string) {
    const o = this.here(0.3, 0.05)
    if (what === 'page') this.burst(o, 0, 0.35, 0.2, 'bandpass', 2600, 0.6, 1400, 0.05)
    else {
      const f = what === 'move' ? 1500 : what === 'ok' ? 1050 : 800
      this.burst(o, 0, what === 'move' ? 0.2 : 0.42, 0.03, 'bandpass', f, 3)
      this.tone(o, 0, 0.12, 0.05, f * 0.32, f * 0.28, 'triangle', 0.001)
    }
  }
  chime() {
    const o = this.here(0.34, 0.5)
    ;[220, 329.6, 440].forEach((f, i) => {
      this.tone(o, i * 0.14, 0.2, 1.7, f, f * 0.998, 'triangle', 0.01)
      this.tone(o, i * 0.14, 0.05, 0.7, f * 3.01, f * 3, 'sine', 0.004)
    })
  }
  private bird() {
    const R = this.rng, e = this.env, a = R.next() * 6.28, d = R.range(14, 90)
    const x = this.ear.x + Math.sin(a) * d, z = this.ear.z - Math.cos(a) * d
    const c = this.world.canopy(clamp(x, -2000, 2000), clamp(z, -2000, 2000))
    const y = this.ear.y + 3 + c * 12
    const night = e.time < 5 || e.time > 20.4
    if (night) {
      if (R.next() < 0.3) {
        const o = this.at(x, y, z, 1, 26, 0.7, 5)
        for (const [t, l] of [[0, 0.32], [0.62, 0.16], [0.86, 0.16], [1.18, 0.5]] as const) this.tone(o, t, 0.4, l, 352, 330, 'sine', 0.05)
      }
      return
    }
    if (e.weather.rain > 0.5 && R.next() < 0.8) return
    const k = R.next()
    const o = this.at(x, y, z, 0.9, 12, 0.4, 4)
    if (k < 0.34) {
      const f = R.range(3900, 5200), n = R.int(2, 5)
      for (let i = 0; i < n; i++) {
        this.tone(o, i * 0.19, 0.17, 0.1, f * 1.12, f * 0.9, 'sine', 0.008)
        this.tone(o, i * 0.19 + 0.09, 0.14, 0.07, f * 0.8, f * 0.84, 'sine', 0.008)
      }
    } else if (k < 0.6) {
      const f = R.range(2500, 3300)
      for (let i = 0; i < 9; i++) this.tone(o, i * 0.075, 0.13, 0.055, f * (1 + 0.16 * Math.sin(i * 2.1)), f * (1.12 + 0.1 * Math.sin(i * 1.3)), 'sine', 0.006)
    } else if (k < 0.76) {
      const n = R.int(2, 4)
      for (let i = 0; i < n; i++) this.voice(o, i * 0.42, 0.27, 610, 520, 0.55, [[1250, 3, 1], [1900, 4, 0.8]], 'sawtooth', 78, 0.02)
    } else if (k < 0.88) {
      for (let i = 0; i < 14; i++) this.burst(o, i * 0.052 + i * i * 0.0004, 0.55 * (1 - i * 0.045), 0.018, 'bandpass', 1250, 5)
    } else {
      const f = R.range(5800, 7000)
      this.tone(o, 0, 0.09, 0.5, f, f * 0.93, 'sine', 0.1)
      this.tone(o, 0.55, 0.09, 0.4, f * 0.95, f * 0.9, 'sine', 0.08)
    }
  }
  update(dt: number, ear: Ear, body: { heart: number; aim: number; holding: boolean; breath: number; speed: number; winded: number }) {
    this.ear = ear
    const c = this.c, L = c.listener, t = c.currentTime
    const fx = Math.sin(ear.yaw) * Math.cos(ear.pitch), fy = Math.sin(ear.pitch), fz = -Math.cos(ear.yaw) * Math.cos(ear.pitch)
    if (L.positionX) {
      L.positionX.value = ear.x
      L.positionY.value = ear.y
      L.positionZ.value = ear.z
      L.forwardX.value = fx
      L.forwardY.value = fy
      L.forwardZ.value = fz
    }
    const e = this.env, w = { x: 0, z: 0 }
    e.windAt(ear.x, ear.z, w)
    const v = Math.hypot(w.x, w.z), can = this.world.canopy(ear.x, ear.z)
    const set = (g: GainNode, x: number) => g.gain.setTargetAtTime(x, t, 0.35)
    const B = this.bed
    set(B.wind.g, 0.05 + 0.035 * v)
    B.wind.f!.frequency.setTargetAtTime(210 + 75 * v, t, 0.5)
    set(B.leaf.g, 0.0045 * v * can * (1 + 0.5 * Math.sin(t * 0.7)))
    set(B.grass.g, 0.011 * v * (1 - can))
    set(B.rain.g, 0.062 * e.weather.rain * (1 - 0.35 * can))
    set(B.drip.g, 0.5 * e.weather.rain * (0.5 + 0.5 * can) + 0.08 * smooth(0.3, 0.9, e.wet) * can)
    const night = Math.max(smooth(18.6, 20, e.time), smooth(5.4, 4.4, e.time))
    set(B.cricket.g, 0.5 * night * (1 - e.weather.rain) * (1 - 0.6 * can))
    this.waterT -= dt
    if (this.waterT < 0) {
      this.waterT = 1.2
      this.water = null
      for (let k = 0; k < 34; k++) {
        const a = k * 2.4, d = 3 + k * 2.3
        const x = ear.x + Math.cos(a) * d, z = ear.z + Math.sin(a) * d
        if (this.world.waterDepth(x, z) > 0.05) {
          const i = this.world.idx(x, z) * 2
          const fl = Math.hypot(this.world.d.flow[i]!, this.world.d.flow[i + 1]!)
          if (fl > 0.12) {
            this.water = { x, z, d }
            break
          }
        }
      }
      const p = B.stream.pan!
      if (this.water) {
        p.positionX.setTargetAtTime(this.water.x, t, 0.6)
        p.positionY.setTargetAtTime(ear.y - 1, t, 0.6)
        p.positionZ.setTargetAtTime(this.water.z, t, 0.6)
      }
      set(B.stream.g, this.water ? 0.3 : 0)
    }
    this.birdT -= dt
    if (this.birdT < 0) {
      const dawn = smooth(4.6, 6.2, e.time) * smooth(11, 8, e.time)
      this.birdT = this.rng.range(1.2, 6) * lerp(2.1, 0.75, dawn) * (1 + 2 * e.weather.rain)
      this.bird()
    }
    const hard = smooth(95, 140, body.heart)
    const br = body.holding ? 0 : Math.max(0, Math.sin(body.breath * Math.PI * 2)) ** 1.5
    B.breath.g.gain.setTargetAtTime((0.007 + 0.12 * hard + (body.winded > 0 ? 0.1 : 0)) * br, t, 0.06)
    B.breath.f!.frequency.setTargetAtTime(700 + 500 * br, t, 0.1)
    this.beatT -= dt
    if (this.beatT < 0) {
      this.beatT = 60 / body.heart
      const a = clamp(body.aim * 0.16 + hard * 0.2 + (body.holding ? 0.14 : 0), 0, 0.45)
      if (a > 0.03) {
        const o = this.here(a, 0)
        this.tone(o, 0, 0.9, 0.11, 64, 40)
        this.tone(o, 0.16 * (70 / body.heart), 0.6, 0.1, 54, 36)
      }
    }
  }
}
