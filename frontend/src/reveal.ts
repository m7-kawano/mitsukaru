/**
 * 診断完了 → 結果発表の演出（オープニングと対になる「青い流体 × ファインダー展開」）。
 *  0.00–0.30  青い流体で包み込む（8問目の回答から約0.1秒で開始。この間に裏で結果画面を用意する）
 *  0.30–0.75  タイプ名を定着（消さずに残す）
 *  0.75–1.25  1位業界・相性%を下にスタック＋ブラケットがキュッと締まる
 *  1.25–2.25  両方が揃った状態で1.0秒キープ（流体はゆるく揺らぎ続ける）
 *  2.25–2.70  文字を0.15秒で消しつつ、中央の窓から結果画面へ展開（0.45秒）
 *  2.45       操作解放（pointer-events:none・スクロール制限解除）
 *  2.70       オーバーレイを完全に取り除く
 * タップ／クリック／Space・Enter・Escape：開始0.25秒以降なら、短縮版の展開（0.30秒）で結果画面へ抜ける。
 * 状態は covering → waiting → entering → holding → exiting → done の一方向のみ。タイマーは全て animations 配列に入れ、まとめて cancel する。
 * アニメは Web Animations（transform / opacity / 窓の矩形）のみ。待ち時間も演出と同じ時計（Animation）で数えるので、デバッグパネルのスロー再生に追従する。
 * スクロールは overflow:hidden ではなくイベント遮断で止める（スクロールバーの出入りによる画面のズレを防ぐため）。
 */
import { motion } from './motion'
import { BLUE, DEEP, EASE_EXPAND, EASE_OUT, layer, SKY } from './opening'

export type RevealData = { typeName: string; topName: string | null; score: number | null }
export type RevealCtl = {
  /** 青い流体が画面を覆い終わった（結果画面を裏で用意してよい） */
  covered: Promise<void>
  /** 結果画面が描画できたら呼ぶ。ここからタイプ名の表示が始まる */
  show: (d: RevealData) => void
  /** 異常時：演出を即座に取り除く */
  cancel: () => void
}

export const COVER_MS = 300
export const SKIP_MIN_MS = 250
const ENTER_TYPE_TO_IND_MS = 450 // タイプ名の表示開始（0.30秒）から1位業界の表示開始（0.75秒）まで
const HOLD_TO_EXIT_MS = 1950 // 同じく、展開開始（2.25秒）まで
const EXIT_MS = 450, EXIT_SHORT_MS = 300
const RELEASE_AFTER_EXIT_MS = 200, RELEASE_AFTER_SHORT_MS = 130

let active = false
let cleanupCurrent: (() => void) | null = null
export function isRevealActive() { return active }

function reducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

const NOOP: RevealCtl = { covered: Promise.resolve(), show: () => {}, cancel: () => {} }

/** 演出を開始する。force は「動きを減らす」設定を無視（デバッグパネル用） */
export function beginReveal(opts: { force?: boolean; debug?: boolean } = {}): RevealCtl {
  if (!opts.force && reducedMotion()) return NOOP
  cleanupCurrent?.()
  ;(document.activeElement as HTMLElement | null)?.blur?.() // Enter/Space が裏のボタンを押さないように

  const html = document.documentElement
  const W = html.clientWidth, H = window.innerHeight
  const narrow = window.matchMedia('(max-width: 768px), (orientation: portrait)').matches
  const cx = W / 2, cy = H * (narrow ? 0.4 : 0.5)
  const spread = Math.max(W, H) * 1.5
  const animations: Animation[] = [] // 時計・見た目の全アニメ。cancel でタイマーも止まる
  const startedAt = performance.now()
  let state: 'covering' | 'waiting' | 'entering' | 'holding' | 'exiting' | 'done' = 'covering'
  let skipRequested = false
  let raf = 0

  const run = (el: Element, kf: Keyframe[], o: KeyframeAnimationOptions) => {
    const a = el.animate(kf, { fill: 'both', ...o })
    a.playbackRate = 1 / motion.scale
    animations.push(a)
    return a
  }
  /** 演出と同じ時計で ms 後に fn を呼ぶ。返したアニメを cancel すると呼ばれない */
  const clock = (ms: number, fn: () => void) => {
    const a = root.animate([{ opacity: 1 }, { opacity: 1 }], { duration: ms })
    a.playbackRate = 1 / motion.scale
    animations.push(a)
    a.finished.then(fn, () => { /* キャンセル */ })
    return a
  }

  const root = document.createElement('div')
  root.setAttribute('aria-hidden', 'true')
  root.style.cssText = 'position:fixed;inset:0;z-index:9999;overflow:hidden;touch-action:none;cursor:pointer'

  // 窓（周りを影で青く塗る。最初は大きさ0＝全面が青）
  const frame = document.createElement('div')
  frame.style.cssText = `position:absolute;left:${cx}px;top:${cy}px;width:0;height:0;border-radius:22px;box-shadow:0 0 0 ${spread}px ${BLUE};pointer-events:none`
  // 流体（濃い青・水色）
  const R = Math.max(W, H) * 0.45
  const deep = layer(W, H, DEEP, 1, [[W * 0.2, H * 0.25, R * 0.7], [W * 0.85, H * 0.7, R * 0.8], [cx, H * 0.95, R * 0.6]], 2)
  const sky = layer(W, H, SKY, 0.3, [[W * 0.78, H * 0.18, R * 0.45], [W * 0.12, H * 0.82, R * 0.5]], 5) // 文字の読みやすさのため薄め
  // 文字（白）。水色は流体・区切り線・ブラケットだけ
  const stack = document.createElement('div')
  stack.style.cssText = `position:absolute;left:0;right:0;top:${cy}px;transform:translateY(-50%);padding:0 24px;text-align:center;color:#fff;pointer-events:none`
  const typeBlock = document.createElement('div')
  typeBlock.style.opacity = '0'
  const typeLabel = document.createElement('p')
  typeLabel.style.cssText = 'font-size:14px;font-weight:700;letter-spacing:.06em;color:rgba(255,255,255,.85)'
  typeLabel.textContent = 'あなたのタイプ'
  const typeEl = document.createElement('p')
  typeEl.style.cssText = 'margin-top:10px;font-size:clamp(26px,5.2vw,46px);font-weight:700;line-height:1.35;color:#fff;text-wrap:balance'
  typeBlock.append(typeLabel, typeEl)

  const indBlock = document.createElement('div')
  indBlock.style.cssText = 'opacity:0;margin-top:22px'
  const divider = document.createElement('div')
  divider.style.cssText = `width:64px;height:1px;margin:0 auto 20px;background:${SKY};opacity:.55;transform-origin:center`
  const indLabel = document.createElement('p')
  indLabel.style.cssText = 'font-size:14px;font-weight:700;letter-spacing:.06em;color:rgba(255,255,255,.85)'
  indLabel.textContent = 'いちばん近い業界'
  const lock = document.createElement('div')
  lock.style.cssText = 'position:relative;display:inline-block;margin-top:12px;padding:14px 26px'
  const nameEl = document.createElement('p')
  nameEl.style.cssText = 'font-size:clamp(22px,6.2vw,56px);font-weight:700;line-height:1.25;color:#fff;text-wrap:balance'
  const scoreEl = document.createElement('p')
  scoreEl.style.cssText = 'margin-top:6px;font-size:clamp(52px,9vw,84px);font-weight:700;line-height:1.1;color:#fff;font-variant-numeric:tabular-nums'
  const brackets = document.createElement('div')
  brackets.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0'
  const corner = (pos: string, radius: string, borders: string) => `<span style="position:absolute;${pos};width:20px;height:20px;border:0 solid ${SKY};${borders};border-radius:${radius}"></span>`
  brackets.innerHTML =
    corner('left:0;top:0', '8px 0 0 0', 'border-left-width:3px;border-top-width:3px') +
    corner('right:0;top:0', '0 8px 0 0', 'border-right-width:3px;border-top-width:3px') +
    corner('left:0;bottom:0', '0 0 0 8px', 'border-left-width:3px;border-bottom-width:3px') +
    corner('right:0;bottom:0', '0 0 8px 0', 'border-right-width:3px;border-bottom-width:3px')
  lock.append(nameEl, scoreEl, brackets)
  indBlock.append(divider, indLabel, lock)
  stack.append(typeBlock, indBlock)

  const hint = document.createElement('div')
  hint.textContent = 'タップでスキップ'
  hint.style.cssText = 'position:absolute;left:0;right:0;bottom:calc(env(safe-area-inset-bottom,0px) + 22px);text-align:center;font-size:12px;font-weight:600;letter-spacing:.08em;color:rgba(255,255,255,.6);opacity:0;pointer-events:none'

  root.append(frame, deep, sky, stack, hint)

  let badge: HTMLElement | null = null
  const setBadge = (t: string) => {
    if (!opts.debug) return
    if (!badge) {
      badge = document.createElement('div')
      badge.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:10000;padding:6px 10px;border-radius:9999px;background:#102138;color:#fff;font:700 12px system-ui;pointer-events:none'
      document.body.appendChild(badge)
    }
    badge.textContent = t
  }

  // フェーズ1：流体が広がって焦点へ引き締まる（0〜0.30秒）。以降はごく緩やかに揺らぐ
  run(root, [{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'ease-out' })
  const drift = (el: HTMLElement, from: number, dx: number, dy: number, rot: number, dur: number) => {
    el.style.transformOrigin = `${cx}px ${cy}px`
    run(el, [{ transform: `scale(${from})`, opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: COVER_MS, easing: EASE_OUT })
    run(el, [{ transform: 'translate(0,0) rotate(0deg) scale(1)' }, { transform: `translate(${dx}px,${dy}px) rotate(${rot}deg) scale(1.03)` }],
      { duration: dur, delay: COVER_MS, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out', fill: 'forwards' })
  }
  drift(deep, 1.5, W * 0.015, -H * 0.012, 2.5, 3600)
  drift(sky, 1.6, -W * 0.02, H * 0.015, -3, 4200)

  // 結果画面は裏で用意され、展開の瞬間にわずかに着地する
  const app = document.getElementById('root')

  const blockKeys = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])
  const stop = (e: Event) => e.preventDefault()
  const onPointerDown = (e: Event) => { e.preventDefault(); requestSkip() }
  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); requestSkip(); return }
    if (blockKeys.has(e.key) || /^[1-5]$/.test(e.key)) { e.preventDefault(); e.stopPropagation() }
  }
  root.addEventListener('pointerdown', onPointerDown)
  root.addEventListener('wheel', stop, { passive: false })
  root.addEventListener('touchmove', stop, { passive: false })
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('keyup', onKey, true)

  const unlock = () => {
    root.style.pointerEvents = 'none'
    root.removeEventListener('pointerdown', onPointerDown)
    root.removeEventListener('wheel', stop)
    root.removeEventListener('touchmove', stop)
    window.removeEventListener('keydown', onKey, true)
    window.removeEventListener('keyup', onKey, true)
  }
  const finish = () => {
    if (state === 'done' && !root.isConnected) return
    state = 'done'
    cancelAnimationFrame(raf)
    unlock()
    animations.forEach((a) => a.cancel())
    root.remove(); badge?.remove()
    if (app) app.style.transformOrigin = ''
    active = false
    if (cleanupCurrent === finish) cleanupCurrent = null
  }
  cleanupCurrent = finish
  active = true
  document.body.appendChild(root)
  setBadge('① 流体で包む')

  let resolveCovered: () => void = () => {}
  const covered = new Promise<void>((r) => { resolveCovered = r })
  clock(COVER_MS, () => { if (state === 'covering') { state = 'waiting'; setBadge('結果画面を準備中'); resolveCovered() } })

  // ---- 展開（フェーズ5）。short は途中スキップ用 ----
  const exit = (short: boolean) => {
    if (state === 'exiting' || state === 'done') return
    state = 'exiting'
    setBadge(short ? '⑤ 短縮展開（スキップ）' : '⑤ ファインダー展開')
    const D = short ? EXIT_SHORT_MS : EXIT_MS
    const fade = short ? 100 : 150
    run(stack, [{ opacity: 1 }, { opacity: 0 }], { duration: fade, easing: 'ease-out' })
    run(hint, [{ opacity: 0.6 }, { opacity: 0 }], { duration: fade, easing: 'ease-out' })
    run(deep, [{ opacity: 1 }, { opacity: 0 }], { duration: fade, easing: 'ease-out' })
    run(sky, [{ opacity: 1 }, { opacity: 0 }], { duration: fade, easing: 'ease-out' })
    run(frame, [
      { left: `${cx}px`, top: `${cy}px`, width: '0px', height: '0px', borderRadius: '22px' },
      { left: '-1px', top: '-1px', width: `${W + 2}px`, height: `${H + 2}px`, borderRadius: '0px' },
    ], { duration: D, easing: EASE_EXPAND })
    if (app) {
      app.style.transformOrigin = `50% ${cy}px`
      run(app, [{ transform: 'translateY(10px) scale(0.988)' }, { transform: 'none' }], { duration: D, easing: EASE_EXPAND })
    }
    clock(short ? RELEASE_AFTER_SHORT_MS : RELEASE_AFTER_EXIT_MS, () => { unlock(); setBadge('● 操作可能') })
    clock(D, finish)
  }

  function requestSkip() {
    if (performance.now() - startedAt < SKIP_MIN_MS * motion.scale) return
    if (state === 'covering' || state === 'waiting') { skipRequested = true; return }
    if (state === 'entering' || state === 'holding') {
      scheduled.forEach((a) => a.cancel()) // 待機中のタイマーを全て止める（二重発火・リーク防止）
      scheduled.length = 0
      exit(true)
    }
  }
  const scheduled: Animation[] = [] // 「展開開始」「保持へ遷移」など、スキップで止めるべきタイマー

  const show = (d: RevealData) => {
    if (state !== 'waiting' && state !== 'covering') return
    typeEl.textContent = d.typeName
    nameEl.textContent = d.topName ?? '近い業界は見つかりませんでした'
    if (d.topName === null) nameEl.style.fontSize = 'clamp(22px,4.4vw,36px)'
    const hasScore = d.topName !== null && d.score !== null
    if (!hasScore) scoreEl.style.display = 'none'
    else scoreEl.innerHTML = `<span class="rv-n">0</span><span style="font-size:.42em;margin-left:2px">%</span>`
    const numEl = scoreEl.querySelector('.rv-n') as HTMLElement | null

    // スキップ済み：中身を見せてすぐ展開
    if (skipRequested) {
      typeBlock.style.opacity = '1'; indBlock.style.opacity = '1'
      if (numEl && d.score !== null) numEl.textContent = String(d.score)
      brackets.style.opacity = '1'
      exit(true)
      return
    }
    state = 'entering'
    setBadge('② タイプ名')
    const rise = (el: Element, dur: number) => run(el, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: dur, easing: EASE_OUT })
    rise(typeBlock, 450)
    run(hint, [{ opacity: 0 }, { opacity: 0.6 }], { duration: 400, easing: 'ease-out' })

    // フェーズ3：区切り線→1位業界→相性%（カウントアップ）＋ブラケット
    scheduled.push(clock(ENTER_TYPE_TO_IND_MS, () => {
      if (state !== 'entering') return
      state = 'holding'
      setBadge('③④ 1位業界・余韻')
      rise(indBlock, 500)
      run(divider, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 350, easing: EASE_OUT })
      run(brackets, [{ opacity: 0, transform: 'scale(1.25)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 400, easing: EASE_OUT })
      if (numEl && d.score !== null) {
        const dur = 350 * motion.scale, t0 = performance.now(), target = d.score
        const tick = (now: number) => {
          const p = Math.min(1, (now - t0) / dur)
          numEl.textContent = String(Math.round(target * (1 - Math.pow(1 - p, 3))))
          if (p < 1 && state !== 'exiting' && state !== 'done') raf = requestAnimationFrame(tick)
          else numEl.textContent = String(target)
        }
        raf = requestAnimationFrame(tick)
      }
    }))
    // 1.0秒キープしたのち、自動で展開
    scheduled.push(clock(HOLD_TO_EXIT_MS, () => { if (state === 'holding' || state === 'entering') exit(false) }))
  }

  return {
    covered,
    show: (d) => {
      // 結果画面が確実に描画されてから始める（2フレーム待つ）
      requestAnimationFrame(() => requestAnimationFrame(() => show(d)))
    },
    cancel: finish,
  }
}

/** デバッグパネル用：ダミーの値で単体再生（未診断でも安全） */
export function playRevealDemo(debug = true) {
  const ctl = beginReveal({ force: true, debug })
  void ctl.covered.then(() => ctl.show({ typeName: '安定も成長も欲しい・両立型', topName: 'SIer・受託開発', score: 72 }))
}
