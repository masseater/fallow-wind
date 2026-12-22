import { Noise, clamp, damp, hash2, lerp, smooth, wrapAngle } from './math.ts'

export interface Weather {
  cloud: number
  fog: number
  rain: number
}
export const WEATHER: Record<'clear' | 'cloudy' | 'fog' | 'rain', Weather> = {
  clear: { cloud: 0.22, fog: 0, rain: 0 },
  cloudy: { cloud: 0.8, fog: 0.08, rain: 0 },
  fog: { cloud: 0.62, fog: 1, rain: 0 },
  rain: { cloud: 1, fog: 0.3, rain: 1 },
}
export type WeatherName = keyof typeof WEATHER
export const DAY_SECONDS = 3600

export class Env {
  seed: number
  noise: Noise
  time = 6.4
  day = 0
  clock = 0
  weather: Weather = { ...WEATHER.clear }
  wet = 0
  wind = { x: 2, z: 0, dir: 0, speed: 2 }
  adv = { x: 0, z: 0 }
  forceWeather: WeatherName | null = null
  forceWind: { dir: number; speed: number } | null = null
  frozen = false
  lead: { dir: number; until: number } | null = null
  constructor(seed: number) {
    this.seed = seed
    this.noise = new Noise(seed + 999)
    this.update(0)
    this.snap()
  }
  reset(time: number) {
    this.time = time
    this.day = this.clock = 0
    this.lead = null
    this.adv = { x: 0, z: 0 }
    this.update(0)
    this.snap()
  }
  get hours() {
    return this.day * 24 + this.time
  }
  planned(h: number): WeatherName {
    const k = Math.floor(h / 3)
    if (k < 3) return 'clear'
    const r = hash2(k, 7, this.seed)
    const prev = hash2(k - 1, 7, this.seed)
    if (r < 0.46) return 'clear'
    if (r < 0.7) return 'cloudy'
    if (r < 0.8) return (h % 24 > 3 && h % 24 < 10) || h % 24 > 21 ? 'fog' : 'cloudy'
    return prev > 0.46 ? 'rain' : 'cloudy'
  }
  target(): Weather {
    if (this.forceWeather) return WEATHER[this.forceWeather]
    const h = this.hours
    const a = WEATHER[this.planned(h)], b = WEATHER[this.planned(h + 0.7)]
    const f = (h / 3) % 1
    const t = smooth(1 - 0.7 / 3, 1, f)
    const v = 0.12 * this.noise.fbm(h * 0.9, 4.2, 2)
    return { cloud: clamp(lerp(a.cloud, b.cloud, t) + v), fog: lerp(a.fog, b.fog, t), rain: lerp(a.rain, b.rain, t) }
  }
  mist() {
    const t = this.time
    return smooth(3.5, 5.6, t) * smooth(9.6, 7.1, t) * 0.95 + 0.28 * smooth(18.6, 20.5, t)
  }
  snap() {
    this.weather = { ...this.target() }
    this.wet = this.weather.rain
  }
  windNow() {
    if (this.forceWind) return this.forceWind
    const h = this.hours
    let dir = hash2(1, 2, this.seed) * Math.PI * 2 + 2.6 * this.noise.fbm(h * 0.16, 1.5, 2) + 0.35 * this.noise.fbm(h * 2.2, 8.5, 2)
    if (this.lead && h < this.lead.until) dir += wrapAngle(this.lead.dir - dir) * smooth(this.lead.until, this.lead.until - 1.6, h) * 0.94
    const calm = 1 - 0.5 * this.mist()
    return { dir, speed: (2.4 + 2.2 * this.noise.fbm(h * 0.5, 3.3, 2) + 2.6 * this.weather.rain + 1.1 * this.weather.cloud) * calm + 0.4 }
  }
  update(dt: number) {
    this.clock += dt
    if (!this.frozen) this.time += (dt * 24) / DAY_SECONDS
    while (this.time >= 24) {
      this.time -= 24
      this.day++
    }
    const t = this.target()
    this.weather.cloud = damp(this.weather.cloud, t.cloud, 0.05, dt)
    this.weather.fog = damp(this.weather.fog, t.fog, 0.04, dt)
    this.weather.rain = damp(this.weather.rain, t.rain, 0.06, dt)
    this.wet = damp(this.wet, this.weather.rain > 0.15 ? 1 : 0, this.weather.rain > 0.15 ? 0.03 : 0.006, dt)
    const w = this.windNow()
    this.wind.dir = w.dir
    this.wind.speed = w.speed
    this.wind.x = Math.sin(w.dir) * w.speed
    this.wind.z = -Math.cos(w.dir) * w.speed
    this.adv.x += this.wind.x * dt
    this.adv.z += this.wind.z * dt
  }
  gust(x: number, z: number) {
    const px = (x - this.adv.x) / 34, pz = (z - this.adv.z) / 34
    const a = Math.sin(px * 1.1 + pz * 0.6 + 1.7 * Math.sin(pz * 0.9 - px * 0.35))
    const b = Math.sin(pz * 2.3 - px * 1.3 + 1.3 * Math.sin(px * 1.9 + 2))
    return 0.5 + 0.32 * a + 0.18 * b
  }
  windAt(x: number, z: number, out: { x: number; z: number }) {
    const g = 0.55 + 0.9 * this.gust(x, z)
    out.x = this.wind.x * g
    out.z = this.wind.z * g
    return out
  }
  visibility() {
    const f = clamp(this.weather.fog + 0.5 * this.mist())
    return 1 / (1 / 4200 + f * f * (1 / 170) + this.weather.rain / 900)
  }
}
