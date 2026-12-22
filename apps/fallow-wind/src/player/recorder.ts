import type { Input } from './input.ts'
import type { Player } from './player.ts'

const STEP = 0.1
const KEEP = 300
const deg = (r: number) => ((r * 180) / Math.PI).toFixed(2)
const HEAD = ['秒', '状態', '固定', '上下角', '変化', 'うちマウス', 'うちパッド', 'その他', '反動', '揺れ', '移動Y合計', '移動X合計', '最大|Y|', '回数', '捨てた数', '機器', 'コマ平均ms', 'コマ最大ms', '足元からの高さ'].join('\t')
const pads = () => (navigator.getGamepads?.() ?? []).filter((g) => g !== null)

export class Recorder {
  rows: string[] = []
  last = ''
  private t = 0
  private acc = 0
  private frames = 0
  private worst = 0
  private pitch: number | null = null
  private player: Player | null = null
  private padNow = ''
  private padLog: string[] = []
  tick(dt: number, state: string, P: Player, I: Input) {
    this.t += dt
    this.acc += dt
    this.frames++
    this.worst = Math.max(this.worst, dt)
    if (this.acc < STEP) return
    if (this.player !== P) this.pitch = null
    this.player = P
    const s = I.take()
    const d = this.pitch === null ? 0 : P.pitch - this.pitch
    this.pitch = P.pitch
    this.last = [
      this.t.toFixed(1), state, I.locked ? '有' : '無', deg(P.pitch), deg(d), deg(s.mouse), deg(s.pad), deg(d - s.mouse - s.pad), P.recoil.toFixed(2), deg(P.sway[1]),
      s.y, s.x, s.big, s.count, s.dropped, I.device === 'pad' ? 'パッド' : 'キー', ((this.acc / this.frames) * 1000).toFixed(1), (this.worst * 1000).toFixed(1), (P.eyeY - P.world.heightAt(P.x, P.z)).toFixed(2),
    ].join('\t')
    this.rows.push(this.last)
    if (this.rows.length > KEEP) this.rows.shift()
    this.acc = this.frames = this.worst = 0
    const now = pads().map((g) => `${g.index} ${g.id} mapping=${g.mapping || 'なし'} 軸=${g.axes.map((v) => v.toFixed(2)).join(',')} 押下=${g.buttons.flatMap((b, i) => (b.pressed ? [i] : [])).join(',')}`).join(' / ')
    if (now !== this.padNow) {
      this.padNow = now
      this.padLog.push(`${this.t.toFixed(1)}\t${now || '接続なし'}`)
      if (this.padLog.length > 40) this.padLog.shift()
    }
  }
  text(I: Input, extra: string) {
    return [
      `FALLOW WIND 入力の記録 ${new Date().toISOString()}`,
      `ブラウザ: ${navigator.userAgent}`,
      `画面: ${innerWidth}x${innerHeight} 倍率 ${devicePixelRatio}`,
      `加速なしのマウス入力: ${I.raw}`,
      `感度 ${I.sens} 上下反転 ${I.invert ? '有' : '無'}`,
      extra,
      '',
      '機器の変化',
      ...(this.padLog.length ? this.padLog : ['接続なし']),
      '',
      '角度は度、上が正。移動Yは上が負',
      HEAD,
      ...this.rows,
    ].join('\n')
  }
  line() {
    const v = this.last.split('\t')
    return `上下角 ${v[3] ?? ''}  変化 ${v[4] ?? ''}  マウス ${v[5] ?? ''}  パッド ${v[6] ?? ''}  その他 ${v[7] ?? ''}\n移動Y ${v[10] ?? ''}  最大 ${v[12] ?? ''}  固定 ${v[2] ?? ''}  コマ ${v[16] ?? ''} ms\n${this.padNow || 'パッドの接続なし'}`
  }
}
