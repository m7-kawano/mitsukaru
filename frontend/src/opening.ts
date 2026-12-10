/**
 * 初回オープニング演出（合計0.85秒）。
 *  0.00–0.20  流体集束：全画面の青い流体が焦点へ引き締まる（静止時間ゼロ）
 *  0.20–0.40  ファインダー合焦：角丸の窓が現れ、四隅のブラケットが締まる。窓の中には本編が見えている
 *  0.40–0.85  展開：窓が全画面へ広がり青い幕を画面外へ抜く。同時に本編がわずかに着地
 *  0.55       操作解放：オーバーレイは pointer-events:none、スクロールロックも解除
 *  0.85       オーバーレイを完全に取り除く
 * 窓は「影（box-shadow）で周りを青く塗る」方式なので、窓の内側には本編がそのまま透けて見える。
 * アニメはすべて Web Animations（transform / opacity / 窓の矩形のみ）。デバッグパネルのスロー再生にも追従する。
 */
import { motion } from './motion'

const SEEN_KEY = 'mk_opening_seen'
export const OPENING_MS = 850
export const RELEASE_MS = 550
export const EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)'
export const EASE_EXPAND = 'cubic-bezier(0.76, 0, 0.24, 1)'
export const BLUE = '#1464c9', DEEP = '#0e4fa1', SKY = '#2eb4f0'

/**
 * 再生するかどうかの判定（ここだけを書き換えれば再生頻度を変えられる）。
 * 今：1セッションにつき初回の1回だけ。24時間に1回にしたいときは localStorage に時刻を入れて比べる。
 * ※ index.html の先頭にある同じ判定（最初の描画から青い幕で覆うため）も合わせて直すこと。
 */
export function shouldPlayOpening(): boolean {
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
    return sessionStorage.getItem(SEEN_KEY) !== '1'
  } catch { return false }
}
function markOpeningSeen() { try { sessionStorage.setItem(SEEN_KEY, '1') } catch { /* 保存できない環境では毎回再生されるだけ */ } }

let active = false
let cleanupCurrent: (() => void) | null = null
/** 演出の再生中か（ロゴの登場アニメを幕が開くまで待たせるために使う） */
export function isOpeningActive() { return active }

function blobPath(cx: number, cy: number, r: number, seed: number) {
  const n = 7
  const p: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2
    const k = 1 + 0.28 * Math.sin(seed * 3 + i * 2.1) + 0.14 * Math.cos(seed + i * 3.7)
    p.push([cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k])
  }
  let d = `M${p[0][0].toFixed(1)},${p[0][1].toFixed(1)}`
  for (let i = 0; i < n; i++) {
    const p0 = p[(i + n - 1) % n], p1 = p[i], p2 = p[(i + 1) % n], p3 = p[(i + 2) % n]
    d += `C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(1)},${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(1)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(1)},${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`
  }
  return d + 'Z'
}

export function layer(W: number, H: number, color: string, opacity: number, blobs: [number, number, number][], seed: number) {
  const div = document.createElement('div')
  div.style.cssText = 'position:absolute;inset:0;pointer-events:none;will-change:transform,opacity'
  const paths = blobs.map(([x, y, r], i) => `<path d="${blobPath(x, y, r, seed + i)}" fill="${color}" fill-opacity="${opacity}"/>`).join('')
  div.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${paths}</svg>`
  return div
}

type Opts = { force?: boolean; debug?: boolean }

/** オープニングを再生する。force は初回判定・「動きを減らす」設定を無視（デバッグパネルの再生ボタン用） */
export function playOpening(opts: Opts = {}) {
  const html = document.documentElement
  if (!opts.force && !shouldPlayOpening()) { html.classList.remove('op-on'); return }
  if (!opts.force) markOpeningSeen()
  cleanupCurrent?.()

  const W = html.clientWidth, H = window.innerHeight
  const narrow = window.matchMedia('(max-width: 768px), (orientation: portrait)').matches
  const cx = W / 2, cy = H * (narrow ? 0.4 : 0.5)
  const fw = narrow ? W * 0.8 : Math.min(W * 0.42, 560)
  const fh = narrow ? Math.min(H * 0.34, fw * 0.8) : Math.min(H * 0.5, fw * 0.62)
  const spread = Math.max(W, H) * 1.5
  const T = OPENING_MS
  const anims: Animation[] = []
  const run = (el: Element, kf: Keyframe[], o: KeyframeAnimationOptions) => {
    const a = el.animate(kf, { fill: 'both', ...o })
    a.playbackRate = 1 / motion.scale
    anims.push(a)
    return a
  }

  const root = document.createElement('div')
  root.setAttribute('aria-hidden', 'true')
  root.style.cssText = 'position:fixed;inset:0;z-index:9999;overflow:hidden;touch-action:none'

  // フェーズ1：流体（濃い青・水色の有機的な面が焦点へ集まる）
  const R = Math.max(W, H) * 0.45
  const deep = layer(W, H, DEEP, 1, [[W * 0.2, H * 0.25, R * 0.7], [W * 0.85, H * 0.7, R * 0.8], [cx, H * 0.95, R * 0.6]], 1)
  const sky = layer(W, H, SKY, 0.5, [[W * 0.75, H * 0.2, R * 0.45], [W * 0.15, H * 0.8, R * 0.5]], 4)
  // 窓：周りを影で青く塗る。窓の内側は透明なので本編が見える
  const frame = document.createElement('div')
  frame.style.cssText = `position:absolute;left:0;top:0;width:0;height:0;box-shadow:0 0 0 ${spread}px ${BLUE};pointer-events:none`
  const br = document.createElement('div')
  br.style.cssText = 'position:absolute;inset:-14px;pointer-events:none'
  const corner = (pos: string, radius: string, borders: string) => `<span style="position:absolute;${pos};width:22px;height:22px;border:0 solid #fff;${borders};border-radius:${radius}"></span>`
  br.innerHTML =
    corner('left:0;top:0', '8px 0 0 0', 'border-left-width:3px;border-top-width:3px') +
    corner('right:0;top:0', '0 8px 0 0', 'border-right-width:3px;border-top-width:3px') +
    corner('left:0;bottom:0', '0 0 0 8px', 'border-left-width:3px;border-bottom-width:3px') +
    corner('right:0;bottom:0', '0 0 8px 0', 'border-right-width:3px;border-bottom-width:3px')
  frame.appendChild(br)
  root.append(frame, deep, sky)

  // 焦点へ引き締まる（0〜0.20秒）
  const conv = (el: HTMLElement, from: number, rot: number) => {
    el.style.transformOrigin = `${cx}px ${cy}px`
    run(el, [{ transform: `scale(${from}) rotate(0deg)`, opacity: 1 }, { transform: `scale(0.04) rotate(${rot}deg)`, opacity: 1, offset: 0.8 }, { transform: `scale(0.03) rotate(${rot}deg)`, opacity: 0 }],
      { duration: 200, easing: 'cubic-bezier(0.5, 0, 0.2, 1)' })
  }
  conv(deep, 1, 14); conv(sky, 1, -18)
  // 窓：0.20〜0.40 で現れてピントが合い、0.40〜0.85 で全画面へ
  const rect = (l: number, t: number, w: number, h: number, r: number, easing: string, offset: number): Keyframe =>
    ({ left: `${l}px`, top: `${t}px`, width: `${w}px`, height: `${h}px`, borderRadius: `${r}px`, easing, offset })
  run(frame, [
    rect(cx, cy, 0, 0, 22, 'linear', 0),
    rect(cx, cy, 0, 0, 22, EASE_OUT, 200 / T),
    rect(cx - fw / 2, cy - fh / 2, fw, fh, 22, EASE_EXPAND, 400 / T),
    rect(-1, -1, W + 2, H + 2, 0, 'linear', 1),
  ], { duration: T })
  // ブラケットがキュッと締まる→窓が広がる前に消える
  run(br, [
    { opacity: 0, transform: 'scale(1.22)', easing: 'linear', offset: 0 },
    { opacity: 0, transform: 'scale(1.22)', easing: EASE_OUT, offset: 200 / T },
    { opacity: 1, transform: 'scale(1)', easing: 'ease-in', offset: 400 / T },
    { opacity: 0, transform: 'scale(1)', offset: 560 / T },
    { opacity: 0, transform: 'scale(1)', offset: 1 },
  ], { duration: T })
  // 本編をわずかに着地させる（展開に同期）
  const app = document.getElementById('root')
  if (app) {
    app.style.transformOrigin = `50% ${cy}px`
    run(app, [{ transform: 'translateY(10px) scale(0.988)' }, { transform: 'none' }], { duration: T - 400, delay: 400, easing: EASE_EXPAND })
  }

  // 本編がすでに見えている状態で始める
  html.classList.add('op-lock')
  document.body.appendChild(root)
  html.classList.remove('op-on')
  active = true

  let badge: HTMLElement | null = null
  const finish = () => {
    anims.forEach((a) => a.cancel())
    root.remove(); badge?.remove()
    html.classList.remove('op-lock')
    if (app) app.style.transformOrigin = ''
    active = false
    if (cleanupCurrent === finish) cleanupCurrent = null
  }
  cleanupCurrent = finish

  // 0.55秒：操作解放（クリック・スクロール可）。終了時刻の判定にも演出と同じ時計を使うので、スロー再生に追従する
  const clock = (ms: number, fn: () => void) => {
    const a = root.animate([{ opacity: 1 }, { opacity: 1 }], { duration: ms }); a.playbackRate = 1 / motion.scale; anims.push(a)
    a.finished.then(fn, () => { /* 中断 */ })
  }
  clock(RELEASE_MS, () => {
    root.style.pointerEvents = 'none'
    html.classList.remove('op-lock')
    if (opts.debug) {
      badge = document.createElement('div')
      badge.textContent = '● 操作可能（0.55秒で解放）'
      badge.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:10000;padding:6px 10px;border-radius:9999px;background:#102138;color:#fff;font:700 12px system-ui;pointer-events:none'
      document.body.appendChild(badge)
    }
  })
  clock(T, finish)
}

/** 起動時に1回だけ呼ぶ（再生しない場合は幕を外すだけ） */
export function startOpening() { playOpening() }
