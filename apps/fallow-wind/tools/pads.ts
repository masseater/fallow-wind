import { Pads, type PadLike } from '../src/player/pads.ts'
const pad = (axes: number[], mapping = 'standard', index = 0): PadLike => ({ index, connected: true, mapping, axes, buttons: [] })
let bad = 0
const run = (name: string, list: (t: number) => PadLike[], want: (y: number) => boolean, hand = 0) => {
  for (const fps of [30, 60, 240]) {
    let t = 0, y = 0
    const p = new Pads(() => list(t))
    while (t < 10) {
      p.poll(1 / fps)
      if (hand && t > hand) p.settle()
      const d = p.axes[3]
      y -= d * Math.abs(d) * 2.2 / fps
      t += 1 / fps
    }
    const ok = want(y)
    if (!ok) bad++
    console.log(ok ? 'ok' : 'NG', name, `${fps} fps`, `視点の上下 ${y.toFixed(2)} rad`)
  }
}
const still = (y: number) => Math.abs(y) < 0.01
run('標準でない機器の軸が -1', () => [pad([0, 0, -1, -1, -1], '')], still)
run('標準の機器の軸が最初から -1', () => [pad([0, 0, 0, -1])], still)
run('接続直後だけ 0 で、その後 -1', (t) => [pad([0, 0, 0, t < 0.2 ? 0 : -1])], still)
run('スティックが 0.25 ずれている', () => [pad([0, 0, 0, -0.25])], still)
run('触ったあと 0.2 ずれて止まる', (t) => [pad([0, 0, 0, t < 1 ? 0 : t < 1.3 ? -0.9 : -0.2])], (y) => Math.abs(y) < 0.7)
run('正常なスティックを 1 秒倒す', (t) => [pad([0, 0, 0, t > 1 && t < 2 ? -1 : 0])], (y) => Math.abs(y - 2.2) < 0.1)
run('2 台のうち 1 台が標準でない', (t) => [pad([0, 0, 0, -1], '', 0), pad([0, 0, 0, t > 1 && t < 2 ? -1 : 0], 'standard', 1)], (y) => Math.abs(y - 2.2) < 0.1)
process.exit(bad ? 1 : 0)
