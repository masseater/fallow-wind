import { writeFileSync } from 'node:fs'
import { open } from './shot.mjs'
const { p, close } = await open({ w: 320, h: 180, query: 'lab.html?seed=7' })
await p.waitForFunction('window.ready', null, { timeout: 100000 })
const u = await p.evaluate(() => {
  const c = window.view.forest.cards, ks = Object.keys(c), S = 384
  const cv = document.createElement('canvas'); cv.width = S * 4; cv.height = S * 2; const x = cv.getContext('2d')
  x.fillStyle = '#89a'; x.fillRect(0, 0, 9999, 9999)
  ks.forEach((k, i) => { const im = c[k].map.image, t = document.createElement('canvas'); t.width = im.width; t.height = im.height; t.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(im.data), im.width, im.height), 0, 0); x.drawImage(t, (i % 4) * S, (i >> 2) * S, S * im.width / im.height, S) })
  return cv.toDataURL()
})
writeFileSync('shots/cards.png', Buffer.from(u.split(',')[1], 'base64')); await close()
