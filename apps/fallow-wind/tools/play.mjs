import { mkdirSync, writeFileSync } from 'node:fs'
import { open } from './shot.mjs'
const out = process.env.OUT ?? 'shots/play'
mkdirSync(out, { recursive: true })
const [w, h] = (process.env.SIZE ?? '960x540').split('x').map(Number)
const o = await open({ w, h, query: 'index.html?manual' })
const { p } = o
const log = []
const say = (s) => { console.log(s); log.push(s) }
const ready = async () => {
  await p.waitForFunction('window.ready || document.querySelector("#msg")', null, { timeout: 400000 })
  if (await p.$('#msg')) throw new Error(await p.textContent('#msg'))
  await p.evaluate(() => document.querySelector('#load')?.remove())
}
const snap = async (name, frames = 3) => {
  await p.evaluate(async (n) => { for (let i = 0; i < n; i++) { fw.game.fade = 1; fw.game.draw(1 / 60, i === 0); fw.game.state === 'play' && fw.game.hud(0.4); fw.game.ui.tick(0.4); await fw.device.queue.onSubmittedWorkDone() } }, frames)
  await p.waitForTimeout(400)
  await p.screenshot({ path: `${out}/${name}.png` })
  say(`撮影 ${name}`)
}
const run = (n) => p.evaluate((n) => { fw.game.sim(n); fw.game.state === 'play' && fw.game.hud(n / 60) }, n)
const st = () => p.evaluate(() => { const g = fw.game, S = g.s, P = S.player; return { state: g.state, screen: g.ui.cur, phase: g.bot?.phase, log: g.bot?.log.length ?? 0, x: +P.x.toFixed(1), z: +P.z.toFixed(1), day: S.env.day, time: +S.env.time.toFixed(2), rec: S.records.length, rounds: P.rounds, goals: { ...S.goals }, traces: S.traces.list.size, dead: S.animals.corpses.length } })
let ok = true
try {
  await ready()
  await p.evaluate(() => localStorage.clear())
  await snap('01-title', 3)
  await p.locator('button:visible', { hasText: 'はじめから' }).first().click()
  await run(6)
  const a = await st()
  await p.keyboard.down('w')
  await run(90)
  await p.keyboard.up('w')
  const b = await st()
  say(`キーボードで歩いた ${Math.hypot(b.x - a.x, b.z - a.z).toFixed(1)} m`)
  if (Math.hypot(b.x - a.x, b.z - a.z) < 1) throw new Error('歩けない')
  await p.evaluate((o) => fw.bot(o), JSON.parse(process.env.BOT ?? '{}'))
  let seen = 0, last = ''
  for (let i = 0; i < 1500; i++) {
    await run(40)
    const s = await st()
    if (s.log > seen) {
      const l = await p.evaluate((k) => fw.game.bot.log.slice(k), seen)
      for (const e of l) say(`${e.t} 秒 ${e.what}`)
      seen = s.log
    }
    if (s.phase !== last) {
      last = s.phase
      if (s.phase === 'spot') { await run(1); }
      if (process.env.SHOTS !== '0' && ['spot', 'stalk', 'shoot', 'wait', 'collect'].includes(s.phase)) {
        if (s.phase === 'shoot') await run(110)
        await snap(`02-${String(i).padStart(4, '0')}-${s.phase}`)
      }
    }
    if (s.screen === 'harvest') break
    if (s.state !== 'play') throw new Error(`止まった ${JSON.stringify(s)}`)
  }
  const c = await st()
  if (c.screen !== 'harvest') throw new Error('時間内に回収できない')
  say(`評価 ${JSON.stringify(await p.evaluate(() => fw.game.s.records[0]))}`)
  await p.waitForTimeout(300)
  await p.screenshot({ path: `${out}/03-harvest.png` })
  await p.locator('button:visible', { hasText: '続ける' }).first().click()
  await p.evaluate(() => { fw.game.bot = null; fw.game.input.test = null })
  await run(120)
  await p.keyboard.press('Escape').catch(() => {})
  await p.evaluate(() => fw.game.pause())
  await p.screenshot({ path: `${out}/04-pause.png` })
  for (const [i, t] of [['0', '地図'], ['1', '目標'], ['2', '記録']]) {
    if (i === '0') await p.locator('button:visible', { hasText: '地図と目標' }).first().click()
    else await p.click(`.bar:visible >> text=${t}`)
    await p.waitForTimeout(200)
    await p.screenshot({ path: `${out}/05-${i}.png` })
  }
  await p.click('.bar:visible >> text=戻る')
  await p.locator('button:visible', { hasText: '設定' }).first().click()
  await p.screenshot({ path: `${out}/06-settings.png` })
  await p.click('.bar:visible >> text=戻る')
  const before = await st()
  await p.locator('button:visible', { hasText: 'セーブしてタイトルへ' }).first().click()
  await p.reload()
  await ready()
  await p.screenshot({ path: `${out}/07-title-again.png` })
  await p.locator('button:visible', { hasText: 'つづきから' }).first().click()
  const after = await st()
  const same = ['x', 'z', 'day', 'time', 'rec', 'rounds', 'traces', 'dead'].filter((k) => before[k] !== after[k])
  say(`再開 位置 ${after.x},${after.z} 時刻 ${after.time} 記録 ${after.rec} 差分 ${same.join() || 'なし'}`)
  if (same.length) ok = false
  await run(120)
  say(`再開後の状態 ${JSON.stringify(await st())}`)
} catch (e) { ok = false; say('失敗 ' + String(e).slice(0, 400)); await p.screenshot({ path: `${out}/fail.png` }).catch(() => {}) }
const errs = [...new Set(o.logs)]
say(`コンソールのエラーと警告 ${errs.length} 件`)
errs.slice(0, 10).forEach(say)
say(ok && !errs.length ? '合格' : '不合格')
writeFileSync(`${out}/log.txt`, log.join('\n'))
await o.close()
