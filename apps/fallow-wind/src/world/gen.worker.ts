import { generateWorld } from './worldgen.ts'
import { groundLayers } from './groundtex.ts'
self.onmessage = (e: MessageEvent<{ seed: number }>) => {
  const w = generateWorld(e.data.seed, (t, what) => self.postMessage({ t, what }))
  const tex = groundLayers(e.data.seed)
  self.postMessage({ world: w, tex }, { transfer: [w.height.buffer, w.far.buffer, w.water.buffer, w.flow.buffer, w.trees.data.buffer, ...tex.map((l) => l.buffer)] as ArrayBuffer[] })
}
