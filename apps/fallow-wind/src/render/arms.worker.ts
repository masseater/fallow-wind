import { buildArms } from './armsdf.ts'
self.onmessage = () => {
  const d = buildArms()
  const tr = Object.values(d).flatMap((s) => [s.pos.buffer, s.nor.buffer, s.idx.buffer]) as ArrayBuffer[]
  ;(self as unknown as Worker).postMessage(d, tr)
}
