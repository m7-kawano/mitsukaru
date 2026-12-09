/**
 * 開発・検証用：アニメーション単体再生パネル。
 * 有効化：URLに ?debug=1（?debug=0 で解除）／画面下の「出典」行を5回タップ。状態は sessionStorage に保持。
 * 無効のときは何も表示しない（本番の見た目・動作には影響しない）。
 */
import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Play, X } from 'lucide-react'
import { motion, ms, QuizProgress, RevealOverlay } from './motion'
import { ScoreGauge } from './insight'
import { ValueMap, type MapPoint } from './charts'
import { Skeleton } from './ui'
import { playOpening } from './opening'
import { getLogoVariant, MitsukaruLogo, setLogoVariant, type LogoVariant } from './logo'

const KEY = 'mk_debug'

export function readDebug(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('debug')
    if (q === '1') sessionStorage.setItem(KEY, '1')
    else if (q === '0') sessionStorage.removeItem(KEY)
    return sessionStorage.getItem(KEY) === '1'
  } catch { return false }
}
export function setDebug(on: boolean) {
  try { if (on) sessionStorage.setItem(KEY, '1'); else sessionStorage.removeItem(KEY) } catch { /* 保存できない環境では無視 */ }
}

const DUMMY_POINTS: MapPoint[] = [
  { id: 'it_consulting', name: 'ITコンサル・DX支援', stability: 3.3, growth: 4.5 },
  { id: 'it_infra', name: '通信・インフラ', stability: 3.0, growth: 4.0 },
  { id: 'it_web_saas', name: '自社Web・SaaS', stability: 3.3, growth: 4.1 },
  { id: 'it_sier', name: 'SIer・受託開発', stability: 3.7, growth: 3.6 },
  { id: 'entertainment', name: 'エンタメ', stability: 3.7, growth: 3.5 },
  { id: 'game', name: 'ゲーム', stability: 4.1, growth: 2.4 },
]
const MOCK_TEXT = '結論：ITコンサル・DX支援は、売上の伸びが6業界で最も高い業界です。\n・売上（中央値）は2022年度36億円 → 2025年度73億円。\n・従業員数も年平均+12.5%で増えています。\n※上場企業のみの集計です。'

function MockAnswer({ run }: { run: number }) {
  const [stage, setStage] = useState<'search' | 'text' | 'done'>('search')
  const [n, setN] = useState(0)
  useEffect(() => {
    setStage('search'); setN(0)
    const t = setTimeout(() => setStage('text'), ms(1200))
    return () => clearTimeout(t)
  }, [run])
  useEffect(() => {
    if (stage !== 'text') return
    const id = setInterval(() => setN((c) => {
      if (c >= MOCK_TEXT.length) { clearInterval(id); setStage('done'); return c }
      return c + 1
    }), ms(35))
    return () => clearInterval(id)
  }, [stage, run])
  return (
    <div className="text-sm text-navy-900">
      {stage === 'search' && <p className="text-navy-500 animate-pulse">最新情報を検索中...</p>}
      {stage !== 'search' && (
        <p className="whitespace-pre-line leading-relaxed">{MOCK_TEXT.slice(0, n)}{stage === 'text' && <span className="inline-block w-0.5 h-4 -mb-0.5 ml-0.5 bg-blue-600 animate-pulse" />}</p>
      )}
      {stage === 'done' && (
        <p className="mt-2 text-xs text-navy-500">参考リンク：<a className="text-blue-700 underline" href="https://example.com" target="_blank" rel="noopener noreferrer">example.com（ダミー）</a></p>
      )}
    </div>
  )
}

export function DebugPanel({ onClose, onScreenReplay, onToast }: { onClose: () => void; onScreenReplay: () => void; onToast: () => void }) {
  const [open, setOpen] = useState(true)
  const [slow, setSlow] = useState(false)
  const [reveal, setReveal] = useState(0) // 0=非表示、1以上=再生中
  const [ratio, setRatio] = useState(0)
  const [gaugeKey, setGaugeKey] = useState(1)
  const [aiRun, setAiRun] = useState(0)
  const [loadKey, setLoadKey] = useState(1)
  const [logoV, setLogoV] = useState<LogoVariant>(getLogoVariant)
  const [logoRun, setLogoRun] = useState(1)
  const timers = useState<number[]>(() => [])[0]

  // スロー再生：JSの待ち時間は ms() の倍率で、CSSアニメ／トランジションは再生速度で遅くする
  useEffect(() => {
    const rate = slow ? 0.3 : 1
    motion.scale = 1 / rate
    const sync = () => document.getAnimations().forEach((a) => { if (a.playbackRate !== rate) a.updatePlaybackRate(rate) })
    sync()
    const id = setInterval(sync, 60)
    return () => { clearInterval(id); motion.scale = 1; document.getAnimations().forEach((a) => a.updatePlaybackRate(1)) }
  }, [slow])
  useEffect(() => () => timers.forEach((t) => window.clearTimeout(t)), [timers])

  const playProgress = () => {
    timers.forEach((t) => window.clearTimeout(t)); timers.length = 0
    setRatio(0)
    ;[0.125, 0.5, 0.875, 1].forEach((v, i) => timers.push(window.setTimeout(() => setRatio(v), ms(500 + i * 700))))
  }

  const Row = ({ label, onPlay, children }: { label: string; onPlay: () => void; children?: React.ReactNode }) => (
    <div className="py-2 border-t border-navy-100 first:border-t-0">
      <div className="flex items-center gap-2">
        <span className="flex-1 text-sm font-bold text-navy-800">{label}</span>
        <button type="button" onClick={onPlay} className="min-h-9 px-3 rounded-lg bg-blue-600 text-white text-xs font-bold inline-flex items-center gap-1 hover:bg-blue-700"><Play size={12} />再生</button>
      </div>
      {children && <div className="mt-2">{children}</div>}
    </div>
  )

  return (
    <>
      {reveal > 0 && <RevealOverlay key={reveal} typeName="成長・挑戦型" topName="ITコンサル・DX支援" score={60} onDone={() => setReveal(0)} />}
      <div className="fixed z-[60] right-2 bottom-24 lg:right-3 lg:bottom-12 w-[min(21rem,calc(100vw-1rem))] rounded-2xl border border-navy-200 bg-white/90 backdrop-blur shadow-lg text-navy-900" role="region" aria-label="アニメーション再生（開発用）">
        <div className="flex items-center gap-1 pl-3 pr-1 py-1">
          <span className="flex-1 text-xs font-bold text-navy-600">アニメ再生（開発用）</span>
          <div className="inline-flex rounded-lg border border-navy-200 overflow-hidden" role="group" aria-label="再生速度">
            <button type="button" onClick={() => setSlow(false)} aria-pressed={!slow} className={`min-h-8 px-2 text-xs font-bold ${!slow ? 'bg-blue-600 text-white' : 'bg-white text-navy-700'}`}>1.0x</button>
            <button type="button" onClick={() => setSlow(true)} aria-pressed={slow} className={`min-h-8 px-2 text-xs font-bold ${slow ? 'bg-blue-600 text-white' : 'bg-white text-navy-700'}`}>0.3x</button>
          </div>
          <button type="button" onClick={() => setOpen((o) => !o)} className="size-8 inline-flex items-center justify-center rounded-lg hover:bg-navy-50" aria-label={open ? '折りたたむ' : '開く'}>{open ? <ChevronDown size={16} /> : <ChevronUp size={16} />}</button>
          <button type="button" onClick={onClose} className="size-8 inline-flex items-center justify-center rounded-lg hover:bg-navy-50" aria-label="閉じる"><X size={16} /></button>
        </div>
        {open && (
          <div className="px-3 pb-2 max-h-[60dvh] overflow-y-auto">
            <Row label="ロゴ" onPlay={() => setLogoRun((n) => n + 1)}>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-navy-200 overflow-hidden" role="group" aria-label="ロゴの案">
                  {(['A', 'B', 'C'] as const).map((k) => (
                    <button key={k} type="button" aria-pressed={logoV === k} onClick={() => { setLogoV(k); setLogoVariant(k); setLogoRun((n) => n + 1) }}
                      className={`min-h-8 px-3 text-xs font-bold ${logoV === k ? 'bg-blue-600 text-white' : 'bg-white text-navy-700'}`}>{k}</button>
                  ))}
                </div>
                <span className="text-xs text-navy-500">{{ A: 'フォーカス', B: '探索パルス', C: 'マグネット' }[logoV]}</span>
                <span className="ml-auto pr-2"><MitsukaruLogo variant={logoV} replay={logoRun} iconSize={22} textClass="text-lg" /></span>
              </div>
            </Row>
            <Row label="ファーストビュー・オープニング演出" onPlay={() => playOpening({ force: true, debug: true })} />
            <Row label="診断後の発表演出" onPlay={() => setReveal((n) => n + 1)} />
            <Row label="進行バー" onPlay={playProgress}>
              <div className="flex items-center gap-2"><QuizProgress ratio={ratio} now={ratio * 8} total={8} valuetext={`${ratio * 100}%`} /><span className="w-12 text-right text-xs tabular-nums text-navy-600">{ratio * 100}%</span></div>
            </Row>
            <Row label="スコアバー・散布図" onPlay={() => setGaugeKey((n) => n + 1)}>
              <div key={gaugeKey} className="grid grid-cols-2 gap-3">
                <ScoreGauge label="安定性" value={3.3} color="#1464c9" />
                <ScoreGauge label="成長性" value={4.5} color="#2eb4f0" />
                <div className="col-span-2 max-w-[14rem] mx-auto w-full"><ValueMap points={DUMMY_POINTS} you={{ stability: 2, growth: 5 }} activeId="it_consulting" /></div>
              </div>
            </Row>
            <Row label="AI回答（モック）" onPlay={() => setAiRun((n) => n + 1)}>
              {aiRun > 0 && <MockAnswer run={aiRun} />}
            </Row>
            <Row label="画面の切替" onPlay={onScreenReplay} />
            <Row label="トースト" onPlay={onToast} />
            <Row label="読み込み表示" onPlay={() => setLoadKey((n) => n + 1)}>
              <div key={loadKey}><Skeleton lines={2} /><div className="mt-2 flex gap-1">{[0, 1, 2].map((k) => <span key={k} className="size-2 rounded-full bg-navy-300 animate-pulse" style={{ animationDelay: `${k * 150}ms` }} />)}</div></div>
            </Row>
          </div>
        )}
      </div>
    </>
  )
}
