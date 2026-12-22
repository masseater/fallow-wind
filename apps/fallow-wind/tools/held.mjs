import { open } from './shot.mjs'
const [w, h] = (process.env.SIZE ?? '960x540').split('x').map(Number)
const o = await open({ w, h, query: 'index.html?manual' })
const { p } = o
await p.waitForFunction('window.ready || document.querySelector("#msg")', null, { timeout: 400000 })
await p.evaluate(() => { document.querySelector('#load')?.remove(); fw.game.fresh(); const S = fw.game.s; S.player.place(50, -40, 0.6); S.env.time = 9.5; S.env.snap?.(); fw.game.snap() })
const S = {
  rifle: { down: ['rifle'], n: 60, then: [] }, scope: { down: ['aim'], n: 70 }, bolt: { down: ['rifle'], fire: true },
  bow: { down: ['bow'], n: 150, then: [] }, draw: { down: ['bow'], pre: 150, then: ['aim'], n: 110 }, prints: { track: true }, mud: { track: true, mud: true }, moss: { track: true, mud: true, g: "moss" }, blood: { track: 'blood' },
  target: { prey: 55 }, targetbow: { prey: 26, bow: true }, glass: { prey: 120, glass: true }, flee: { prey: 45, flee: true }, wound: { prey: 60, wound: true }, night: { time: 21.5 }, dusk: { time: 18.6 },
}
for (const k of (process.argv[2] ?? 'rifle,bow,draw').split(',')) {
  const s = S[k]
  await p.evaluate(async ({ s, k }) => {
    const g = fw.game, I = g.input
    const step = (down, n) => { for (let i = 0; i < n; i++) { I.test = { move: [0, 0], look: [0, 0], down }; g.sim(1) }; g.air.update(n / 60, (x, z, o) => g.s.env.windAt(x, z, o)) }
    const q = g.s, P = q.player
    P.walked = 99
    if (P.weapon === 'bow' && !s.bow && !s.down?.includes('bow')) step(['rifle'], 150)
    const sun = g.air.atmo?.light ?? { x: 0, z: 0 }
    if (s.time) { P.place(50, -40, 3.4); q.env.time = s.time; q.env.snap?.(); g.snap(); step([], 30) }
    else if (s.prey) {
      if (s.bow) step(['bow'], 150)
      q.env.time = 9.5
      let best = null
      for (const a of q.animals.list) {
        if (a.dead || a.i.species !== 0 || a.i.scale < 0.7) continue
        for (let i = 0; i < 24; i++) {
          const w = q.env.wind, y = Math.atan2(w.x, w.z) + (i / 24) * 6.283 * 0.55 * (i % 2 ? 1 : -1)
          const x = a.x + Math.sin(y) * s.prey, z = a.z + Math.cos(y) * s.prey
          if (Math.abs(x) > 1900 || Math.abs(z) > 1900 || q.world.waterDepth(x, z) > 0) continue
          P.place(x, z, Math.atan2(a.x - x, -(a.z - z)))
          const open = 1 - q.world.splat(a.x, a.z, 0) - 2 * q.world.splat(a.x, a.z, 2) - Math.abs(q.world.heightAt(x, z) - q.world.heightAt(a.x, a.z)) / s.prey * 4
          const v = q.sighted(a) + open * 0.3 + (a.i.male ? 0.3 : 0) - i * 0.004 - 1.3 * ((a.x - x) * sun.x + (a.z - z) * sun.z) / s.prey
          if (!best || v > best.v) best = { v, a, x, z }
        }
      }
      const a = best.a
      P.place(best.x, best.z, Math.atan2(a.x - best.x, -(a.z - best.z)))
      g.snap()
      const at = (dx = 0, dy = 0) => {
        a.rig.solve()
        const j = a.s.j, t = a.rig.boneWorld(2, [0, j.thorax[1] * 0.78, j.hum[2] + (j.pelvis[2] - j.hum[2]) * 0.2])
        const X = t[0] - P.x, Y = t[1] - P.eyeY, Z = t[2] - P.z
        P.yaw = Math.atan2(X, -Z) + dx
        P.pitch = Math.atan2(Y, Math.hypot(X, Z)) + dy
      }
      const hold = (d, n) => { for (let i = 0; i < n; i++) { at(); step(d, 1) } }
      hold([s.glass ? 'glass' : 'aim'], s.bow ? 110 : 70)
      if (s.flee) { at(0.1, 0.2); step(['aim', 'fire'], 2); hold([], 110) }
      if (s.wound) {
        const hit = () => [...q.traces.list.values()].some((t) => t.kind === 'blood')
        for (let k = 0; k < 4 && !hit(); k++) { hold(['aim'], 70); at(); step(['aim', 'fire'], 2); hold([], 160) }
        step([], 300)
        let b = null
        for (const t of q.traces.list.values()) if (t.kind === 'blood' && (!b || t.born < b.born)) b = t
        if (b) { P.place(b.x - Math.sin(b.yaw) * 1.5, b.z + Math.cos(b.yaw) * 1.5, b.yaw); P.pitch = -0.55; g.snap(); step([], 20) }
      }
      if (!s.wound) at()
      if (s.prey) window.dbg = { id: a.id, lv: a.level, ax: a.x, az: a.z, rx: a.rig.x, ry: a.rig.y, rz: a.rig.z, gy: q.world.heightAt(a.x, a.z), k: a.rig.k, px: P.x, pz: P.z, eye: P.eyeY, yaw: P.yaw, pitch: P.pitch, s: q.sighted(a), act: a.rig.act, dead: a.dead, n: g.herd.body.flat().map((b) => b.n) }
    } else if (s.track) {
      const val = (t) => q.traces.visible(t) - q.world.splat(t.x, t.z, 3) * (s.reed ? -1 : 1) - Math.abs(q.world.canopy(t.x, t.z) - 0.25) * (s.mud ? 0 : 1) + (s.mud && q.world.groundAt(t.x, t.z) === (s.g ?? "mud") ? 1 : 0)
      let b = null
      for (const t of q.traces.list.values()) if (t.kind === (s.track === true ? 'track' : s.track) && t.species === 0 && q.animals.list.every((a) => Math.hypot(a.x - t.x, a.z - t.z) > 18) && (!b || val(t) > val(b))) b = t
      if (b) { P.place(b.x - Math.sin(b.yaw) * 1.1, b.z + Math.cos(b.yaw) * 1.1, b.yaw); P.pitch = -0.85; q.env.time = 10; q.env.snap?.(); g.snap(); step([], 20) }
    } else if (s.fire) { step(['aim'], 80); step(['aim', 'fire'], 2); step([], 34) }
    else { step(s.down, s.pre ?? 3); step(s.then ?? s.down, s.n) }
    for (let i = 0; i < 4; i++) { g.fade = 1; g.draw(1 / 60, i === 0); g.hud(0.3); await fw.device.queue.onSubmittedWorkDone() }
  }, { s, k })
  await p.waitForTimeout(300)
  await p.screenshot({ path: `shots/held-${k}.png` })
  console.log(k, JSON.stringify(await p.evaluate('window.dbg ? {...dbg, n: fw.game.herd.body.flat().map((b) => b.n).join()} : 0')))
}
console.log([...new Set(o.logs)].join('\n'))
await o.close()
