import { open } from './shot.mjs'
const { p, b, logs, close } = await open({ w: 640, h: 360, query: '?seed=7' })
await p.waitForFunction('window.ready', null, { timeout: 100000 })
const r = await p.evaluate(async (off) => {
  const v = window.view
  for (const o of off) { if (o === 'dome') v.sky.dome.visible = false; else if (o === 'shadow') v.sky.sun.castShadow = false; else if (o==='cloud') v.sky.renderClouds=()=>{}; else v[o].group.visible = false }
  const t = performance.now()
  try { await window.shot({ x: 50, z: -40, yaw: 0.6, time: 8.5, weather: 'clear', frames: 2 }) } catch (e) { return String(e) }
  return performance.now() - t
}, process.argv.slice(2))
console.log(process.argv.slice(2).join(), r, [...new Set(logs)].slice(0, 6).join('\n'))
await p.screenshot({ path: 'shots/dbg.png' })
await close()
