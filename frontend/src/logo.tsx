/**
 * ミツカルのロゴ（アイコン＋文字）と、その登場アニメーション。
 * 案A：ピントが合う→水色の点がはじける（既定） / 案B：水色の波紋→ロックオン / 案C：文字が磁石のように整列
 * 初回表示は1回だけ再生。ホバー／タップでは水色の点だけが軽く跳ねる。OSの「動きを減らす」設定では止まる。
 */
import { useState } from 'react'
import { Compass } from 'lucide-react'
import { isOpeningActive } from './opening'

export type LogoVariant = 'A' | 'B' | 'C'
const KEY = 'mk_logo'

export function getLogoVariant(): LogoVariant {
  try { const v = sessionStorage.getItem(KEY); return v === 'B' || v === 'C' ? v : 'A' } catch { return 'A' }
}
export function setLogoVariant(v: LogoVariant) {
  try { sessionStorage.setItem(KEY, v) } catch { /* 保存できない環境では無視 */ }
}

/** 画面ごとに、ページを開いてから最初の1回だけ再生する */
const played = new Set<string>()

export function MitsukaruLogo({ once, variant, replay, layout = 'row', badge = false, iconSize = 24, textClass = '', className = '' }: {
  once?: string            // 初回だけ再生する場所の名前（省略すると再生しない）
  variant?: LogoVariant    // 省略すると、保存された案（既定はA）
  replay?: number          // デバッグ用：値が変わるたびに再生
  layout?: 'row' | 'stack'
  badge?: boolean          // 丸い青地に白いアイコン
  iconSize?: number
  textClass?: string
  className?: string
}) {
  const [first] = useState(() => {
    if (!once || played.has(once)) return false
    played.add(once); return true
  })
  // 初回オープニングの再生中は、窓が開くころまで登場アニメを待たせる（幕の裏で終わってしまわないように）
  const [startDelay] = useState(() => (isOpeningActive() ? '.45s' : '0s'))
  const v = variant ?? getLogoVariant()
  const run = first || (replay ?? 0) > 0
  const cls = run ? `logo-${v.toLowerCase()}` : ''
  const chars = 'ミツカル'.split('')
  const box = badge ? Math.round(iconSize * 1.9) : iconSize
  return (
    <span key={replay ?? 0} className={`logo ${cls} inline-flex ${layout === 'stack' ? 'flex-col items-center gap-3' : 'items-center gap-1.5'} ${className}`} aria-label="ミツカル" role="img" style={{ ['--logo-d' as string]: startDelay }}>
      <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: box, height: box }}>
        {v === 'B' && run && <span className="logo-ring absolute inset-0 rounded-full border-2 border-[#2eb4f0]" aria-hidden />}
        <span className={`logo-body inline-flex items-center justify-center rounded-full ${badge ? 'bg-blue-600 text-white' : 'text-blue-600'}`} style={{ width: box, height: box }}>
          <Compass size={iconSize} strokeWidth={badge ? 1.75 : 2} />
        </span>
        <span className="logo-dot absolute rounded-full bg-[#2eb4f0]" style={{ width: Math.max(6, iconSize * 0.28), height: Math.max(6, iconSize * 0.28), right: badge ? 2 : -2, top: badge ? 2 : -2 }} aria-hidden />
      </span>
      <span className={`logo-text whitespace-nowrap font-bold text-navy-800 ${textClass}`} aria-hidden>
        {v === 'C' && run ? chars.map((c, i) => <span key={i} className="logo-char inline-block" style={{ animationDelay: `calc(var(--logo-d, 0s) + ${i * 0.05}s)`, ['--dy' as string]: i % 2 ? '6px' : '-6px' }}>{c}</span>) : 'ミツカル'}
      </span>
    </span>
  )
}
