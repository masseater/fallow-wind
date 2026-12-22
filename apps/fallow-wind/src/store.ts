import type { Save } from './sim/session.ts'
import { DEFAULTS, type Settings } from './ui/ui.ts'
const K = 'fallow-wind/'
const get = <T>(k: string): T | null => {
  try {
    const s = localStorage.getItem(K + k)
    return s ? (JSON.parse(s) as T) : null
  } catch {
    return null
  }
}
const put = (k: string, v: unknown) => {
  try {
    localStorage.setItem(K + k, JSON.stringify(v))
    return true
  } catch {
    return false
  }
}
export const store = {
  settings: (): Settings => ({ ...DEFAULTS, ...get<Partial<Settings>>('settings') }),
  saveSettings: (s: Settings) => put('settings', s),
  load: (seed: number) => {
    const s = get<Save>('save')
    return s && s.v === 1 && s.seed === seed ? s : null
  },
  save: (s: Save) => put('save', s),
}
