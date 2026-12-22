import { extras, join } from './antler.ts'
import { buildFlesh, sculpt } from '../sim/flesh.ts'
export const LOD_H = [0.0135, 0.024, 0.0125, 0.0115, 0.0042]
self.onmessage = (e: MessageEvent<{ sid: number; male: boolean }>) => {
  const { sid, male } = e.data
  const h = LOD_H[sid]!
  const lods = [h, h * 1.95, h * 3.3].map((q, i) => sculpt(join(buildFlesh(sid, male, q), extras(sid, male, i)), sid))
  const tr = lods.flatMap((l) => Object.values(l).map((a) => (a as Float32Array).buffer as ArrayBuffer))
  ;(self as unknown as Worker).postMessage({ sid, male, lods }, tr)
}
