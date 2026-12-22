import './ui/style.css'
import { Bot } from './bot.ts'
import { Env } from './core/env.ts'
import { Game } from './game.ts'
import type { ArmsData } from './render/armsdf.ts'
import { Herd } from './render/animals.ts'
import { store } from './store.ts'
import { drawMap } from './ui/map.ts'
import { h } from './ui/ui.ts'
import { View } from './view.ts'
import { World } from './world/world.ts'
import type { WorldData } from './world/worldgen.ts'

const q = new URLSearchParams(location.search)
const seed = Number(q.get('seed') ?? 7) || 7
const say = (title: string, text: string) => document.body.append(h('div', { id: 'msg', style: 'display:block' }, h('h1', {}, title), h('p', {}, text)))
const load = h('div', { id: 'load' }, h('canvas'), h('p', {}, ''))
const part = { world: 0, flesh: 0, view: 0 }
let plan: HTMLCanvasElement | null = null
const show = () => {
  const t = part.world * 0.4 + part.flesh * 0.2 + part.view * 0.4
  const c = load.querySelector('canvas')!, g = c.getContext('2d')!
  const W = (c.width = innerWidth), H = (c.height = innerHeight)
  if (plan) {
    const s = Math.max(W, H) * 1.05
    g.globalAlpha = 0.26
    g.filter = 'grayscale(1) invert(1) contrast(1.5) brightness(.8)'
    g.drawImage(plan, W / 2 - s / 2, H / 2 - s / 2, s, s)
    g.filter = 'none'
    g.globalAlpha = 1
  }
  g.fillStyle = '#363c30'
  g.fillRect(W * 0.07, H * 0.92 - 34, 240, 2)
  g.fillStyle = '#e9e6da'
  g.fillRect(W * 0.07, H * 0.92 - 34, 240 * t, 2)
}
const boot = async () => {
  document.body.append(load)
  if (!navigator.gpu || !(await navigator.gpu.requestAdapter().catch(() => null))) {
    load.remove()
    return say('このブラウザでは動きません', 'WebGPU が必要です。Chrome か Edge の最新版で開いてください。使っているのに出る場合は、ブラウザの設定でハードウェア アクセラレーションを有効にしてください。')
  }
  show()
  const set = store.settings()
  const gen = new Worker(new URL('./world/gen.worker.ts', import.meta.url), { type: 'module' })
  const land = new Promise<{ world: WorldData; tex: Float32Array[] }>((res, rej) => {
    gen.onerror = (e) => rej(new Error(e.message))
    gen.onmessage = (e) => {
      if (e.data.world) {
        gen.terminate()
        part.world = 1
        res(e.data)
      } else part.world = e.data.t * 0.95
      show()
    }
    gen.postMessage({ seed })
  })
  const hands = new Promise<ArmsData>((res, rej) => {
    const w = new Worker(new URL('./render/arms.worker.ts', import.meta.url), { type: 'module' })
    w.onerror = (e) => rej(new Error(e.message))
    w.onmessage = (e) => {
      w.terminate()
      res(e.data)
    }
    w.postMessage(0)
  })
  const flesh = Herd.load((t) => {
    part.flesh = t
    show()
  })
  const data = await land
  const world = new World(data.world), env = new Env(seed)
  plan = drawMap(world)
  show()
  const view = new View(world, env, set.quality)
  await view.init(data.tex, (t) => {
    part.view = t * 0.8
    show()
  })
  const game = new Game(view, world, env, set, await flesh, await hands)
  game.map.base = plan
  const device = (view.r.backend as unknown as { device: GPUDevice }).device
  void device.lost.then((e) => {
    if (e.reason !== 'destroyed') say('描画が止まりました', 'ページを読み込み直してください。最後のセーブから再開できます。')
  })
  for (let i = 0; i < 3; i++) {
    game.frame(1 / 60, i === 0)
    await device.queue.onSubmittedWorkDone()
    part.view = 0.8 + 0.07 * (i + 1)
    show()
  }
  load.style.opacity = '0'
  setTimeout(() => load.remove(), 1300)
  Object.assign(window, { fw: { game, device, bot: (o: object) => (game.bot = new Bot(game.s, o)) }, ready: true })
  if (!q.has('manual')) game.run()
}
boot().catch((e: unknown) => {
  console.error(e)
  say('起動できませんでした', String(e))
})
